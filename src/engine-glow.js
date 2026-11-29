// Engine exhaust for the takeoff and landing scenes, where it really shows: the afterburner flame with its
// shock diamonds on the reheat takeoffs (Concorde, the Tu-144, the SR-71: takeoff.reheat in the model file),
// by day and by night, and after dark the blue-orange flames at the exhaust stacks of the big piston engines
// (the glare night fighter pilots shielded their eyes from). An ordinary jet or turboprop shows nothing: its
// exhaust is invisible. Positions come from the shape of each model's engine parts (one group per engine,
// specs.engine_count), so every airplane gets them without a list per model.
import * as THREE from 'three';

const SPIN = o => o.userData.fgAnim?.chain?.some(t => t.type === 'spin' && /engines\/engine/.test(t.prop));
const TURBOPROP = /turboprop|PT6|shp|TPE331/i;

/**
 * One entry per engine in root space (x aft, y up, z left): the nozzle centre and radius, and the exhaust
 * stacks on each side of the cowling a third of the way back (where a piston engine's flames come out).
 * @returns {{ at: THREE.Vector3, r: number, stacks: THREE.Vector3[] }[]}
 */
export function enginePoints(root, model) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), v = new THREE.Vector3(), pts = [], jet = Boolean(model.takeoff?.jet);
  root.traverse(o => {
    // Spinning meshes are propellers on piston and turboprop airplanes; on jets they are fans and turbines.
    if (!o.isMesh || (!jet && SPIN(o))) return;
    for (let q = o; q; q = q.parent) if (!q.visible) return;
    let part = o; while (part && !part.userData.part) part = part.parent;
    if (part?.userData.system !== 'propulsion') return;
    if (/prop|rotor|blade|spinner/i.test(`${part.userData.id} ${o.name}`)) return;
    const a = o.geometry.attributes.position, M = inv.clone().multiply(o.matrixWorld), step = Math.max(1, Math.floor(a.count / 8000));
    for (let i = 0; i < a.count; i += step) pts.push(v.fromBufferAttribute(a, i).applyMatrix4(M).clone());
  });
  const n = Math.max(1, model.specs?.engine_count ?? 1);
  if (pts.length < n * 10) return [];
  // One group per engine: split across the span wherever there is open air between engines, drop stray
  // bits, and halve engines drawn as one block (Concorde's paired nacelles, a tail engine over two others)
  // until the count matches.
  const byZ = [...pts].sort((a, b) => a.z - b.z);
  let groups = [[byZ[0]]];
  for (let i = 1; i < byZ.length; i++) {
    if (byZ[i].z - byZ[i - 1].z > 0.25) groups.push([]);
    groups[groups.length - 1].push(byZ[i]);
  }
  groups = groups.filter(g => g.length > pts.length * 0.01);
  while (groups.length > n) groups.splice(groups.indexOf(groups.reduce((a, g) => (g.length < a.length ? g : a))), 1);
  const ext = (g, k) => { let lo = Infinity, hi = -Infinity; for (const p of g) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); } return [lo, hi]; };
  while (groups.length && groups.length < n) {
    const span = g => { const [a, b] = ext(g, 'z'), [c, d] = ext(g, 'y'); return Math.max(b - a, d - c); };
    const g = groups.reduce((a, q) => (span(q) > span(a) ? q : a));
    const [z0, z1] = ext(g, 'z'), [y0, y1] = ext(g, 'y'), k = z1 - z0 >= y1 - y0 ? 'z' : 'y', mid = k === 'z' ? (z0 + z1) / 2 : (y0 + y1) / 2;
    groups.splice(groups.indexOf(g), 1, g.filter(p => p[k] < mid), g.filter(p => p[k] >= mid));
  }
  const out = [];
  for (const g of groups) {
    if (g.length < 5) continue;
    let x0 = Infinity, x1 = -Infinity;
    for (const p of g) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); }
    const len = x1 - x0;
    // Nozzle: slice the engine along its length and take the last slice that is still most of the nacelle's
    // width (pylons, fairings and the exhaust plug are thin, so they run on past it). Its centre is half
    // its width up from its bottom (the pylon on top would pull an average up).
    const B = 40, bins = Array.from({ length: B }, () => ({ z0: Infinity, z1: -Infinity, y0: Infinity }));
    for (const p of g) {
      const b = bins[Math.min(B - 1, Math.floor(((p.x - x0) / (len || 1)) * B))];
      b.z0 = Math.min(b.z0, p.z); b.z1 = Math.max(b.z1, p.z); b.y0 = Math.min(b.y0, p.y);
    }
    const width = b => (b.z1 > b.z0 ? b.z1 - b.z0 : 0), W = Math.max(...bins.map(width));
    let last = B - 1;
    while (last > 0 && width(bins[last]) < W * 0.45) last--;
    const nb = bins[last], r = Math.max(0.12, width(nb) / 2);
    const at = new THREE.Vector3(x0 + ((last + 1) / B) * len, nb.y0 + r, (nb.z0 + nb.z1) / 2);
    const mid = g.filter(p => Math.abs(p.x - (x0 + len * 0.33)) < Math.max(0.2, len * 0.08));
    const cy = mid.length ? mid.reduce((s, p) => s + p.y, 0) / mid.length : at.y;
    let zl = -Infinity, zr = Infinity;
    for (const p of mid) { zl = Math.max(zl, p.z); zr = Math.min(zr, p.z); }
    const stacks = mid.length ? [new THREE.Vector3(x0 + len * 0.33, cy, zl + 0.04), new THREE.Vector3(x0 + len * 0.33, cy, zr - 0.04)] : [];
    out.push({ at: at.add(new THREE.Vector3(0.05, 0, 0)), r, stacks });
  }
  return out;
}

let glowTex = null;
function glow() {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  r.addColorStop(0.6, 'rgba(255,255,255,0.15)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(cv);
  return glowTex;
}

const sprite = color => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.renderOrder = 3;
  return s;
};

/**
 * Builds the exhaust onto the model; update(now, state) sizes and flickers it from the simulation's
 * state.power (0 idle .. 1 takeoff) and state.reheat. Nothing is built where nothing would show.
 * @param {'day' | 'dusk' | 'night'} time
 */
export function createEngineGlow(root, model, time) {
  const cfg = model.takeoff ?? {}, reheat = Boolean(cfg.jet && cfg.reheat);
  const dark = time === 'night' ? 1 : time === 'dusk' ? 0.55 : 0;
  const piston = !cfg.jet && !TURBOPROP.test(model.specs?.engine_type ?? '') && (model.specs?.first_flight ?? 2000) >= 1925 && (model.specs?.mtow_kg ?? 0) > 3000;
  const none = { update() {}, dispose() {} };
  if (!reheat && !(piston && dark)) return none;
  const engines = enginePoints(root, model);
  if (!engines.length) return none;
  const group = new THREE.Group();
  group.name = 'engine-glow';
  root.add(group);
  const add = color => { const s = sprite(color); group.add(s); return s; };
  const PLUME = 10, DIAMONDS = 5;
  const flames = engines.map((e, i) => reheat
    ? { e, i, core: add('#ff7a2e'), ab: Array.from({ length: PLUME }, () => add('#ffb35a')), dia: Array.from({ length: DIAMONDS }, () => add('#fff0c8')) }
    : { e, i, st: e.stacks.map(p => ({ p, blue: add('#6f9dff'), tip: add('#ff9a3a') })) });
  // After dark the reheat flame lights the runway and the tail behind it.
  let lamp = null;
  if (reheat && dark) {
    const mean = engines.reduce((s, e) => s.add(e.at), new THREE.Vector3()).divideScalar(engines.length);
    const r = engines.reduce((s, e) => s + e.r, 0) / engines.length;
    lamp = new THREE.PointLight('#ff9a4a', 0, 60, 1.6);
    lamp.position.copy(mean).add(new THREE.Vector3(r * 4, 0, 0));
    group.add(lamp);
  }
  const dir = new THREE.Vector3(1, 0, 0), side = new THREE.Vector3();
  return {
    /** @param {number} now seconds; @param {{ power?: number, reheat?: number }} [state] */
    update(now, state = {}) {
      const p = Math.max(0, Math.min(1, state.power ?? 0)), rh = reheat ? Math.max(0, Math.min(1, state.reheat ?? 0)) : 0;
      for (const f of flames) {
        const ph = f.i * 1.7, { e } = f;
        if (reheat) {
          const flick = 0.9 + 0.1 * Math.sin(now * 37 + ph) * Math.sin(now * 23 + ph * 2);
          const AL = e.r * (5 + 4 * p) * rh, vis = rh * (0.55 + 0.45 * dark);
          f.core.position.copy(e.at);
          f.core.scale.setScalar(e.r * 2.1);
          f.core.material.opacity = vis * flick;
          f.ab.forEach((s, k) => {
            const u = (k + 0.5) / PLUME;
            s.position.copy(e.at).addScaledVector(dir, AL * u);
            s.scale.setScalar(e.r * (1.7 - 0.9 * u) * (0.95 + 0.1 * Math.sin(now * 31 + k + ph)));
            s.material.color.setStyle(u < 0.3 ? '#ffd27a' : '#ff8a36');
            s.material.opacity = vis * 0.55 * (1 - u) ** 0.9 * flick;
          });
          f.dia.forEach((s, k) => {
            const u = (k + 1) / (DIAMONDS + 1);
            s.position.copy(e.at).addScaledVector(dir, AL * u * 0.8);
            s.scale.setScalar(e.r * 0.9 * (1 - 0.5 * u));
            s.material.opacity = vis * 0.9 * (1 - u) * flick;
          });
        } else {
          for (const [k, s] of f.st.entries()) {
            const fl = 0.75 + 0.25 * Math.sin(now * 41 + ph + k * 2.3) * Math.sin(now * 17 + k);
            side.set(0, 0, Math.sign(s.p.z - e.at.z) || 1);
            const len = 0.12 + 0.22 * p;
            s.blue.position.copy(s.p).addScaledVector(side, 0.03).addScaledVector(dir, len * 0.3);
            s.blue.scale.setScalar(0.26 + 0.14 * p);
            s.blue.material.opacity = dark * (0.35 + 0.5 * p) * fl;
            s.tip.position.copy(s.p).addScaledVector(side, 0.05).addScaledVector(dir, len);
            s.tip.scale.setScalar((0.2 + 0.22 * p) * fl);
            s.tip.material.opacity = dark * (0.15 + 0.45 * p) * fl;
          }
        }
      }
      if (lamp) lamp.intensity = rh * dark * 900 * (0.9 + 0.1 * Math.sin(now * 29));
    },
    dispose() {
      root.remove(group);
      group.traverse(o => { if (o.isSprite) o.material.dispose(); });
      lamp?.dispose();
    },
  };
}
