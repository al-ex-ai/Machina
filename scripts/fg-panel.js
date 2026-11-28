// Bring FlightGear 2D panels into the 3D cockpit. Some packages (the Concorde) draw their main instrument
// panels as FlightGear 2D panels: a panel XML lists instruments, each a stack of texture and text layers
// moved by properties, and the model XML hangs the panel on a quad in the flight deck. This compiles each
// panel into a flat JSON spec for src/panel2d.js, writes the quad as a small .ac file, copies the textures
// it uses and adds the quads to the model file. Mouse bindings are left out.
// Usage: node scripts/fg-panel.js <aircraftRoot> data/models/aviation/<id>.json Models/<instruments>.xml [PanelName ...]
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { deflateSync } from 'node:zlib';

const [root, modelFile, top, ...only] = process.argv.slice(2);
if (!root || !modelFile || !top) { console.error('Usage: node scripts/fg-panel.js <aircraftRoot> <model.json> Models/<instruments>.xml [PanelName ...]'); process.exit(1); }
const model = JSON.parse(readFileSync(modelFile, 'utf8'));
const dest = model.asset.path;

// ---- a small XML reader: elements, attributes and text ----
function parseXml(src) {
  src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>]*>/g, '');
  const rootEl = { name: '#root', attrs: {}, kids: [], text: '' };
  const stack = [rootEl];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const cur = stack[stack.length - 1];
    if (m[5] !== undefined) { cur.text += m[5]; continue; }
    if (m[1]) { stack.pop(); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = a[2] ?? a[3];
    const el = { name: m[2], attrs, kids: [], text: '' };
    cur.kids.push(el);
    if (!m[4]) stack.push(el);
  }
  const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const clean = e => { e.text = ent(e.text).trim(); e.kids.forEach(clean); return e; };
  return clean(rootEl).kids[0];
}

// ---- FlightGear property trees: includes merge first, the element's own children overwrite by name and index ----
const node = (name, parent) => ({ name, parent, kids: [], value: '', alias: null });
const childAt = (n, name, i) => {
  const same = n.kids.filter(k => k.name === name);
  if (same[i]) return same[i];
  let made;
  for (let k = same.length; k <= i; k++) { made = node(name, n); n.kids.push(made); }
  return made;
};
function readInto(target, el, dir) {
  if (el.attrs.include) {
    const abs = /^Aircraft\/[^/]+\/(.*)$/.exec(el.attrs.include);
    const f = normalize(abs && existsSync(join(root, abs[1])) ? join(root, abs[1]) : join(dir, el.attrs.include));
    if (existsSync(f)) readInto(target, parseXml(readFileSync(f, 'latin1')), dirname(f));
    else console.warn('missing include', f);
  }
  if (el.attrs.alias !== undefined) target.alias = el.attrs.alias;
  if (!el.kids.length && el.text) target.value = el.text;
  const count = {};
  for (const k of el.kids) {
    const i = k.attrs.n !== undefined ? Number(k.attrs.n) : (count[k.name] = (count[k.name] ?? -1) + 1);
    readInto(childAt(target, k.name, i), k, dir);
  }
}
const load = file => { const n = node('PropertyList', null); readInto(n, parseXml(readFileSync(file, 'latin1')), dirname(file)); return n; };
const kid = (n, name) => n?.kids.find(k => k.name === name);
const kidsOf = (n, name) => n?.kids.filter(k => k.name === name) ?? [];
const num = (n, name, d) => { const k = kid(n, name); return k && k.value !== '' && !Number.isNaN(Number(k.value)) ? Number(k.value) : d; };
// An aliased node takes the value of the node its relative path names ("../../params/speed").
function valueOf(n) {
  for (let guard = 0; n?.alias != null && guard < 20; guard++) {
    let t = n;
    for (const part of n.alias.split('/')) {
      if (part === '..') t = t?.parent;
      else if (part === '' && t === n) { t = null; break; }
      else if (part && part !== '.') { const [, name, idx] = /^([^[]+)(?:\[(\d+)\])?$/.exec(part); t = t ? childAt(t, name, Number(idx ?? 0)) : null; }
    }
    if (!t) return '';
    n = t;
  }
  return n?.value ?? '';
}
// Property paths as the animator keys them: no leading slash, no [0].
const propPath = s => s.trim().replace(/^\/+/, '').replace(/\[0\]/g, '');

// ---- textures ----
const textures = [];
function texIndex(path) {
  path = path.trim().replace(/\\/g, '/');
  const abs = /^Aircraft\/([^/]+)\/(.*)$/.exec(path);
  const rel = abs ? abs[2] : path;
  const src = join(root, rel);
  if (!existsSync(src)) { console.warn('missing texture', path); return -1; }
  let i = textures.indexOf(rel);
  if (i < 0) { i = textures.length; textures.push(rel); mkdirSync(dirname(join(dest, rel)), { recursive: true }); copyFileSync(src, join(dest, rel)); }
  return i;
}

// ---- conditions ----
const OPS = { 'less-than': 'lt', 'greater-than': 'gt', 'less-than-equals': 'le', 'greater-than-equals': 'ge', equals: 'eq', 'not-equals': 'ne' };
const props = new Set();
const operand = n => { if (n.name === 'property') { const p = propPath(valueOf(n)); props.add(p); return { p }; } const v = valueOf(n); return Number.isNaN(Number(v)) || v === '' ? v : Number(v); };
function cond(n) {
  if (n.name === 'condition' || n.name === 'and') { const parts = n.kids.map(cond).filter(Boolean); return parts.length === 1 && n.name === 'condition' ? parts[0] : ['and', ...parts]; }
  if (n.name === 'or') return ['or', ...n.kids.map(cond).filter(Boolean)];
  if (n.name === 'not') { const c = n.kids.map(cond).filter(Boolean)[0]; return c ? ['not', c] : null; }
  if (n.name === 'property') { const p = propPath(valueOf(n)); if (!p) return null; props.add(p); return ['prop', p]; }
  if (OPS[n.name]) { const [a, b] = n.kids.filter(k => k.name === 'property' || k.name === 'value').map(operand); return [OPS[n.name], a, b]; }
  return null;
}

// ---- layers ----
function transforms(layer) {
  return kidsOf(kid(layer, 'transformations'), 'transformation').map(t => {
    const type = valueOf(kid(t, 'type'));
    const out = { k: type === 'rotation' ? 'r' : type === 'y-shift' ? 'y' : 'x', offset: num(t, 'offset', 0) };
    const p = kid(t, 'property');
    if (p) { out.prop = propPath(valueOf(p)); if (out.prop) props.add(out.prop); else delete out.prop; }
    if (out.prop) {
      out.scale = num(t, 'scale', 1);
      for (const k of ['min', 'max']) if (kid(t, k)) out[k] = num(t, k);
      const tab = kidsOf(kid(t, 'interpolation'), 'entry').map(e => [num(e, 'ind', 0), num(e, 'dep', 0)]);
      if (tab.length) out.table = tab;
    }
    const c = kid(t, 'condition');
    if (c) out.cond = cond(c);
    return out;
  });
}
function layerSpec(layer, w0, h0) {
  const type = valueOf(kid(layer, 'type')) || 'texture';
  const out = { w: num(layer, 'w', w0), h: num(layer, 'h', h0) };
  const c = kid(layer, 'condition');
  if (c) out.cond = cond(c);
  const tf = transforms(layer);
  if (tf.length) out.tf = tf;
  if (type === 'switch' || type === 'group') {
    out.t = type;
    out.layers = kidsOf(layer, 'layer').map(l => layerSpec(l, out.w, out.h)).filter(Boolean);
  } else if (type === 'text') {
    out.t = 'text';
    out.size = num(layer, 'point-size', 10);
    const col = kid(layer, 'color');
    out.color = [num(col, 'red', 1), num(col, 'green', 1), num(col, 'blue', 1)];
    out.chunks = kidsOf(kid(layer, 'chunks'), 'chunk').map(ch => {
      const ct = valueOf(kid(ch, 'type')) || 'literal';
      if (ct === 'literal') return { lit: valueOf(kid(ch, 'text')) };
      const p = propPath(valueOf(kid(ch, 'property')));
      props.add(p);
      if (ct === 'text-value') return { sprop: p };
      const o = { prop: p, fmt: valueOf(kid(ch, 'format')) || '%f' };
      for (const k of ['min', 'max', 'mult', 'offset']) if (kid(ch, k)) o[k] = num(ch, k);
      if (kid(ch, 'scale')) o.mult = num(ch, 'scale');
      return o;
    });
  } else if (type === 'texture' || type === '') {
    const tex = kid(layer, 'texture');
    if (!tex) return null;
    const i = texIndex(valueOf(kid(tex, 'path')));
    if (i < 0) return null;
    out.t = 'tex';
    out.tex = i;
    out.uv = [num(tex, 'x1', 0), num(tex, 'y1', 0), num(tex, 'x2', 1), num(tex, 'y2', 1)];
  } else return null; // built-in layers (none on the panels imported so far)
  return out;
}

function panelSpec(file) {
  const p = load(file);
  const w = num(p, 'w', 1024), h = num(p, 'h', 768);
  const bg = kid(p, 'background') ? texIndex(valueOf(kid(p, 'background'))) : -1;
  const instruments = [];
  for (const ins of kidsOf(kid(p, 'instruments'), 'instrument')) {
    const wb = num(ins, 'w-base', num(ins, 'w', 128)), hb = num(ins, 'h-base', num(ins, 'h', 128));
    const iw = num(ins, 'w', wb), ih = num(ins, 'h', hb);
    // Instrument conditions on the panels choose by view direction and seat (frame-rate culling), so they are dropped.
    const layers = kidsOf(kid(ins, 'layers'), 'layer').map(l => layerSpec(l, wb, hb)).filter(Boolean);
    if (layers.length) instruments.push({ name: valueOf(kid(ins, 'name')), x: num(ins, 'x', 0), y: num(ins, 'y', 0), w: iw, h: ih, sx: iw / wb, sy: ih / hb, layers });
  }
  // FlightGear stretches a 3D panel's quad over the panel box joined with every instrument's box
  // (instruments may hang past the edges: the Concorde's lower row sits below y = 0).
  const ext = [0, 0, w, h];
  for (const i of instruments) { ext[0] = Math.min(ext[0], i.x - i.w / 2); ext[1] = Math.min(ext[1], i.y - i.h / 2); ext[2] = Math.max(ext[2], i.x + i.w / 2); ext[3] = Math.max(ext[3], i.y + i.h / 2); }
  return { w, h, extent: ext.map(Math.round), bg, instruments };
}

// A 4 px black PNG: the quad's texture until src/panel2d.js draws the panel onto it.
function blackPng() {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(4, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc(4 * 13))), chunk('IEND', Buffer.alloc(0))]);
}

// ---- the panels the model XML hangs in the flight deck ----
const xml = load(join(root, top));
const files = model.asset.files;
let added = 0;
for (const pn of kidsOf(xml, 'panel')) {
  const name = valueOf(kid(pn, 'name'));
  if (only.length && !only.includes(name)) continue;
  const path = valueOf(kid(pn, 'path')).replace(/^Aircraft\/[^/]+\//, '');
  props.clear(); textures.length = 0;
  const spec = panelSpec(join(root, path));
  // A panel whose instruments all come from FlightGear's shared files (the weather radar) has nothing to draw.
  if (!spec.instruments.length) { console.log(`${name}: no instruments in the package, left out`); continue; }
  const corner = k => { const c = kid(pn, k); return [num(c, 'x-m', 0), num(c, 'y-m', 0), num(c, 'z-m', 0)]; };
  const [bl, br, tl] = ['bottom-left', 'bottom-right', 'top-left'].map(corner);
  const trc = [br[0] + tl[0] - bl[0], br[1] + tl[1] - bl[1], br[2] + tl[2] - bl[2]];
  spec.textures = textures.slice();
  spec.props = [...props].filter(Boolean).sort();
  const out = `Panels/2d/${name}`;
  mkdirSync(join(dest, 'Panels/2d'), { recursive: true });
  writeFileSync(join(dest, out + '.json'), JSON.stringify(spec));
  // The quad in AC coordinates (x aft, y up, z left): FlightGear (x, y, z) is AC (x, z, -y).
  const ac = ([x, y, z]) => `${x} ${z} ${-y}`;
  writeFileSync(join(dest, out + '.ac'), [
    'AC3Db', 'MATERIAL "panel2d" rgb 1 1 1  amb 1 1 1  emis 0 0 0  spec 0 0 0  shi 0  trans 0',
    'OBJECT world', 'kids 1', 'OBJECT poly', `name "panel2d"`, `texture "panel2d.png"`, 'numvert 4',
    ac(bl), ac(br), ac(trc), ac(tl), 'numsurf 1', 'SURF 0x10', 'mat 0', 'refs 4', '0 0 0', '1 1 0', '2 1 1', '3 0 1', 'kids 0', '',
  ].join('\n'));
  if (!existsSync(join(dest, 'Panels/2d/panel2d.png'))) writeFileSync(join(dest, 'Panels/2d/panel2d.png'), blackPng());
  const entry = { file: out + '.ac', panel2d: out + '.json', fallback: { id: 'cabin', label: 'Cockpit and cabin', system: 'interior' } };
  const at = files.findIndex(f => f.file === entry.file);
  if (at >= 0) files[at] = entry; else files.push(entry);
  added++;
  console.log(`${name}: ${spec.instruments.length} instruments, ${spec.textures.length} textures, ${spec.props.length} properties`);
}
writeFileSync(modelFile, JSON.stringify(model, null, 2) + '\n');
console.log(`${model.id}: ${added} panels`);
