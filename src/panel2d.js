// FlightGear 2D panels drawn live onto their quads in the 3D cockpit (see scripts/fg-panel.js for the spec).
// Each instrument is a stack of texture and text layers, shown by conditions and shifted or turned by
// properties, in instrument units with y up; the panel's origin is its bottom-left corner.
import { curveAt } from './fg-curve.js';

// Readings the simulation has no rule for, as on a normal day: instruments in working order and powered,
// hydraulics up, tanks part full, nothing failed or on test. running: the engines are turning.
const NORMAL = [
  [/serviceable$/, 1],
  [/^systems\/electrical\/(outputs|power)\//, 28],
  [/^systems\/hydraulic\/sensors\/(blue|green|yellow)(-left|-right)?$/, 4000],
  [/^systems\/hydraulic\/power\//, 1],
  [/^systems\/brakes\/.*accu-psi$/, 3000],
  [/^systems\/brakes\/temperature-degc$/, 80],
  [/^systems\/temperature\/.*degc$/, 20],
  [/consumables\/fuel\/tank(\[\d+\])?\/level-lbs$/, 12000],
  [/fuel\/total-lbs$/, 150000],
  [/vmo-kt$/, 400],
  [/mmo-mach$/, 2.04],
  [/accelerometer-aoa(\[\d+\])?\/g$/, 1],
];
export function normalReading(p, running) {
  if (/^engines\/engine(\[\d+\])?\/running$/.test(p)) return running ? 1 : 0;
  return NORMAL.find(([re]) => re.test(p))?.[1];
}

/**
 * How a panel reads its properties during a takeoff or landing: the simulation's rules, then the model's own
 * animated values (gear, flaps), then a normal day. sim null: parked, engines stopped.
 */
export function panelReader(sim) {
  return p => sim?.readout(p) ?? sim?.anim?.values[p] ?? normalReading(p, Boolean(sim));
}

/** A property's value: a number, or a string for text values. Unknown properties read 0. */
const read = (get, p) => get(p) ?? 0;
const operand = (get, x) => (x && typeof x === 'object' ? read(get, x.p) : x);

/** Whether a compiled condition holds. */
export function holds(c, get) {
  if (!c) return true;
  switch (c[0]) {
    case 'and': return c.slice(1).every(x => holds(x, get));
    case 'or': return c.slice(1).some(x => holds(x, get));
    case 'not': return !holds(c[1], get);
    case 'prop': { const v = read(get, c[1]); return typeof v === 'string' ? v !== '' && v !== 'false' : Boolean(v); }
    default: {
      const a = operand(get, c[1]), b = operand(get, c[2]);
      const [x, y] = typeof a === 'string' || typeof b === 'string' ? [String(a), String(b)] : [Number(a), Number(b)];
      return c[0] === 'lt' ? x < y : c[0] === 'gt' ? x > y : c[0] === 'le' ? x <= y : c[0] === 'ge' ? x >= y : c[0] === 'eq' ? x === y : x !== y;
    }
  }
}

/** A transformation's amount: offset plus the clamped, scaled property, or the property through its table. */
export function amount(t, get) {
  if (t.cond && !holds(t.cond, get)) return 0;
  if (!t.prop) return t.offset;
  let v = Number(read(get, t.prop)) || 0;
  if (t.table) return curveAt({ table: t.table }, v) + t.offset;
  if (t.min !== undefined) v = Math.max(t.min, v);
  if (t.max !== undefined) v = Math.min(t.max, v);
  return v * t.scale + t.offset;
}

/** printf for the formats FlightGear panels use (%5.1f, %03d, %s, %%). */
export function printf(fmt, v) {
  return fmt.replace(/%([-0 +]*)(\d*)(?:\.(\d*))?([dfisxX%])/g, (m, flags, width, prec, conv) => {
    if (conv === '%') return '%';
    let s;
    if (conv === 's') s = String(v);
    else if (conv === 'd' || conv === 'i') s = String(Math.trunc(Number(v) || 0));
    else if (conv === 'x' || conv === 'X') { s = Math.trunc(Number(v) || 0).toString(16); if (conv === 'X') s = s.toUpperCase(); }
    else s = (Number(v) || 0).toFixed(prec === undefined ? 6 : Number(prec || 0));
    if (flags.includes('+') && Number(v) >= 0 && conv !== 's') s = '+' + s;
    const w = Number(width || 0);
    if (s.length < w) s = flags.includes('-') ? s.padEnd(w) : flags.includes('0') && conv !== 's' ? (s[0] === '-' || s[0] === '+' ? s[0] + s.slice(1).padStart(w - 1, '0') : s.padStart(w, '0')) : s.padStart(w);
    return s;
  });
}

/** The text a text layer shows. */
export function textOf(layer, get) {
  return layer.chunks.map(ch => {
    if (ch.lit !== undefined) return ch.lit;
    if (ch.sprop) return String(read(get, ch.sprop));
    let v = Number(read(get, ch.prop)) || 0;
    if (ch.min !== undefined) v = Math.max(ch.min, v);
    if (ch.max !== undefined) v = Math.min(ch.max, v);
    v = v * (ch.mult ?? 1) + (ch.offset ?? 0);
    return printf(ch.fmt, v);
  }).join('');
}

/**
 * What the panel shows at these property values, as one list of numbers (each visible layer's shifts and
 * turns, and its text): two states draw the same picture exactly when their lists are equal. For tests.
 */
export function panelState(spec, get) {
  const out = [];
  const walk = l => {
    if (!holds(l.cond, get)) { out.push('-'); return; }
    for (const t of l.tf ?? []) out.push(Math.round(amount(t, get) * 100) / 100);
    if (l.t === 'switch') { const k = l.layers.findIndex(x => holds(x.cond, get)); out.push('s' + k); if (k >= 0) walk(l.layers[k]); }
    else if (l.t === 'group') l.layers.forEach(walk);
    else if (l.t === 'text') out.push(textOf(l, get));
  };
  for (const ins of spec.instruments) ins.layers.forEach(walk);
  return out;
}

/**
 * Draw the panel. ctx: a 2D context of a canvas whose size is the panel's extent times k; images[i] the decoded
 * textures of spec.textures (missing ones are skipped); get(prop) reads a property.
 */
export function paintPanel(ctx, spec, images, get, k = 2) {
  const [x0, y0, x1, y1] = spec.extent ?? [0, 0, spec.w, spec.h], W = (x1 - x0) * k, H = (y1 - y0) * k;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Clear where the panel has no background: FlightGear panels are see-through between their instruments.
  ctx.clearRect(0, 0, W, H);
  if (spec.bg >= 0 && images[spec.bg]) ctx.drawImage(images[spec.bg], -x0 * k, (y1 - spec.h) * k, spec.w * k, spec.h * k);
  const layer = l => {
    if (!holds(l.cond, get)) return;
    ctx.save();
    for (const t of l.tf ?? []) {
      const v = amount(t, get);
      if (t.k === 'x') ctx.translate(v, 0);
      else if (t.k === 'y') ctx.translate(0, v);
      else ctx.rotate((-v * Math.PI) / 180); // clockwise on the panel, which is y up here
    }
    if (l.t === 'switch') { const s = l.layers.find(x => holds(x.cond, get)); if (s) layer(s); }
    else if (l.t === 'group') l.layers.forEach(layer);
    else if (l.t === 'tex') {
      const img = images[l.tex];
      if (img) {
        const [x1, y1, x2, y2] = l.uv, iw = img.width, ih = img.height;
        const sx = Math.min(x1, x2) * iw, sw = Math.abs(x2 - x1) * iw, sy = (1 - Math.max(y1, y2)) * ih, sh = Math.abs(y2 - y1) * ih;
        if (sw > 0 && sh > 0) { ctx.scale(1, -1); ctx.drawImage(img, sx, sy, sw, sh, -l.w / 2, -l.h / 2, l.w, l.h); }
      }
    } else if (l.t === 'text') {
      const s = textOf(l, get);
      if (s) {
        ctx.scale(1, -1);
        ctx.fillStyle = `rgb(${l.color.map(c => Math.round(Math.min(1, c) * 255)).join(',')})`;
        ctx.font = `${l.size}px "DejaVu Sans Mono", Consolas, monospace`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(s, 0, 0);
      }
    }
    ctx.restore();
  };
  for (const ins of spec.instruments) {
    // Panel units to pixels, y flipped so the panel's y runs up.
    ctx.setTransform(k * ins.sx, 0, 0, -k * ins.sy, (ins.x - x0) * k, (y1 - ins.y) * k);
    ins.layers.forEach(layer);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
