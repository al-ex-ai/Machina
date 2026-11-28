// Glass cockpit displays drawn live: primary flight display, navigation display, engine display and the
// secondary (lower) display, in a Boeing or Airbus manner, from the takeoff or landing simulation's crew
// state (src/takeoff-sim.js: kt, ft, fpm, pitch, power, throttle, flapLever, gearLever, reverse, brake).
// Machina's own drawings of the usual symbology, not copies of any manufacturer's screens.

const C = {
  sky: '#1f6fd1', ground: '#7a4b22', white: '#f2f2f2', green: '#36e05a', magenta: '#ff4fe0', cyan: '#3fe6ff',
  amber: '#ffb000', grey: '#5d6670', tape: '#3c434b', bg: '#04070a',
};

/** Readings shared by every display, from the crew state (null: parked, engines off). */
export function readings(crew, model) {
  const c = crew ?? { kt: 0, ft: 0, fpm: 0, pitch: 0, power: -0.35, throttle: 0, flapLever: 0, gearLever: 1, reverse: 0 };
  const on = Boolean(crew), p = Math.max(0, c.power);
  return {
    kt: c.kt, ft: c.ft, fpm: c.fpm, pitch: c.pitch, roll: 0, hdg: 270, gs: c.kt, tas: c.kt,
    n1: on ? 21 + 71 * p : 0, n2: on ? 60 + 37 * p : 0, egt: on ? 420 + 480 * p : 20, ff: on ? 0.3 + 3.2 * p : 0,
    oil: on ? 60 + 25 * p : 0, throttle: c.throttle, flaps: c.flapLever, gearDown: c.gearLever > 0.5, reverse: c.reverse > 0.5,
    vr: model?.takeoff?.vr_kt ?? 150,
  };
}

const font = (ctx, px, w = 600) => { ctx.font = `${w} ${px}px "DejaVu Sans Mono", Consolas, monospace`; };
function text(ctx, s, x, y, color, px, align = 'center', base = 'middle') {
  font(ctx, px); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(s, x, y);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Primary flight display: attitude, speed and altitude tapes, vertical speed, heading, mode strip. */
export function paintPFD(ctx, W, H, r, style = 'boeing') {
  const s = Math.min(W, H) / 512;
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.scale(s, s);
  const w = W / s, h = H / s, cx = w * 0.45, cy = h * 0.5, R = 116, ppd = 5.2;
  // Attitude: sky and ground behind a clipped box (Boeing) or circle (Airbus), pitched and rolled.
  ctx.save();
  ctx.beginPath();
  if (style === 'airbus') ctx.rect(cx - R, cy - R * 1.05, 2 * R, 2.1 * R); else ctx.roundRect(cx - R, cy - R * 1.05, 2 * R, 2.1 * R, 26);
  ctx.clip();
  ctx.translate(cx, cy); ctx.rotate((-r.roll * Math.PI) / 180); ctx.translate(0, r.pitch * ppd);
  ctx.fillStyle = C.sky; ctx.fillRect(-400, -800, 800, 800);
  ctx.fillStyle = C.ground; ctx.fillRect(-400, 0, 800, 800);
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-400, 0); ctx.lineTo(400, 0); ctx.stroke();
  for (let d = -30; d <= 30; d += 2.5) {
    if (!d) continue;
    const y = -d * ppd, big = d % 10 === 0, mid = d % 5 === 0, half = big ? 44 : mid ? 26 : 12;
    if (Math.abs(d - r.pitch) > 22) continue;
    ctx.beginPath(); ctx.moveTo(-half, y); ctx.lineTo(half, y); ctx.stroke();
    if (big) { text(ctx, String(Math.abs(d)), -half - 16, y, C.white, 14); text(ctx, String(Math.abs(d)), half + 16, y, C.white, 14); }
  }
  ctx.restore();
  // Roll scale and pointer.
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, Math.PI * 1.33, Math.PI * 1.67); ctx.stroke();
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const t = ((a - 90) * Math.PI) / 180, l = a % 30 === 0 ? 14 : 8;
    if (Math.abs(a) > 45 && style === 'airbus') continue;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(t) * R * 0.98, cy + Math.sin(t) * R * 0.98); ctx.lineTo(cx + Math.cos(t) * (R * 0.98 + l), cy + Math.sin(t) * (R * 0.98 + l)); ctx.stroke();
  }
  ctx.fillStyle = style === 'airbus' ? C.amber : C.white;
  ctx.beginPath(); ctx.moveTo(cx, cy - R * 0.98); ctx.lineTo(cx - 8, cy - R * 0.98 + 13); ctx.lineTo(cx + 8, cy - R * 0.98 + 13); ctx.fill();
  // Aircraft symbol.
  ctx.fillStyle = style === 'airbus' ? '#111' : '#000'; ctx.strokeStyle = style === 'airbus' ? C.amber : C.white; ctx.lineWidth = 3;
  for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + sgn * 92, cy); ctx.lineTo(cx + sgn * 44, cy); ctx.lineTo(cx + sgn * 44, cy + 14); ctx.stroke(); }
  ctx.strokeRect(cx - 4, cy - 4, 8, 8);
  // Flight director: hold a takeoff pitch of 15 degrees, then a climb.
  ctx.strokeStyle = style === 'airbus' ? C.green : C.magenta; ctx.lineWidth = 3;
  const fdPitch = r.kt > r.vr - 5 ? 15 : 0, dy = clamp((r.pitch - fdPitch) * ppd, -70, 70);
  ctx.beginPath(); ctx.moveTo(cx - 70, cy + dy); ctx.lineTo(cx + 70, cy + dy); ctx.moveTo(cx, cy - 70); ctx.lineTo(cx, cy + 70); ctx.stroke();

  // Speed tape.
  const tx = 18, tw = 70, tt = cy - 150, th = 300, kpp = 3.2;
  ctx.fillStyle = C.tape; ctx.fillRect(tx, tt, tw, th);
  ctx.save(); ctx.beginPath(); ctx.rect(tx, tt, tw, th); ctx.clip();
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  const kt = Math.max(30, r.kt);
  for (let v = Math.floor((kt - 50) / 10) * 10; v <= kt + 50; v += 10) {
    if (v < 30) continue;
    const y = cy - (v - kt) * kpp;
    ctx.beginPath(); ctx.moveTo(tx + tw - 12, y); ctx.lineTo(tx + tw, y); ctx.stroke();
    if (v % 20 === 0) text(ctx, String(v), tx + tw - 18, y, C.white, 16, 'right');
  }
  // Rotation speed bug.
  const yr = cy - (r.vr - kt) * kpp;
  text(ctx, style === 'airbus' ? 'o' : 'R', tx + tw - 4, yr, style === 'airbus' ? C.cyan : C.green, 14, 'right');
  ctx.restore();
  ctx.fillStyle = '#000'; ctx.strokeStyle = style === 'airbus' ? C.amber : C.white; ctx.lineWidth = 2;
  // Airbus: the yellow reference line across the tape; Boeing: a readout box on it.
  if (style === 'airbus') { ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(tx - 4, cy); ctx.lineTo(tx + tw + 10, cy); ctx.stroke(); ctx.fillStyle = C.amber; ctx.beginPath(); ctx.moveTo(tx + tw + 10, cy); ctx.lineTo(tx + tw + 20, cy - 7); ctx.lineTo(tx + tw + 20, cy + 7); ctx.fill(); }
  else { ctx.fillRect(tx + 2, cy - 16, tw - 4, 32); ctx.strokeRect(tx + 2, cy - 16, tw - 4, 32); text(ctx, String(Math.round(r.kt)).padStart(3, ' '), tx + tw / 2, cy, C.white, 22); }

  // Altitude tape.
  const ax = cx + R + 16, aw = 76, fpp = 0.32;
  ctx.fillStyle = C.tape; ctx.fillRect(ax, tt, aw, th);
  ctx.save(); ctx.beginPath(); ctx.rect(ax, tt, aw, th); ctx.clip();
  ctx.strokeStyle = C.white;
  for (let a = Math.floor((r.ft - 500) / 100) * 100; a <= r.ft + 500; a += 100) {
    const y = cy - (a - r.ft) * fpp;
    ctx.beginPath(); ctx.moveTo(ax, y); ctx.lineTo(ax + 10, y); ctx.stroke();
    if (a % 200 === 0) text(ctx, String(a), ax + 16, y, C.white, 15, 'left');
  }
  ctx.restore();
  ctx.fillStyle = '#000'; ctx.strokeStyle = style === 'airbus' ? C.amber : C.white;
  ctx.fillRect(ax + 2, cy - 16, aw - 4, 32); ctx.strokeRect(ax + 2, cy - 16, aw - 4, 32);
  text(ctx, String(Math.round(r.ft)), ax + aw - 8, cy, style === 'airbus' ? C.green : C.white, 20, 'right');
  text(ctx, 'STD', ax + aw / 2, tt + th + 18, C.cyan, 15);

  // Vertical speed.
  const vx = ax + aw + 6, vh = 200;
  ctx.fillStyle = C.tape; ctx.fillRect(vx, cy - vh / 2, 20, vh);
  const vy = cy - clamp(r.fpm / 6000, -1, 1) * (vh / 2 - 6);
  ctx.strokeStyle = style === 'airbus' ? C.green : C.white; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(vx + 4, cy); ctx.lineTo(vx + 20, vy); ctx.stroke();
  if (Math.abs(r.fpm) > 200) text(ctx, String(Math.round(r.fpm / 100) * 100), vx + 11, r.fpm > 0 ? cy - vh / 2 - 12 : cy + vh / 2 + 12, C.green, 13);

  // Heading.
  const hy = h - 36;
  ctx.fillStyle = C.tape; ctx.fillRect(cx - 120, hy - 20, 240, 40);
  ctx.save(); ctx.beginPath(); ctx.rect(cx - 120, hy - 20, 240, 40); ctx.clip();
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  for (let d = r.hdg - 30; d <= r.hdg + 30; d += 5) {
    const x = cx + (d - r.hdg) * 4;
    ctx.beginPath(); ctx.moveTo(x, hy - 20); ctx.lineTo(x, hy - (d % 10 ? 14 : 8)); ctx.stroke();
    if (d % 10 === 0) text(ctx, String(((d % 360) + 360) % 360 / 10 | 0).padStart(2, '0'), x, hy + 6, C.white, 14);
  }
  ctx.restore();
  ctx.fillStyle = style === 'airbus' ? C.amber : C.white;
  ctx.fillRect(cx - 1.5, hy - 26, 3, 14);

  // Mode strip.
  const air = r.ft > 30;
  const modes = style === 'airbus'
    ? [r.reverse ? 'REV' : r.throttle > 0.9 ? 'MAN TOGA' : r.throttle > 0.6 ? 'THR CLB' : 'IDLE', air ? 'SRS' : 'SRS', air ? 'NAV' : 'RWY']
    : [r.throttle > 0.9 ? 'THR REF' : r.throttle > 0.6 ? 'THR' : 'IDLE', air ? 'TO/GA' : 'TO/GA', air ? 'LNAV' : 'TO/GA'];
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, 40);
  modes.forEach((m, i) => text(ctx, m, (w / 3) * (i + 0.5), 20, C.green, 17));
  ctx.strokeStyle = C.grey; ctx.lineWidth = 1;
  for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo((w / 3) * i, 4); ctx.lineTo((w / 3) * i, 36); ctx.stroke(); }
  ctx.restore();
}

/** Navigation display in arc mode: heading arc, range rings, the runway ahead, ground and true airspeed. */
export function paintND(ctx, W, H, r, style = 'boeing') {
  const s = Math.min(W, H) / 512;
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.scale(s, s);
  const w = W / s, h = H / s, cx = w / 2, cy = h * 0.8, R = h * 0.62;
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  for (let d = -50; d <= 50; d += 5) {
    const t = ((d - 90) * Math.PI) / 180, l = d % 10 ? 8 : 15;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R); ctx.lineTo(cx + Math.cos(t) * (R - l), cy + Math.sin(t) * (R - l)); ctx.stroke();
    if (d % 30 === 0) {
      const hd = (((r.hdg + d) % 360) + 360) % 360;
      text(ctx, String(hd / 10 | 0), cx + Math.cos(t) * (R - 30), cy + Math.sin(t) * (R - 30), C.white, 18);
    }
  }
  ctx.setLineDash([6, 8]); ctx.strokeStyle = C.grey;
  for (const f of [0.5]) { ctx.beginPath(); ctx.arc(cx, cy, R * f, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
  ctx.setLineDash([]);
  // Track line and the runway centre line, drawn the way the airplane rolls: straight ahead.
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy - 20); ctx.lineTo(cx, cy - R); ctx.stroke();
  ctx.strokeStyle = C.green; ctx.lineWidth = 2;
  const nm = 10, ppn = R / nm, rwy = 2.2 * ppn;
  ctx.strokeRect(cx - 3, cy - Math.min(R, rwy + (r.ft > 30 ? -r.kt * 0 : 0)), 6, rwy);
  // Next waypoint, magenta, on the departure track.
  ctx.fillStyle = style === 'airbus' ? C.green : C.magenta; ctx.strokeStyle = ctx.fillStyle;
  const wy = cy - R * 0.78;
  ctx.beginPath(); ctx.moveTo(cx, wy - 9); ctx.lineTo(cx + 9, wy); ctx.lineTo(cx, wy + 9); ctx.lineTo(cx - 9, wy); ctx.closePath(); ctx.stroke();
  text(ctx, 'DEP01', cx + 16, wy, ctx.fillStyle, 15, 'left');
  // Own airplane.
  ctx.strokeStyle = style === 'airbus' ? C.amber : C.white; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(cx, cy - 18); ctx.lineTo(cx, cy + 14); ctx.moveTo(cx - 14, cy - 4); ctx.lineTo(cx + 14, cy - 4); ctx.moveTo(cx - 6, cy + 12); ctx.lineTo(cx + 6, cy + 12); ctx.stroke();
  // Heading box and pointer.
  ctx.fillStyle = '#000'; ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  ctx.fillRect(cx - 34, 8, 68, 30); ctx.strokeRect(cx - 34, 8, 68, 30);
  text(ctx, String(r.hdg).padStart(3, '0'), cx, 24, C.white, 20);
  text(ctx, style === 'airbus' ? 'HDG' : 'MAG', cx + 52, 24, C.green, 14, 'left');
  // Speeds and range.
  text(ctx, 'GS', 14, 22, C.white, 15, 'left'); text(ctx, String(Math.round(r.gs)), 44, 22, C.white, 20, 'left');
  text(ctx, 'TAS', 100, 22, C.white, 15, 'left'); text(ctx, String(Math.round(r.tas)), 140, 22, C.white, 20, 'left');
  text(ctx, String(nm), cx - R * 0.5 - 8, cy - 8, C.white, 14, 'right');
  text(ctx, 'DEP01', w - 14, 22, C.magenta, 16, 'right');
  text(ctx, `${Math.max(0, 8 - r.ft / 2000).toFixed(1)} NM`, w - 14, 44, C.white, 15, 'right');
  ctx.restore();
}

/** A round engine gauge: arc, needle, digital readout. */
function dial(ctx, x, y, R, frac, value, label, color = C.white) {
  ctx.strokeStyle = C.white; ctx.lineWidth = 2;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.0;
  ctx.beginPath(); ctx.arc(x, y, R, a0, a1); ctx.stroke();
  ctx.strokeStyle = '#ff3030'; ctx.beginPath(); ctx.moveTo(x + Math.cos(a1) * R, y + Math.sin(a1) * R); ctx.lineTo(x + Math.cos(a1) * (R + 7), y + Math.sin(a1) * (R + 7)); ctx.stroke();
  const t = a0 + (a1 - a0) * clamp(frac, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R - 2, a0, t); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(t) * R, y + Math.sin(t) * R); ctx.stroke();
  ctx.fillStyle = '#000'; ctx.strokeStyle = C.white; ctx.lineWidth = 1.5;
  ctx.fillRect(x + 2, y - R * 0.55, R * 0.95, R * 0.42); ctx.strokeRect(x + 2, y - R * 0.55, R * 0.95, R * 0.42);
  text(ctx, value, x + R * 0.92, y - R * 0.34, color, R * 0.32, 'right');
  if (label) text(ctx, label, x, y + R * 0.55, C.cyan, 13);
}

/** Engine display (upper EICAS or E/WD): N1 and EGT per engine, flaps, gear. */
export function paintEngines(ctx, W, H, r, style = 'boeing', engines = 2) {
  const s = Math.min(W, H) / 512;
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.scale(s, s);
  const w = W / s, h = H / s;
  const n = engines, gap = (style === 'airbus' ? w * 0.95 : w * 0.62) / n, R = Math.min(46, gap * 0.4), x0 = (style === 'airbus' ? w * 0.03 : w * 0.04) + gap / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * gap;
    dial(ctx, x, 80, R, r.n1 / 110, r.n1.toFixed(1), i === 0 ? 'N1' : '', C.white);
    dial(ctx, x, 80 + R * 2.6, R * 0.85, r.egt / 1000, String(Math.round(r.egt)), i === 0 ? 'EGT' : '', C.white);
    text(ctx, r.n2.toFixed(1), x, 80 + R * 4.6, C.green, 18);
    text(ctx, r.ff.toFixed(1), x, 80 + R * 5.3, C.green, 18);
  }
  text(ctx, 'N2', x0 - gap / 2 + 8, 80 + R * 4.6, C.cyan, 13, 'left');
  text(ctx, 'FF', x0 - gap / 2 + 8, 80 + R * 5.3, C.cyan, 13, 'left');
  if (style !== 'airbus') {
    // Gear and flaps on the right, Boeing style.
    const gx = w * 0.84;
    text(ctx, 'GEAR', gx, h * 0.18, C.white, 15);
    text(ctx, r.gearDown ? 'DOWN' : 'UP', gx, h * 0.25, r.gearDown ? C.green : C.white, 22);
    text(ctx, 'FLAPS', gx, h * 0.42, C.white, 15);
    ctx.strokeStyle = C.white; ctx.strokeRect(gx - 12, h * 0.47, 24, h * 0.3);
    ctx.fillStyle = C.magenta; ctx.fillRect(gx - 10, h * 0.47 + h * 0.3 * r.flaps - 2, 20, 4);
    ctx.fillStyle = C.white; ctx.fillRect(gx - 10, h * 0.47, 20, h * 0.3 * r.flaps);
    text(ctx, String(Math.round(r.flaps * 30)), gx + 28, h * 0.47 + h * 0.3 * r.flaps, C.green, 16, 'left');
    text(ctx, 'TAT +15c', w * 0.04, 22, C.cyan, 15, 'left');
    text(ctx, r.throttle > 0.9 ? 'TO' : 'CLB', w * 0.35, 22, C.green, 17);
  } else {
    // Airbus E/WD: flap and slat indication and the memo area below a line.
    const fy = h * 0.72;
    text(ctx, 'S', w * 0.62, fy - 22, C.white, 14); text(ctx, 'F', w * 0.86, fy - 22, C.white, 14);
    ctx.fillStyle = C.green; const conf = Math.round(r.flaps * 3);
    ctx.fillRect(w * 0.64, fy - 6, w * 0.2 * (0.3 + r.flaps * 0.7), 8);
    text(ctx, conf ? (conf === 1 ? '1+F' : String(conf)) : '', w * 0.74, fy + 22, C.green, 18);
    text(ctx, 'FOB  12400 KG', w * 0.04, fy, C.green, 16, 'left');
    ctx.strokeStyle = C.white; ctx.beginPath(); ctx.moveTo(10, h * 0.8); ctx.lineTo(w - 10, h * 0.8); ctx.stroke();
    text(ctx, r.ft > 30 ? 'GEAR UP' : 'T.O MEMO', w * 0.04, h * 0.86, C.green, 16, 'left');
    text(ctx, 'AUTO BRK MAX', w * 0.04, h * 0.92, C.green, 16, 'left');
  }
  ctx.restore();
}

/** Secondary display (lower EICAS, ECAM system page, multifunction display): the engines' second page. */
export function paintSecondary(ctx, W, H, r, style = 'boeing', engines = 2) {
  const s = Math.min(W, H) / 512;
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.scale(s, s);
  const w = W / s, h = H / s;
  text(ctx, style === 'airbus' ? 'ENGINE' : 'ENG', w / 2, 26, C.white, 20);
  const rows = [['N2 %', r.n2.toFixed(1)], ['FF', r.ff.toFixed(1)], ['OIL P', String(Math.round(r.oil))], ['OIL T', String(Math.round(40 + r.oil))], ['VIB', (0.4 + r.n1 / 200).toFixed(1)]];
  const gap = (w * 0.8) / engines;
  rows.forEach(([label, v], k) => {
    const y = 80 + k * ((h - 120) / rows.length);
    text(ctx, label, w / 2, y, C.cyan, 15);
    for (let i = 0; i < engines; i++) {
      const x = w * 0.1 + gap * (i + 0.5);
      if (Math.abs(x - w / 2) < 40) continue;
      text(ctx, v, x, y, C.green, 20);
    }
  });
  text(ctx, `GW ${r.kt > 0 ? '64.2' : '64.4'} T`, w - 14, h - 16, C.green, 15, 'right');
  text(ctx, 'TAT +15', 14, h - 16, C.green, 15, 'left');
  ctx.restore();
}

/** Vertical situation strip (under an Airbus navigation display): the ground, the climb path and the airplane. */
export function paintVSD(ctx, W, H, r) {
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const gy = H * 0.8, x0 = W * 0.12, k = (H * 0.6) / 3000;
  ctx.fillStyle = C.ground; ctx.fillRect(0, gy, W, H - gy);
  ctx.strokeStyle = C.green; ctx.lineWidth = Math.max(1, H / 40);
  ctx.beginPath(); ctx.moveTo(x0, gy - r.ft * k); ctx.lineTo(W, gy - r.ft * k - W * 0.12); ctx.stroke();
  ctx.fillStyle = C.amber;
  const y = gy - Math.min(r.ft, 3000) * k;
  ctx.beginPath(); ctx.moveTo(x0 + H * 0.1, y); ctx.lineTo(x0 - H * 0.08, y - H * 0.06); ctx.lineTo(x0 - H * 0.08, y + H * 0.06); ctx.fill();
  ctx.restore();
}

/** Draw one display. kind: pfd, nd, engines, secondary, vsd. */
export function paintDisplay(ctx, W, H, kind, r, style, engines) {
  if (kind === 'pfd') paintPFD(ctx, W, H, r, style);
  else if (kind === 'nd') paintND(ctx, W, H, r, style);
  else if (kind === 'engines') paintEngines(ctx, W, H, r, style, engines);
  else if (kind === 'vsd') paintVSD(ctx, W, H, r);
  else paintSecondary(ctx, W, H, r, style, engines);
}
