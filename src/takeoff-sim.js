// The takeoff profile and pose, without the scene: the model's own animations driven from published
// figures, and where the model sits on the runway at each moment. src/takeoff.js draws it;
// src/takeoff-check.js plays it frame by frame in Node to check nothing goes through the runway.
import * as THREE from 'three';
import { fgAnimator } from './fg-anim.js';
import { windAt, noise } from './conditions.js';

const KT = 0.514444, FT = 3.28084;

/** Points where the wheels of the named parts meet the ground, kept as mesh-space positions. */
export function contactPoints(root, match) {
  const out = [];
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  root.traverse(o => {
    if (!o.userData?.part || !match.test(o.userData.id)) return;
    const list = [];
    let low = Infinity;
    o.traverse(c => {
      if (!c.isMesh) return;
      const rel = inv.clone().multiply(c.matrixWorld), a = c.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(rel); if (v.y < low + 0.03) { low = Math.min(low, v.y); list.push([c, i, v.y]); } }
    });
    for (const [c, i, y] of list) if (y < low + 0.03) out.push([c, new THREE.Vector3().fromBufferAttribute(c.geometry.attributes.position, i)]);
  });
  return out;
}

/** A point's position in root space from its mesh's current local matrices (no world update needed). */
export function inRoot(root, mesh, p, out) {
  out.copy(p);
  for (let o = mesh; o && o !== root; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    out.applyMatrix4(o.matrix);
  }
  return out;
}

export const smooth = (a, b, x) => { if (!(x > a)) return 0; if (!(x < b)) return 1; const t = (x - a) / (b - a); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

/**
 * @param {THREE.Object3D} root a loaded model in its studio pose
 * @param {any} model catalog entry with a takeoff block
 * @param {{ blur?: (amount: number) => void, kind?: 'landing' | 'circuit', wind?: { kt: number, gust: number }, iasK?: number }} [opts] blur: called each step
 *   with how far the propellers are spun up (0..1); wind: a crosswind from the right (src/conditions.js); iasK: indicated over
 *   true airspeed (below 1 on a hot or high airport, where the airplane runs faster over the ground for the same reading)
 */
export function createTakeoffSim(root, model, opts = {}) {
  const cfg = model.takeoff;
  const anim = fgAnimator(root, model);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const L = Math.max(size.x, size.z);
  // A flying boat (takeoff.water) runs on its hull: it floats draft_m deep at rest, comes up over the hump with
  // the bow raised (hump_deg) as it gathers speed, planes on the step (step_deg) and is lifted off it. The
  // parts named in water.wet (hull, floats, the fuselage the hull is drawn in) may go below the surface.
  const water = cfg.water ? { draft: cfg.water.draft_m ?? 1, hump: cfg.water.hump_deg ?? 7, step: cfg.water.step_deg ?? 3, wet: cfg.water.wet ?? ['hull'] } : null;
  // A helicopter lifts off vertically: the rotors run up, it rises to a hover, dips its nose and accelerates
  // through translational lift to its climb speed (takeoff.vr_kt, reached takeoff.roll_m along), and climbs.
  const heli = model.category === 'helicopters';
  const hullMeshes = [];
  if (water) root.traverse(o => { if (o.isMesh) { let p = o; while (p && !p.userData.part) p = p.parent; if (p?.userData.system === 'hull' && !/float/.test(p.userData.id)) hullMeshes.push(o); } });
  let mains = water ? [] : contactPoints(root, cfg.mains ? new RegExp(cfg.mains) : /main-gear|body-gear|wing-gear/);
  if (water) {
    // The step: the aft end of the keel's lowest run, which the boat pivots on as the bow comes up.
    const inv = root.matrixWorld.clone().invert(), w = new THREE.Vector3(), keel = [];
    let lo = Infinity;
    for (const o of hullMeshes) { const M = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) lo = Math.min(lo, w.fromBufferAttribute(a, i).applyMatrix4(M).y); }
    for (const o of hullMeshes) { const M = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) if (w.fromBufferAttribute(a, i).applyMatrix4(M).y < lo + 0.04) keel.push(w.clone()); }
    const step = keel.reduce((a, q) => (q.x > a.x ? q : a), keel[0] ?? new THREE.Vector3());
    mains = [[null, step.setZ(0)]];
  } else if (!mains.length) {
    // One part holds every wheel (or skid): keep the rearmost contacts for a nose-wheel airplane,
    // the foremost for a tailwheel one.
    mains = contactPoints(root, /gear|skid/);
    if (!mains.length) mains = contactPoints(root, /./);
    const xs = mains.map(([c, p]) => inRoot(root, c, p, new THREE.Vector3()).x), lo = Math.min(...xs), hi = Math.max(...xs);
    if (hi - lo > 0.2 * L) mains = mains.filter((_, i) => cfg.tailwheel ? xs[i] < lo + 0.25 * (hi - lo) : xs[i] > hi - 0.25 * (hi - lo));
  }
  const pivot = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (const [c, p] of mains) pivot.add(c ? inRoot(root, c, p, tmp) : tmp.copy(p));
  pivot.divideScalar(mains.length || 1);
  // On the ground the lowest of every gear contact sits on the runway, not only the mains: a nose oleo
  // extending as it unloads must lift the airplane, never sink into the ground.
  // The runway carries the true lowest point of the gear each moment: fixed contact vertices ride up
  // with a spinning tyre and would sink the airplane into the ground as the wheels turn.
  const gearMeshes = [];
  root.traverse(o => { if (o.isMesh) { let p = o; while (p && !p.userData.part) p = p.parent; if (p && /gear|skid/.test(p.userData.id)) gearMeshes.push(o); } });
  if (water) gearMeshes.splice(0, gearMeshes.length, ...hullMeshes);
  if (!gearMeshes.length) root.traverse(o => { if (o.isMesh) gearMeshes.push(o); });
  const toRoot = new THREE.Matrix4(), gv = new THREE.Vector3();
  // Lowest point with the model pitched as it will be placed (rear wheels swing down as the nose comes up).
  const pitched = new THREE.Matrix4(), PZ = new THREE.Matrix4();
  // A helicopter: the lowest points of the whole airframe outside the rotors and cabin, gathered once (some
  // packages draw the skids into the fuselage mesh, like the EC130), so its belly never touches down first.
  const lowPts = heli ? (() => {
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(), w = new THREE.Vector3(), meshes = [];
    root.traverse(o => {
      if (!o.isMesh) return;
      for (let q = o; q; q = q.parent) if (!q.visible) return;
      let p = o; while (p && !p.userData.part) p = p.parent;
      if (p?.userData.system === 'rotor' || p?.userData.system === 'interior') return;
      meshes.push([o.geometry.attributes.position, inv.clone().multiply(o.matrixWorld)]);
    });
    let lo = Infinity;
    for (const [a, M] of meshes) for (let i = 0; i < a.count; i++) lo = Math.min(lo, w.fromBufferAttribute(a, i).applyMatrix4(M).y);
    // Pitch turns about the lateral axis, so only the lower outline along the length matters: the lowest
    // point in each 10 cm slice.
    const bins = new Map();
    for (const [a, M] of meshes) for (let i = 0; i < a.count; i++) {
      w.fromBufferAttribute(a, i).applyMatrix4(M);
      if (w.y > lo + 1.5) continue;
      const k = Math.round(w.x * 10), b = bins.get(k);
      if (!b || w.y < b.y) bins.set(k, w.clone());
    }
    return [...bins.values()];
  })() : null;
  const lowestMain = () => {
    let y = Infinity;
    pitched.makeTranslation(pivot.x, pivot.y, pivot.z).multiply(PZ.makeRotationZ(-THREE.MathUtils.degToRad(s.pitch))).multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    if (lowPts) { for (const p of lowPts) y = Math.min(y, gv.copy(p).applyMatrix4(pitched).y); return y === Infinity ? 0 : y; }
    for (const o of gearMeshes) {
      let shown = true;
      toRoot.identity();
      for (let q = o; q && q !== root; q = q.parent) { if (!q.visible) { shown = false; break; } if (q.matrixAutoUpdate) q.updateMatrix(); toRoot.premultiply(q.matrix); }
      if (!shown) continue;
      toRoot.premultiply(pitched);
      const a = o.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) y = Math.min(y, gv.fromBufferAttribute(a, i).applyMatrix4(toRoot).y);
    }
    return y === Infinity ? 0 : y;
  };

  // Profile from the published figures: constant acceleration to liftoff over the ground roll.
  const vr = cfg.vr_kt * KT, vlof = (cfg.lof_kt ?? cfg.vr_kt * 1.06) * KT, accel = (vlof * vlof) / (2 * cfg.roll_m);
  const RUNUP = heli ? 8 : 5, pitchMax = cfg.pitch_deg ?? 8, climb = cfg.climb_deg ?? 4, gearTime = cfg.gear_s ?? 8, flaps = cfg.flaps ?? 0;
  // A drooping nose (the Tu-144D): takeoff.nose { prop, value } holds it down for the takeoff and landing, and
  // the takeoff raises it once the airplane is climbing away.
  const nose = anim && cfg.nose && anim.props.includes(cfg.nose.prop) ? cfg.nose : null;
  const gearProps = anim ? anim.props.filter(p => /position-norm$/.test(p)) : [];
  const mainComp = anim ? anim.props.filter(p => /gear\[[1-9]\]\/compression-norm$/.test(p)) : [];
  const noseComp = anim ? anim.props.filter(p => /gear\[0\]\/compression-norm$/.test(p)) : [];
  const rpmProps = anim ? anim.props.filter(p => /engines\/engine\[\d+\]\/(rpm|n1|n2)$/.test(p)) : [];
  // Tailwheel airplanes run with the tail raised once the elevator bites, then fly off near level.
  const tail = cfg.tailwheel ? (cfg.tail_deg ?? 10) : 0;
  // On the water, by speed: the bow rises over the hump (the hull pushing its bow wave, a third of the way to
  // rotation speed), drops onto the step as the boat starts to plane, and the hull lifts out of the water as
  // the wings take the weight, clear of it at liftoff. Landing runs the same curve the other way.
  const waterPitch = v => water ? water.hump * smooth(0.05 * vr, 0.33 * vr, v) * (1 - smooth(0.38 * vr, 0.6 * vr, v)) + water.step * smooth(0.42 * vr, 0.6 * vr, v) : 0;
  const immersion = v => water ? water.draft * (1 - 0.7 * smooth(0.15 * vr, 0.6 * vr, v)) * (1 - smooth(0.6 * vr, vlof, v)) : 0;
  // Rocking on the swell while slow, fading out as the hull gets onto the step.
  const swell = (t, v) => water ? (1 - smooth(0, 0.4 * vr, v)) : 0;
  const comp0 = anim ? Object.fromEntries([...mainComp, ...noseComp].map(p => [p, anim.values[p]])) : {};
  // Surfaces rest where the model was drawn (poseState), and move from there.
  const rest = anim ? { ...anim.values } : {};
  const blur = { set: opts.blur ?? (() => {}) };
  // Crosswind from the right: on the runway the crew holds the wing down into it with aileron and keeps
  // straight with rudder; in the air the airplane crabs (nose into the wind) to track the centreline.
  // Gusts bump it in roll, pitch and height. iasK: what the airspeed indicator reads against true speed.
  const wind = opts.wind?.kt ? opts.wind : null, iasK = opts.iasK ?? 1, gusty = wind?.gust ? 1 : 0;
  const R2D = 180 / Math.PI;

  // The cockpit (src/fg-anim.js moves its needles, digit drums, levers and controls): what the airplane is
  // doing, engine readings from how far the engines are spun up (power 0 idle .. 1 takeoff), and what the
  // crew does with the yoke, pedals, throttles, flap and gear levers, brakes and speedbrake.
  // One setter per property, matched once; the props the airframe animates itself are not touched here.
  const RULES = [
    [/airspeed-(indicator|standby)\/indicated-speed(-numbers)?-kt$|^velocities\/airspeed-kt$/, c => c.kt],
    [/indicated-mach$|^velocities\/mach$/, c => c.kt / 661.5],
    [/tas-indicator\/indicated-speed-fps$|ground-speed-fps$/, c => c.kt * 1.68781],
    [/altimeter(\[\d+\])?\/indicated-altitude-ft$|^position\/altitude-agl-ft$|radar-altitude-ft$/, c => c.ft],
    [/setting-inhg$/, () => 29.92],
    [/setting-hpa$/, () => 1013],
    [/vertical-speed-fpm$|indicated-speed-fpm$/, c => c.fpm],
    [/^velocities\/vertical-speed-fps$|vertical-speed-indicator\/indicated-speed-fps$|\/output\/vertical-speed-fps$/, c => c.fpm / 60],
    [/^orientation\/pitch-deg$|attitude-(indicator|standby)(\[\d+\])?\/indicated-pitch-deg$/, c => c.pitch],
    // Runway 27: the heading turns left with the circuit (c.track, radians to the left of the runway heading).
    [/heading(-indicator)?.*heading-deg$|magnetic-compass\/indicated-heading-deg$|^orientation\/heading-deg$/, c => (((270 - (c.track ?? 0) * R2D) % 360) + 360) % 360],
    [/^orientation\/roll-deg$|attitude-(indicator|standby)(\[\d+\])?\/indicated-roll-deg$/, c => -(c.roll ?? 0)],
    [/^engines\/engine(\[\d+\])?\/n1$/, c => lerp(21, 92, c.power)],
    [/^engines\/engine(\[\d+\])?\/n2$/, c => lerp(60, 97, c.power)],
    [/^engines\/engine(\[\d+\])?\/rpm$/, c => c.rpm],
    [/egt-degf$/, c => lerp(850, 1550, c.power)],
    [/egt-degc$/, c => lerp(450, 850, c.power)],
    [/fuel-flow_pph$/, c => lerp(900, 6800, c.power)],
    [/fuel-flow-gph$/, c => lerp(2, 14, c.power)],
    [/mp-(osi|inhg)$/, c => lerp(14, 29, c.power)],
    [/oil-pressure-psi$/, () => 62],
    [/oil-temperature-degf$/, () => 175],
    [/cht-degf$/, c => lerp(300, 400, c.power)],
    [/epr$/, c => lerp(1.02, 1.6, c.power)],
    [/torque-ftlb$/, c => lerp(150, 1900, c.power)],
    [/thrust_lb$/, c => lerp(1000, 20000, c.power)],
    // Soviet panels in metric units (the Tu-144D's JSBSim gauges).
    [/\/V(target)?-km_h$|\/V_g-km_h(\[\d+\])?$/, c => c.kt * 1.852],
    [/\/H-m$/, c => c.ft / 3.28084],
    [/\/Habs-dot-m_s$/, c => c.fpm / 196.85],
    [/\/gauge\/M$/, c => c.kt / 661.5],
    [/propulsion\/engine(\[\d+\])?\/panel\/gauge\/n$/, c => lerp(60, 97, c.power)],
    [/propulsion\/engine(\[\d+\])?\/panel\/gauge\/egt-degC$/, c => lerp(450, 850, c.power)],
    [/propulsion\/engine(\[\d+\])?\/panel\/gauge\/throttle-pos-deg$/, c => c.throttle * 70],
    [/hydr\/panel\/gauge\/P-kgf_cm2(\[\d+\])?$/, () => 210],
    [/gear\/panel\/gauge\/brake-kgf_cm2(\[\d+\])?$/, c => c.brake * 100],
    [/^controls\/flight\/elevator$/, c => c.ele],
    [/^controls\/flight\/aileron$/, c => c.ail],
    [/^surface-positions\/left-aileron-pos-norm$/, c => c.ail],
    [/^surface-positions\/right-aileron-pos-norm$/, c => -c.ail],
    [/^controls\/flight\/rudder$/, c => c.rud],
    // JSBSim's surface angles, which some yokes and pedals follow (about 20 degrees of travel each way).
    [/^fcs\/elevator-pos-rad$/, c => c.ele * 0.35], [/^fcs\/elevator-pos-deg$/, c => c.ele * 20], [/^fcs\/elevator-pos-norm$/, c => c.ele],
    [/^fcs\/left-aileron-pos-rad$/, c => c.ail * 0.3], [/^fcs\/right-aileron-pos-rad$/, c => -c.ail * 0.3],
    [/^fcs\/left-aileron-pos-deg$/, c => c.ail * 17], [/^fcs\/right-aileron-pos-deg$/, c => -c.ail * 17],
    [/^fcs\/(left|right)-aileron-pos-norm$/, (c, p) => (/right/.test(p) ? -c.ail : c.ail)],
    [/^fcs\/rudder-pos-rad$/, c => c.rud * 0.4], [/^fcs\/rudder-pos-deg$/, c => c.rud * 23], [/^fcs\/rudder-pos-norm$/, c => c.rud],
    [/^controls\/flight\/flaps$/, c => c.flapLever],
    [/^controls\/flight\/(speedbrake|spoilers)$|^surface-positions\/speedbrake-pos-norm$|spoiler.*-pos-norm$/, c => c.speedbrake],
    [/^controls\/engines\/engine(\[\d+\])?\/throttle$/, c => c.throttle],
    [/^controls\/engines\/engine(\[\d+\])?\/(mixture|condition)$/, () => 1], // propeller pitch stays where drawn: on some models it turns the blades
    [/^controls\/engines\/engine(\[\d+\])?\/reverser$/, c => c.reverse],
    [/^controls\/gear\/gear-down$/, c => c.gearLever],
    [/^controls\/gear\/brake-(left|right)$/, c => c.brake],
    // The A320's own cockpit lever properties: flap lever in its five detents, gear lever 1 down and 2 up.
    [/^controls\/cockpit\/flaps-lever(-rotate)?$/, c => c.flapLever * 4],
    [/^controls\/cockpit\/gear-lever$/, c => (c.gearLever ? 1 : 2)],
    [/^controls\/cockpit\/rudder-pedal$/, c => c.rud],
    [/^controls\/cockpit\/brake-pedal-(left|right)$/, c => c.brake],
    [/^controls\/cockpit\/spoilers-lever-(rotate|translate)$/, c => c.speedbrake],
  ];
  const setters = anim ? anim.props.flatMap(p => { const r = RULES.find(([re]) => re.test(p)); return r ? [[p, r[1]]] : []; }) : [];
  // crew: the last cockpit state, for screens drawn over the model (src/screens.js), which read any
  // property through the same rules (readout) whether or not a mesh animation names it.
  let crew = null;
  const cockpit = c => { crew = c; if (anim) for (const [p, f] of setters) anim.values[p] = f(c, p); };
  const ruleOf = new Map();
  const readout = p => {
    if (!crew) return undefined;
    // The copilot's and standby instruments (airspeed-indicator[1]) read what the captain's do.
    if (!ruleOf.has(p)) { const q = p.replace(/\[\d+\]/g, ''); ruleOf.set(p, (RULES.find(([re]) => re.test(p)) ?? RULES.find(([re]) => re.test(q)))?.[1] ?? null); }
    const f = ruleOf.get(p);
    return f ? f(crew, p) : undefined;
  };
  let s; // simulation state
  let rotors = null; // set up below, for a helicopter
  const reset = () => {
    rotors?.rest();
    s = { rotor: 0, vz: 0, t: 0, x: 0, v: 0, h: 0, gamma: 0, pitch: waterPitch(0), yaw: 0, roll: 0, bump: 0, tR: null, tL: null, yLift: 0, wheel: 0, prop: 0, power: 0, reheat: 0, done: false, dip: immersion(0), bob: 0, wet: Boolean(water) };
    anim?.reset();
    blur.set(0);
  };
  reset();

  // How far the nose can come up on the ground before the tail (or a tail bumper) touches: rotation stops a
  // degree short of it until the model is 10 m up (the Tu-144D bumper touches at 8 degrees, the 707 tail at 9.75).
  const tailClear = (() => {
    const ground = lowestMain(); // runway level in root space, pitch 0
    const list = [];
    root.traverse(o => { if (!o.isMesh) return; for (let q = o; q; q = q.parent) if (!q.visible) return; let p = o; while (p && !p.userData.part) p = p.parent;
      if (p?.userData.system === 'gear' && !/bumper|tail-wheel|skid/.test(p.userData.id)) return; list.push(o); });
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(), mats = list.map(o => inv.clone().multiply(o.matrixWorld));
    const R = new THREE.Matrix4(), T = new THREE.Matrix4(), B = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z), w = new THREE.Vector3();
    for (let deg = 0.5; deg <= 25; deg += 0.25) {
      R.makeTranslation(pivot.x, pivot.y, pivot.z).multiply(T.makeRotationZ(-THREE.MathUtils.degToRad(deg))).multiply(B);
      for (let k = 0; k < list.length; k++) {
        const M = R.clone().multiply(mats[k]), a = list[k].geometry.attributes.position;
        for (let i = 0; i < a.count; i += 3) if (w.fromBufferAttribute(a, i).applyMatrix4(M).y < ground - 0.02) return deg;
      }
    }
    return 25;
  })();

  const tailArm = Math.max(1, box.max.x - pivot.x);

  // Rotors (parts of system 'rotor'): each main rotor turns about a vertical axis through its hub, found as the
  // middle of its blades; tandem rotors (the Chinook) are told apart by where they stand, coaxial ones (the
  // Ka-50) by height, and those turn opposite ways. Tail rotors turn about a lateral axis. They are shown at a
  // rate the eye can follow, like the propellers.
  rotors = heli ? (() => {
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(), main = new Map(), tails = [], b = new THREE.Box3();
    root.traverse(o => {
      if (!o.isMesh) return;
      let p = o; while (p && !p.userData.part) p = p.parent;
      // A drive shaft filed with the rotors (the EC130's tail drive) does not turn about a rotor axis.
      if (p?.userData.system !== 'rotor' || /drive|shaft/.test(p.userData.id) || /protec|guard/i.test(o.userData.source ?? o.name)) return;
      const c = b.setFromObject(o).applyMatrix4(inv).getCenter(new THREE.Vector3());
      // A tail rotor hub filed with the main rotor head (the S-64's) turns with the tail rotor.
      if (/tail/.test(p.userData.id) || /tail/i.test(o.userData.source ?? o.name)) tails.push({ o, c });
      else { if (!main.has(p.userData.id)) main.set(p.userData.id, { items: [], box: new THREE.Box3() }); const g = main.get(p.userData.id); g.items.push({ o, c }); g.box.expandByPoint(c); }
    });
    // The hub: the middle of the rotor's vertices (blades lie evenly round it, so do the pieces of its head;
    // the middle of the pieces' boxes would lean toward a head drawn in many small parts, like the Alouette's).
    const v = new THREE.Vector3();
    const centroid = items => {
      const c = new THREE.Vector3(); let n = 0;
      for (const { o } of items) { const M = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) { c.add(v.fromBufferAttribute(a, i).applyMatrix4(M)); n++; } }
      return n ? c.divideScalar(n) : c;
    };
    // The shaft: the normal of the plane the blades sweep (a mast is often tilted, the S-64's forward and its tail
    // rotor canted), from the spread of the rotor's vertices about its hub. A two-blade rotor spans only a line,
    // which leaves its plane open: it keeps the given axis.
    // The exact shaft, where a rotor places one blade file once per blade (most packages): the copies are the same
    // blade turned about the shaft, so the gap between a vertex in one copy and the same vertex in another lies
    // square to the shaft, and the middle of a vertex's copies lies on it. Returns null without two copies.
    const fromCopies = (items, given) => {
      // Copies by name first (a blade file placed once per blade); only a rotor without any (the EC135's blade1
      // to blade4, the Chinook's Blade.11 to .13, all in one file) pairs numbered names, which elsewhere (blade1 to
      // blade4 as the segments of one blade) would pair pieces that are not copies.
      const group = norm => { const m = new Map(); for (const { o } of items) { const k = `${o.userData.file}|${norm(o.userData.source ?? o.name)}|${o.geometry.attributes.position.count}`; if (!m.has(k)) m.set(k, []); m.get(k).push(o); } return m; };
      let sets = group(n => n), numbered = false;
      if (![...sets.values()].some(c => c.length > 1)) { sets = group(n => n.replace(/\d+/g, '#')); numbered = true; }
      // Blades drawn one by one do not share a vertex order: each copy then stands for its middle, and the middles
      // of evenly spaced blades lie on a circle round the shaft.
      if (numbered) for (const [k, copies] of sets) sets.set(k, copies.map(o => ({ middle: centroid([{ o }]) })));
      const C = [0, 0, 0, 0, 0, 0], mid = new THREE.Vector3(), p0 = new THREE.Vector3(), w = new THREE.Vector3(), m = new THREE.Vector3();
      let n = 0, nm = 0;
      for (const copies of sets.values()) {
        if (copies.length < 2) continue;
        const at = (o, i, out) => (o.middle ? out.copy(o.middle) : out.fromBufferAttribute(o.geometry.attributes.position, i).applyMatrix4(o.M));
        if (!copies[0].middle) for (const o of copies) o.M = inv.clone().multiply(o.matrixWorld);
        const count = copies[0].middle ? 1 : copies[0].geometry.attributes.position.count;
        for (let i = 0; i < count; i += 3) {
          at(copies[0], i, p0);
          m.copy(p0);
          for (let k = 1; k < copies.length; k++) {
            at(copies[k], i, w);
            m.add(w);
            w.sub(p0);
            C[0] += w.x * w.x; C[1] += w.y * w.y; C[2] += w.z * w.z; C[3] += w.x * w.y; C[4] += w.x * w.z; C[5] += w.y * w.z; n++;
          }
          mid.add(m.divideScalar(copies.length)); nm++;
        }
      }
      if (n < 3) return null;
      // A two-blade rotor spans little more than a strip (blade length by chord), which is still clear of its thickness.
      const d = smallestAxis(C, 0.002);
      if (!d || Math.abs(d.dot(given)) < Math.cos(THREE.MathUtils.degToRad(25))) return null;
      return { axis: d.dot(given) < 0 ? d.negate() : d, c: mid.divideScalar(nm) };
    };
    // The eigenvector of the smallest spread of a covariance (xx yy zz xy xz yz), by Jacobi rotations; null when
    // the two largest spreads are not both clear of it.
    function smallestAxis(Cv, flat = 0.15) {
      const A = [[Cv[0], Cv[3], Cv[4]], [Cv[3], Cv[1], Cv[5]], [Cv[4], Cv[5], Cv[2]]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      for (let sweep = 0; sweep < 30; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
        if (Math.abs(A[p][q]) < 1e-12) continue;
        const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
        for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = cs * akp - sn * akq; A[k][q] = sn * akp + cs * akq; }
        for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = cs * apk - sn * aqk; A[q][k] = sn * apk + cs * aqk; }
        for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq; }
      }
      const ev = [0, 1, 2].map(k => ({ l: A[k][k], d: new THREE.Vector3(V[0][k], V[1][k], V[2][k]) })).sort((p, q) => q.l - p.l);
      return ev[1].l < flat * ev[0].l || ev[2].l > 0.5 * ev[1].l ? null : ev[2].d.normalize();
    }
    const shaftOf = (items, hub, given) => {
      const C = [0, 0, 0, 0, 0, 0]; let n = 0; // xx yy zz xy xz yz
      for (const { o } of items) { const M = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; for (let i = 0; i < a.count; i += 2) { v.fromBufferAttribute(a, i).applyMatrix4(M).sub(hub); C[0] += v.x * v.x; C[1] += v.y * v.y; C[2] += v.z * v.z; C[3] += v.x * v.y; C[4] += v.x * v.z; C[5] += v.y * v.z; n++; } }
      if (!n) return given.clone();
      const A = [[C[0], C[3], C[4]], [C[3], C[1], C[5]], [C[4], C[5], C[2]]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      // Jacobi rotations: A becomes diagonal (the eigenvalues), V holds the eigenvectors in its columns.
      for (let sweep = 0; sweep < 30; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
        if (Math.abs(A[p][q]) < 1e-12) continue;
        const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
        for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = cs * akp - sn * akq; A[k][q] = sn * akp + cs * akq; }
        for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = cs * apk - sn * aqk; A[q][k] = sn * apk + cs * aqk; }
        for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq; }
      }
      const ev = [0, 1, 2].map(k => ({ l: A[k][k], d: new THREE.Vector3(V[0][k], V[1][k], V[2][k]) })).sort((p, q) => q.l - p.l);
      if (ev[1].l < 0.15 * ev[0].l) return given.clone();
      const d = ev[2].d.normalize();
      // Within 25 degrees of the given axis, or it is not the shaft this rotor turns on.
      if (Math.abs(d.dot(given)) < Math.cos(THREE.MathUtils.degToRad(25))) return given.clone();
      return d.dot(given) < 0 ? d.negate() : d;
    };
    // One group per rotor part, its hub the middle of the part (blades lie evenly round it); a rotor head filed
    // apart from its blades (the Ka-50, the Black Hawk) joins the blades whose hub it sits on.
    const groups = [];
    for (const g of main.values()) {
      const h = centroid(g.items), same = groups.find(q => Math.hypot(q.x - h.x, q.z - h.z) < 1.5);
      if (same) same.items.push(...g.items); else groups.push({ items: [...g.items], x: h.x, z: h.z });
    }
    // A merged group (head and blades) takes the middle of all its vertices.
    for (const g of groups) { const h = centroid(g.items); g.x = h.x; g.z = h.z; }
    // Turning direction seen from above: counterclockwise (American rotors), or clockwise (takeoff.rotor_cw: Russian
    // and French ones). Tandem rotors: the front one as given, the rear one the other way.
    const dir0 = cfg.rotor_cw ? -1 : 1;
    groups.sort((p, q) => p.x - q.x);
    const spins = [], discs = [];
    // A rotor's disc for the blur (src/takeoff.js): hub, shaft, radius, and the blades (pieces reaching past
    // half of it; the head stays solid).
    const discOf = (items, c, axis) => {
      const w = new THREE.Vector3(), reach = new Map();
      let R = 0;
      for (const { o } of items) { const M = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position; let r0 = 0; for (let i = 0; i < a.count; i += 2) { w.fromBufferAttribute(a, i).applyMatrix4(M).sub(c); r0 = Math.max(r0, w.addScaledVector(axis, -w.dot(axis)).length()); } reach.set(o, r0); R = Math.max(R, r0); }
      discs.push({ c: c.clone(), axis: axis.clone(), R, blades: items.map(i => i.o).filter(o => reach.get(o) > 0.45 * R) });
    };
    groups.forEach((g, k) => {
      // Coaxial: a gap of more than 0.4 m in height splits upper from lower. A blade drawn in several pieces
      // (one file placed per blade) is judged as a whole, by the middle height of its file.
      const keyOf = i => (i.o.userData.entry ? `e${i.o.userData.entry}` : i.o.uuid);
      const hOf = new Map();
      for (const i of g.items) { const k2 = keyOf(i), e = hOf.get(k2) ?? [0, 0]; hOf.set(k2, [e[0] + i.c.y, e[1] + 1]); }
      const yOf = i => { const [sum, n] = hOf.get(keyOf(i)); return sum / n; };
      const ys = g.items.map(yOf).sort((a, c) => a - c);
      let cut = Infinity;
      for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > 0.4 && ys[ys.length - 1] - ys[0] > 0.8) { cut = (ys[i] + ys[i - 1]) / 2; break; }
      // Each rotor of a coaxial pair is fitted on its own copies.
      const up = new THREE.Vector3(0, 1, 0), levels = cut === Infinity ? [g.items] : [g.items.filter(i => yOf(i) <= cut), g.items.filter(i => yOf(i) > cut)];
      const fit = new Map();
      for (const items of levels) {
        const cp = fromCopies(items, up), c = cp?.c ?? centroid(items), axis = cp?.axis ?? shaftOf(items, c, up);
        discOf(items, c, axis);
        for (const i of items) fit.set(i, { c, axis });
      }
      // Coaxial: the upper rotor turns the other way from the lower one.
      for (const i of g.items) spins.push({ o: i.o, c: fit.get(i).c, axis: fit.get(i).axis, dir: dir0 * (yOf(i) > cut ? -1 : 1) * (k % 2 ? -1 : 1), rate: 1 });
    });
    if (tails.length) {
      const side = new THREE.Vector3(0, 0, 1), cp = fromCopies(tails, side);
      const c = cp?.c ?? centroid(tails), axis = cp?.axis ?? shaftOf(tails, c, side);
      discOf(tails, c, axis);
      for (const i of tails) spins.push({ o: i.o, c, axis, dir: 1, rate: 2 });
    }
    for (const sp of spins) {
      sp.m0 = sp.o.matrix.clone();
      sp.toRoot = inv.clone().multiply(sp.o.parent.matrixWorld);
      sp.fromRoot = sp.toRoot.clone().invert();
    }
    const R = new THREE.Matrix4(), T = new THREE.Matrix4(), B = new THREE.Matrix4();
    let angle = 0, speed = 0;
    return {
      count: spins.length, discs,
      // speed: 0 stopped .. 1 flight rpm. The blades advance a fixed 6 degrees each frame drawn at full rpm (a tenth
      // of the gap between six blades), whatever the frame rate: turning by time, a slow frame rate makes them jump
      // most of the way to the next blade, and they seem to shake or creep backwards. The blur shows the speed.
      turn: (dt, k) => { speed = k; },
      apply: () => {
        angle += 6 * speed;
        for (const sp of spins) {
          R.makeRotationAxis(sp.axis, THREE.MathUtils.degToRad(angle * sp.rate * sp.dir));
          T.makeTranslation(sp.c.x, sp.c.y, sp.c.z).multiply(R).multiply(B.makeTranslation(-sp.c.x, -sp.c.y, -sp.c.z));
          sp.o.matrixAutoUpdate = false;
          sp.o.matrix.copy(sp.fromRoot).multiply(T).multiply(sp.toRoot).multiply(sp.m0);
          sp.o.matrixWorldNeedsUpdate = true;
        }
      },
      rest: () => {
        angle = 0; speed = 0;
        for (const sp of spins) { sp.o.matrix.copy(sp.m0); sp.o.matrix.decompose(sp.o.position, sp.o.quaternion, sp.o.scale); sp.o.matrixAutoUpdate = true; sp.o.matrixWorldNeedsUpdate = true; }
      },
    };
  })() : null;

  // Helicopter takeoff (see heli above): hover height, climb rate and attitudes from the takeoff block.
  const HOV = (cfg.hover_ft ?? 5) / FT, climbRate = (cfg.climb_fpm ?? 1000) / FT / 60, hoverPitch = cfg.hover_pitch_deg ?? 2;
  const heliAccel = (vr * vr) / (2 * cfg.roll_m);
  function heliStep(dt) {
    s.t += dt;
    const t = s.t;
    s.rotor = smooth(0.5, RUNUP, t);
    rotors?.turn(dt, s.rotor);
    if (s.tL === null && t >= RUNUP + 1) s.tL = t;
    if (s.tL !== null && s.tR === null && t >= s.tL + 6) s.tR = t;
    let vz = 0;
    if (s.tR !== null) {
      s.v = Math.min(vr, s.v + heliAccel * smooth(s.tR, s.tR + 1.5, t) * dt);
      vz = climbRate * smooth(0.25 * vr, 0.9 * vr, s.v);
      s.h += vz * dt;
    } else if (s.tL !== null) {
      const h = HOV * smooth(s.tL, s.tL + 3, t);
      vz = (h - s.h) / dt;
      s.h = h;
    }
    s.gamma = s.tR === null ? 0 : Math.atan2(vz, Math.max(s.v, 1));
    s.vz = vz;
    // Where the airframe is held when the circuit takes over (src: placeP).
    s.yLift = -lowestMain();
    // Nose a little up as it lifts, down to accelerate, and back up toward the climb attitude at climb speed.
    const lift = s.tL === null ? 0 : hoverPitch * smooth(s.tL, s.tL + 2, t);
    const forward = s.tR === null ? lift : lerp(lift, cfg.transition_pitch_deg ?? -8, smooth(s.tR, s.tR + 2, t));
    s.pitch = lerp(forward, cfg.pitch_deg ?? -3, smooth(0.6 * vr, vr, s.v));
    s.x += s.v * dt;
    // Crosswind: in the hover it leans into the wind from the right; flying, it crabs into it. Near the
    // ground the gusts are small, so a skid does not dip into it.
    const wk = windAt(wind, t), wv = wk * KT, air = smooth(8, 20, s.v), clear = Math.min(1, s.h / 2);
    if (wind) {
      s.yaw = -Math.atan2(wv, Math.max(s.v, 1)) * R2D * air;
      s.roll = (-Math.min(5, wk / 4) * (1 - air) + gusty * 2.5 * noise(t * 0.8, 2)) * clear;
      s.bump = gusty * 0.3 * noise(t * 0.6, 3) * clear;
    }
    const power = s.rotor * (s.tL === null ? 0.3 : lerp(0.3, 1, smooth(s.tL - 1, s.tL + 1, t)));
    s.power = power;
    s.reheat = 0;
    s.prop += lerp(0, 5400, s.rotor) * dt;
    blur.set(0);
    if (anim) {
      for (const p of rpmProps) anim.spin[p] = s.prop;
      // Retractable gear (the Mi-24) comes up once it is climbing away.
      for (const p of gearProps) anim.values[p] = s.tR === null ? 1 : 1 - smooth(s.tR + 5, s.tR + 5 + gearTime, t);
      // The crew: collective up to lift, cyclic forward to accelerate and eased back for the climb.
      const ele = THREE.MathUtils.clamp((s.pitch - lift) / 20, -0.5, 0.5);
      cockpit({
        kt: (s.v / KT) * iasK, ft: s.h * FT, fpm: vz * FT * 60, pitch: s.pitch, roll: s.roll, power, rpm: lerp(0, cfg.rpm ?? 100, s.rotor),
        ele, ail: 0.05 * Math.sin(t * 1.1 + 0.6) * (s.tL === null ? 0.2 : 1) + (s.roll ? -s.roll / 25 : 0), rud: 0.06 * Math.sin(t * 0.8) * (s.tL === null ? 0.2 : 1),
        throttle: s.tL === null ? 0.25 * smooth(1, RUNUP, t) : lerp(0.25, s.tR === null ? 0.65 : 0.8, smooth(s.tL - 1, s.tL + 2, t)),
        reverse: 0, brake: 0, speedbrake: 0, gearLever: s.tR === null || t < s.tR + 4 ? 1 : 0, flapLever: 0,
      });
      anim.apply();
    }
    if (s.tR !== null && t - s.tR > 30) s.done = true;
  }

  function step(dt) {
    if (heli) return heliStep(dt);
    s.t += dt;
    const t = s.t;
    const rpm = t < 2 ? 700 : lerp(700, cfg.rpm ?? 2800, smooth(2, RUNUP, t));
    if (t > RUNUP) {
      const a = s.tL === null ? accel : accel * 0.35;
      s.v += a * dt;
    }
    if (s.tR === null && s.v >= vr) s.tR = t;
    if (tail && s.tR === null) s.pitch = -tail * smooth(0.35 * vr, 0.8 * vr, s.v);
    if (water && s.tL === null) {
      const k = swell(t, s.v);
      s.dip = immersion(s.v);
      s.bob = 0.06 * water.draft * Math.sin(t * 1.3) * k;
      if (s.tR === null) s.pitch = waterPitch(s.v) + 0.5 * Math.sin(t * 0.9 + 0.7) * k;
    } else s.dip = s.bob = 0;
    if (s.tR !== null) {
      // The nose comes up as a pilot raises it: the pitch rate builds over the first half second, eases off
      // as the attitude nears its target, and the tail-strike limit near the runway gives way as the airplane
      // climbs, so there is no corner where the rotation stops and starts again.
      // Climbing h above the runway, the tail (arm metres behind the main wheels) can swing atan(h / arm) further down.
      const cap = Math.min(pitchMax, tailClear - 1 + R2D * Math.atan(s.h / tailArm));
      const rate = (tail ? 1.5 : 2.6) * smooth(s.tR, s.tR + 0.6, t);
      s.pitch = Math.min(cap, s.pitch + Math.min(rate, Math.max(0, (cap - s.pitch) * 1.2)) * dt);
    }
    if (s.tL === null && s.v >= vlof) { s.tL = t; s.yLift = -lowestMain(); }
    if (s.tL !== null) {
      s.gamma = THREE.MathUtils.degToRad(climb) * smooth(s.tL, s.tL + 5, t);
      s.h += s.v * Math.sin(s.gamma) * dt;
    }
    s.x += s.v * Math.cos(s.gamma) * dt;
    const wk = windAt(wind, t), wv = wk * KT;
    if (wind) {
      const air = s.tL === null ? 0 : smooth(s.tL, s.tL + 4, t), low = s.tL === null ? 0 : smooth(s.tL, s.tL + 2.5, t);
      s.yaw = -Math.atan2(wv, Math.max(s.v, 1)) * R2D * air;
      const clear = Math.min(1, s.h / 10); // close to the runway the bumps are small, or a wheel would dip into it
      s.roll = gusty * 3.5 * noise(t * 0.8, 2) * low * clear; // level on the runway: a roll there would dip the wheels on one side
      s.bump = gusty * 0.6 * noise(t * 0.6, 3) * low * clear;
    }
    // Wheels roll with the ground speed and are braked after liftoff; the propellers are shown at a rate
    // the eye can follow (true rates alias into a standstill at screen frame rates).
    const groundV = s.tL === null ? s.v : s.v * Math.max(0, 1 - (t - s.tL) / 3);
    s.wheel += groundV * FT * 6 * dt;
    // Propellers turn visibly at idle; spun up they are a blur, so the blades fade into a faint disc
    // (src/takeoff.js, propellerBlur) and spin fast enough not to be followed.
    const power = smooth(0, 1, (rpm - 700) / ((cfg.rpm ?? 2800) - 700));
    s.prop += lerp(540, 5400, power) * dt;
    blur.set(smooth(0.15, 0.6, power));
    // Engine output for the exhaust (src/engine-glow.js): power, and reheat while the throttles are fully forward.
    s.power = power;
    s.reheat = s.tL !== null && t - s.tL > 20 ? 1 - smooth(s.tL + 20, s.tL + 21, t) : smooth(RUNUP - 1, RUNUP, t);
    if (anim) {
      const after = s.tL === null ? -1 : t - s.tL;
      for (const p of gearProps) anim.values[p] = after < 3 ? 1 : 1 - smooth(3, 3 + gearTime, after);
      const tR = s.tR ?? Infinity, tL = s.tL;
      for (const p of mainComp) anim.values[p] = comp0[p] * (1 - (tL !== null ? 1 : smooth(tR, tR + (vlof - vr) / accel, t)));
      for (const p of noseComp) anim.values[p] = comp0[p] * (1 - smooth(tR, tR + 1.2, t));
      // Tailwheel: stick back to hold the tail down, forward to raise it, then back to fly off.
      // Flying boat: yoke back to hold the bow up over the hump, eased forward once it is planing on the step.
      const pre = tail ? (s.v < 0.35 * vr ? -0.35 : 0.3 * (1 - smooth(0.8 * vr, vr, s.v))) : water ? lerp(-0.45, -0.1, smooth(0.35 * vr, 0.6 * vr, s.v)) : 0;
      const ele = t < tR - 0.4 ? pre : tL === null ? lerp(pre, -0.55, smooth(tR - 0.4, tR + 0.6, t)) : lerp(-0.55, -0.12, smooth(tL, tL + 8, t));
      for (const p of anim.props) {
        if (/elevator-pos-norm$/.test(p)) anim.values[p] = rest[p] + ele;
        else if (/(flap|slat)(-inner|-outer)?-pos-norm$/.test(p)) anim.values[p] = rest[p] + flaps * (after < 14 ? 1 : 1 - smooth(14, 22, after));
        else if (p === nose?.prop) anim.values[p] = nose.value * smooth(0, RUNUP - 1, t) * (after < 20 ? 1 : 1 - smooth(20, 30, after));
        else if (/velocities\/uBody-fps$/.test(p)) anim.spin[p] = s.wheel;
      }
      for (const p of rpmProps) anim.spin[p] = s.prop;
      // The crew: brakes held through the run-up and released, throttles forward ahead of the engines, small
      // pedal and aileron corrections down the runway, gear lever up once climbing, flap lever ahead of the flaps.
      const wob = s.v > 2 && (tL === null || after < 6) ? 1 : 0.3;
      cockpit({
        kt: (s.v / KT) * iasK, ft: s.h * FT, fpm: s.v * Math.sin(s.gamma) * FT * 60, pitch: s.pitch, roll: s.roll, power, rpm,
        ele, ail: 0.06 * wob * Math.sin(t * 1.1 + 0.6) + (wind && tL === null ? Math.min(0.6, wk / 30) * lerp(1, 0.3, smooth(0, vr, s.v)) : 0) + gusty * 0.15 * noise(t, 4),
        rud: (tL === null ? 0.1 : 0.03) * Math.sin(t * 0.8) - (wind && tL === null ? Math.min(0.4, wk / 40) * smooth(0.3 * vr, vr, s.v) : 0),
        throttle: tL !== null && after > 20 ? lerp(1, 0.88, smooth(20, 23, after)) : smooth(1.2, 3, t),
        reverse: 0, brake: t < RUNUP && !water ? 1 : 0, speedbrake: 0,
        gearLever: after < 2.5 ? 1 : 0, flapLever: flaps * (after < 13 ? 1 : 0),
      });
      anim.apply();
    }
    if (s.tL !== null && t - s.tL > 32) s.done = true;
  }

  // Place the model: forward along -x, lifted so the main wheels stay on the ground until liftoff, pitched about them.
  const M = new THREE.Matrix4(), R = new THREE.Matrix4(), P = new THREE.Matrix4();
  const place = () => {
    // After liftoff the climb carries the model, but the nose keeps coming up: wheels aft of the pivot (the
    // 747's body gear) must not swing into the runway while it is still close.
    // A helicopter keeps the lowest point of its skids or wheels s.h above the ground, whatever its attitude.
    if (heli) { pose(-s.x, -lowestMain() + s.h + s.bump, s.pitch, s.yaw, s.roll); return; }
    const y = s.tL === null ? -lowestMain() - s.dip + s.bob : Math.max(s.yLift + s.h, s.h < 20 ? -lowestMain() : -Infinity);
    root.matrixAutoUpdate = false;
    pose(-s.x, y + s.bump, s.pitch, s.yaw, s.roll);
  };
  // Translate, then turn about the main wheels: heading (yaw, + to the left), pitch (+ nose up), roll (+ right wing up).
  const RY = new THREE.Matrix4(), RX = new THREE.Matrix4();
  function pose(x, y, pitch, yaw, roll, z = 0) {
    root.matrixAutoUpdate = false;
    M.makeTranslation(x, y, z).multiply(P.makeTranslation(pivot.x, pivot.y, pivot.z));
    if (yaw) M.multiply(RY.makeRotationY(THREE.MathUtils.degToRad(yaw)));
    M.multiply(R.makeRotationZ(-THREE.MathUtils.degToRad(pitch)));
    if (roll) M.multiply(RX.makeRotationX(THREE.MathUtils.degToRad(roll)));
    M.multiply(P.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    root.matrix.copy(M);
    root.matrixWorldNeedsUpdate = true;
    rotors?.apply();
  }

  if (opts.kind === 'landing') return landing();
  if (opts.kind === 'circuit') return circuit();
  return {
    anim, cfg, water, heli, rotors, pivot, lowestMain, tailClear, place, step, vr, RUNUP, gearTime, gearProps, tail, readout, iasK,
    get s() { return s; }, get crew() { return crew; },
    reset: () => { reset(); },
  };

  /**
   * Landing from the model's published figures (model.landing): a 3 degree approach from 50 m with the gear
   * down and landing flaps, a flare from 7 m that raises the nose (a degree short of a tail strike) and
   * takes the sink down to a metre a second, the mains first, the nose lowered, and a braked rollout.
   */
  function landing() {
    if (heli) return heliLanding();
    const lc = model.landing, KT_ = 0.514444, jet = Boolean(cfg.jet);
    const vapp = lc.vapp_kt * KT_, decel = (0.97 * vapp) ** 2 / (2 * lc.roll_m), glide = THREE.MathUtils.degToRad(lc.glide_deg ?? 3);
    // A tailwheel airplane comes in with its tail up (nose down from its three-point rest, pitch 0 here) and
    // flares onto all three wheels at once.
    const H0 = lc.from_m ?? 50, FLARE = Math.min(lc.flare_m ?? 7, H0 * 0.5), SINK_TD = 1.0, appPitch = lc.pitch_deg ?? (tail ? -0.8 * tail : 2.5);
    const flarePitch = Math.min(lc.flare_deg ?? (tail ? 0 : appPitch + 3), tailClear - 1);
    const TD = lc.touchdown_m ?? 400; // past the threshold, which is 100 m behind the takeoff's start
    // Where the approach starts: far enough out that the mains, after the flare, touch down TD metres past the
    // threshold (a quick run of the vertical profile alone gives the distance flown to touchdown).
    const toTouchdown = (() => {
      let h = H0, t = 0, tF = null, x = 0, v = vapp, sink = vapp * Math.sin(glide);
      while (h > 0 && t < 120) { t += 0.01; if (tF === null && h <= FLARE) tF = t; if (tF !== null) { const f = smooth(tF, tF + 3, t); sink = lerp(vapp * Math.sin(glide), SINK_TD, f); v = vapp * lerp(1, 0.97, f); } h -= sink * 0.01; x += v * 0.01; }
      return x;
    })();
    let L;
    // from: the circuit hands over on final, keeping its clock and propeller and wheel angles.
    const resetL = (from = null) => {
      if (!from) anim?.reset();
      // In the air the oleos hang extended: compression 0, from the first frame.
      if (anim) { for (const p of [...mainComp, ...noseComp]) anim.values[p] = 0; anim.apply(); }
      L = { t: from?.t ?? 0, x: TD - 100 - toTouchdown, v: vapp, h: H0, pitch: appPitch, yaw: 0, roll: 0, bump: 0, tF: null, tD: null, tN: null, wheel: from?.wheel ?? 0, prop: from?.prop ?? 0, done: false, sink: vapp * Math.sin(glide), dip: 0, bob: 0, wet: Boolean(water) };
      blur.set(1);
    };
    resetL();
    const stepL = dt => {
      L.t += dt;
      if (L.tD === null) {
        if (L.tF === null && L.h <= FLARE) L.tF = L.t;
        if (L.tF !== null) {
          const f = smooth(L.tF, L.tF + 3, L.t);
          L.pitch = lerp(appPitch, flarePitch, f);
          L.sink = lerp(vapp * Math.sin(glide), SINK_TD, f);
          L.v = vapp * lerp(1, 0.97, f);
        }
        L.h -= L.sink * dt;
        if (L.h <= 0) { L.h = 0; L.tD = L.t; L.pitchTD = L.pitch; }
      } else if (water) {
        // On the step: the attitude eases from the flare to the planing angle, the bow comes up as the hull
        // drops off the step and pushes its bow wave, and it settles to float at its draft, rocking.
        const after = L.t - L.tD, k = swell(L.t, L.v);
        L.v = Math.max(0, L.v - decel * dt);
        L.dip = immersion(L.v);
        L.bob = 0.06 * water.draft * Math.sin(L.t * 1.3) * k;
        L.pitch = lerp(L.pitchTD, waterPitch(L.v) + 0.5 * Math.sin(L.t * 0.9 + 0.7) * k, smooth(0.3, 3, after));
        if (L.tN === null && L.v < 0.42 * vr) L.tN = L.t;
        if (L.v === 0 && after > 8) L.done = true;
      } else {
        // Mains down: hold the attitude a moment, then lower the nose; brakes and reversers to a stop.
        const after = L.t - L.tD;
        if (after > 1.5) L.pitch = Math.max(0, L.pitch - 2 * dt);
        if (L.tN === null && L.pitch <= 0) L.tN = L.t;
        L.v = Math.max(0, L.v - decel * dt);
        if (L.v === 0 && L.t - L.tD > 5) L.done = true;
      }
      L.x += L.v * dt;
      // Crosswind: crabbed on the approach, the crab kicked out with rudder in the flare and the into-wind
      // wing lowered, level again as the wheels touch; gusts bump it until the flare.
      const wk = windAt(wind, L.t), wv = wk * KT;
      if (wind) {
        const decrab = L.tF === null ? 0 : smooth(L.tF, L.tF + 2.5, L.t), airborne = L.tD === null ? 1 : 0;
        L.yaw = -Math.atan2(wv, L.v) * R2D * (1 - decrab) * airborne;
        const wingLow = -Math.min(3, wk / 5) * decrab * Math.min(1, L.h / (FLARE * 0.5));
        const calm = L.tF === null ? 1 : 1 - smooth(L.tF, L.tF + 1.5, L.t);
        L.roll = airborne * (wingLow + gusty * 3 * noise(L.t * 0.8, 2) * calm);
        L.bump = airborne * gusty * 0.5 * noise(L.t * 0.6, 3) * calm;
      }
      if (L.tD !== null) L.wheel += L.v * FT * 6 * dt;
      // On the approach a propeller runs near full rpm in fine pitch, a blur like the takeoff's; after
      // touchdown it winds down with the ground speed.
      const turn = L.tD === null ? 1 : Math.min(1, L.v / vapp);
      L.prop += lerp(540, 5400, turn) * dt;
      blur.set(smooth(0.15, 0.6, turn));
      L.power = L.tD === null ? (L.tF === null ? 0.35 : 0.35 * (1 - smooth(L.tF, L.tF + 2, L.t))) : jet && L.v > 60 * KT_ ? 0.55 : 0.05;
      L.reheat = 0;
      if (anim) {
        for (const p of gearProps) anim.values[p] = 1;
        const tD = L.tD ?? Infinity, tN = L.tN ?? Infinity;
        for (const p of mainComp) anim.values[p] = comp0[p] * smooth(tD, tD + 0.5, L.t);
        for (const p of noseComp) anim.values[p] = comp0[p] * smooth(tN, tN + 0.5, L.t);
        const ele = L.tF === null ? -0.1 : L.tD === null ? lerp(-0.1, -0.55, smooth(L.tF, L.tF + 2, L.t)) : (water ? lerp(-0.55, -0.35, smooth(tD, tD + 4, L.t)) : lerp(-0.55, 0, smooth(tD + 1.5, tD + 4, L.t)));
        for (const p of anim.props) {
          if (/elevator-pos-norm$/.test(p)) anim.values[p] = rest[p] + ele;
          else if (/(flap|slat)(-inner|-outer)?-pos-norm$/.test(p)) anim.values[p] = rest[p] + (lc.flaps ?? 1);
          else if (p === nose?.prop) anim.values[p] = nose.value;
          else if (/velocities\/uBody-fps$/.test(p)) anim.spin[p] = L.wheel;
        }
        for (const p of rpmProps) anim.spin[p] = L.prop;
        // The crew: approach power, throttles closed in the flare, then (jets) reversers and speedbrake on
        // touchdown, reversers stowed by 60 kt, brakes once the nose is down; small corrections on the way in.
        const power = L.tD === null ? (L.tF === null ? 0.35 : 0.35 * (1 - smooth(L.tF, L.tF + 2, L.t))) : jet && L.v > 60 * KT_ ? 0.55 : 0.05;
        const rev = jet && L.tD !== null && L.v > 60 * KT_ ? smooth(tD, tD + 1.5, L.t) : 0;
        cockpit({
          kt: (L.v / KT_) * iasK, ft: L.h * FT, fpm: L.tD === null ? -L.sink * FT * 60 : 0, pitch: L.pitch, roll: L.roll, power, rpm: lerp(700, cfg.rpm ?? 2800, power),
          ele, ail: (L.tD === null ? 0.07 * Math.sin(L.t * 0.9) : wind ? Math.min(0.6, wk / 30) * lerp(1, 0.3, L.v / vapp) : 0) + (wind && L.tD === null ? -L.roll / 12 : 0),
          rud: (L.tD === null ? 0.05 * Math.sin(L.t * 0.6 + 1) : 0.06 * Math.sin(L.t * 1.2) * (L.v > 5 ? 1 : 0)) + (wind && L.tF !== null && L.tD === null ? -Math.min(0.5, wk / 30) : 0),
          throttle: L.tD === null ? (L.tF === null ? 0.35 : 0.35 * (1 - smooth(L.tF, L.tF + 2, L.t))) : 0,
          reverse: rev > 0.5 ? 1 : 0, brake: !water && L.tN !== null && L.v > 0 ? 0.8 : 0, speedbrake: jet && L.tD !== null ? smooth(tD, tD + 1, L.t) : 0,
          gearLever: 1, flapLever: lc.flaps ?? 1,
        });
        anim.apply();
      }
    };
    const placeL = () => {
      // In the air the lowest point of the gear (pitched) is L.h above the runway; on it, on the runway.
      const y = -lowestMain() + (L.tD === null ? L.h + L.bump : L.bob - L.dip);
      pose(-L.x, y, L.pitch, L.yaw, L.roll);
    };
    // lowestMain reads s.pitch: point it at the landing state.
    s = new Proxy({}, { get: (_, k) => L[k] });
    return {
      anim, cfg, water, landing: lc, pivot, lowestMain, tailClear, place: placeL, step: stepL, vapp, gearProps, tail, readout, iasK,
      get s() { return L; }, get crew() { return crew; },
      reset: () => { resetL(); }, begin: from => resetL(from),
      start: { x: TD - 100 - toTouchdown, h: H0, pitch: appPitch, glide, flaps: lc.flaps ?? 1 },
    };
  }

  /**
   * Helicopter landing (model.landing): a steep approach (glide_deg, 8 by default, from from_m) slowing all the
   * way down it to come to a hover over the spot it took off from, a few seconds' hover, a vertical set-down,
   * and the rotors left turning. tF: the nose comes up to slow down; tH: hovering; tD: on the ground.
   */
  function heliLanding() {
    const lc = model.landing, vapp = lc.vapp_kt * KT, glide = THREE.MathUtils.degToRad(lc.glide_deg ?? 8), H0 = lc.from_m ?? 60;
    const r0 = (H0 - HOV) / Math.tan(glide), decel = (vapp * vapp) / (2 * r0), appPitch = lc.pitch_deg ?? 1, flare = lc.flare_deg ?? 6;
    let L;
    const resetL = (from = null) => {
      if (!from) { anim?.reset(); rotors?.rest(); }
      L = { t: from?.t ?? 0, r: r0, x: -r0, v: vapp, h: H0, pitch: appPitch, yaw: 0, roll: 0, bump: 0, tF: null, tH: null, tD: null, tN: null, sink: 0, pitchH: appPitch,
        wheel: 0, prop: from?.prop ?? 0, rotor: 1, power: 0.5, reheat: 0, done: false, dip: 0, bob: 0, wet: false };
      blur.set(0);
    };
    resetL();
    const stepL = dt => {
      L.t += dt;
      const t = L.t, h0 = L.h;
      if (L.tH === null) {
        // Slowing evenly down the glide path, to a standstill over the spot at hover height.
        L.v = Math.max(0.6, Math.sqrt(2 * decel * L.r));
        L.r = Math.max(0, L.r - L.v * dt);
        L.h = HOV + L.r * Math.tan(glide);
        if (L.tF === null && L.r < 0.45 * r0) L.tF = t;
        L.pitch = lerp(appPitch, flare, L.tF === null ? 0 : smooth(L.tF, L.tF + 3, t));
        if (L.r === 0) { L.tH = t; L.v = 0; L.pitchH = L.pitch; }
      } else if (L.tD === null) {
        const a = t - L.tH;
        L.pitch = lerp(L.pitchH, hoverPitch, smooth(0, 2, a));
        L.h = HOV * (1 - smooth(3, 6.5, a));
        if (a >= 6.5) { L.tD = L.tN = t; L.h = 0; }
      } else {
        L.pitch = lerp(hoverPitch, 0, smooth(L.tD, L.tD + 1.5, t));
        if (t - L.tD > 16) L.done = true;
      }
      L.sink = (h0 - L.h) / dt;
      L.x = -L.r;
      // Down and settled, the engines are brought back and the rotor coasts to a stop.
      L.rotor = L.tD === null ? 1 : 1 - smooth(L.tD + 3, L.tD + 15, t);
      rotors?.turn(dt, L.rotor);
      const wk = windAt(wind, t), wv = wk * KT, air = smooth(8, 20, L.v), clear = L.tD === null ? Math.min(1, L.h / 2) : 0;
      if (wind) {
        L.yaw = -Math.atan2(wv, Math.max(L.v, 1)) * R2D * air;
        L.roll = (-Math.min(5, wk / 4) * (1 - air) + gusty * 2.5 * noise(t * 0.8, 2)) * clear;
        L.bump = gusty * 0.3 * noise(t * 0.6, 3) * clear;
      }
      const power = L.tD === null ? (L.tH === null ? lerp(0.45, 0.7, smooth(0.5 * r0, 0, L.r)) : 0.65) : 0.3;
      L.power = power;
      L.prop += 5400 * L.rotor * dt;
      blur.set(0);
      if (anim) {
        for (const p of rpmProps) anim.spin[p] = L.prop;
        for (const p of gearProps) anim.values[p] = 1;
        cockpit({
          kt: (L.v / KT) * iasK, ft: L.h * FT, fpm: -L.sink * FT * 60, pitch: L.pitch, roll: L.roll, power, rpm: lerp(0, cfg.rpm ?? 100, L.rotor),
          ele: THREE.MathUtils.clamp((L.pitch - appPitch) / 20, -0.5, 0.5), ail: 0.05 * Math.sin(t * 0.9) * (L.tD === null ? 1 : 0.2) + (L.roll ? -L.roll / 25 : 0),
          rud: 0.05 * Math.sin(t * 0.6 + 1) * (L.tD === null ? 1 : 0.2), throttle: L.tD === null ? power : 0.25,
          reverse: 0, brake: 0, speedbrake: 0, gearLever: 1, flapLever: 0,
        });
        anim.apply();
      }
    };
    const placeL = () => pose(-L.x, -lowestMain() + L.h + L.bump, L.pitch, L.yaw, L.roll);
    s = new Proxy({}, { get: (_, k) => L[k] });
    return {
      anim, cfg, water, heli, rotors, landing: lc, pivot, lowestMain, tailClear, place: placeL, step: stepL, vapp, gearProps, tail, readout, iasK,
      get s() { return L; }, get crew() { return crew; },
      reset: () => { resetL(); }, begin: from => resetL(from),
      start: { x: -r0, h: H0, pitch: appPitch, glide, flaps: 0 },
    };
  }

  /**
   * A circuit: the takeoff, a climb to 500 ft, a left turn onto a downwind leg beside the runway with
   * the gear and landing flaps going down, a descending turn onto final, and the landing, flown from where
   * the landing's approach starts. Turns are flown at 25 degrees of bank at the circuit speed (1.25 times the
   * approach speed), so the circuit is as wide as the airplane is fast.
   */
  function circuit() {
    const land = landing(), landState = s;
    reset();
    const g = 9.81, BANK = THREE.MathUtils.degToRad(25), HC = 500 / FT, vapp = land.vapp, st = land.start;
    let part = 'takeoff', T = s, P = null, plan = null;
    // The plan from where the takeoff hands over: straight and level legs and two half circles, in metres
    // along the ground track (d), with the height and speed wanted at each point.
    const makePlan = () => {
      const v1 = T.v, X1 = -T.x, h1 = T.h, g1 = Math.max(T.gamma, 0.01), XL = -st.x;
      const vt = 1.25 * vapp, R = (vt * vt) / (g * Math.tan(BANK));
      const Hp = Math.max(HC, h1 + 30);
      const Lfin = 5 * vapp, XB = XL + Lfin, H0 = st.h, gl = st.glide;
      const Ld = (Hp - H0) / Math.tan(THREE.MathUtils.degToRad(4.5)); // the descent, onto the approach's own glide
      // The climb comes within 5% of circuit height before the descent starts: the upwind leg is stretched
      // for a slow climber.
      const Dc = (3 * (Hp - h1)) / Math.tan(g1);
      const Lup = Math.max(6 * v1, (Dc - (2 * Math.PI * R + XB - X1 + Lfin - Ld)) / 2);
      const XA = X1 - Lup, Ldown = XB - XA;
      const ends = [Lup, Math.PI * R, Ldown, Math.PI * R, Lfin].reduce((a, l) => [...a, a[a.length - 1] + l], [0]);
      const D = ends[5];
      const climbH = d => Hp - (Hp - h1) * Math.exp((-d * Math.tan(g1)) / (Hp - h1));
      const descH = d => {
        const u = (d - (D - Ld)) / Ld;
        if (u <= 0) return Hp;
        return (2 * u ** 3 - 3 * u * u + 1) * Hp + (3 * u * u - 2 * u ** 3) * H0 - (u ** 3 - u * u) * Math.tan(gl) * Ld;
      };
      // Gear down halfway along the downwind leg (early enough to be down and locked on final), landing flaps
      // from there to halfway round the last turn.
      const dG = Math.min(ends[2] + 0.4 * Ldown, D - (gearTime + 8) * vt);
      const dF = Math.max(dG + 1, Math.min(ends[3] + 0.5 * Math.PI * R, D - 3 * vapp));
      return { v1, vt, X1, XA, XB, R, Hp, H0, D, ends, Ld, dG, dF, h: d => Math.min(climbH(d), descH(Math.min(d, D))),
        a1: T.pitch - g1 * R2D, aL: st.pitch + gl * R2D, p1: T.pitch, pL: st.pitch, yLift: T.yLift, tL: T.tL, flaps: st.flaps };
    };
    // Where the plan puts the airplane d metres along: X along the runway, Z to the left of it, and the track
    // (radians to the left of the runway heading).
    const at = d => {
      const { X1, XA, XB, R, ends } = plan;
      if (d < ends[1]) return { X: X1 - d, Z: 0, track: 0 };
      if (d < ends[2]) { const th = (d - ends[1]) / R; return { X: XA - R * Math.sin(th), Z: R * (1 - Math.cos(th)), track: th }; }
      if (d < ends[3]) return { X: XA + (d - ends[2]), Z: 2 * R, track: Math.PI };
      if (d < ends[4]) { const th = (d - ends[3]) / R; return { X: XB + R * Math.sin(th), Z: R + R * Math.cos(th), track: Math.PI + th }; }
      return { X: XB - (d - ends[4]), Z: 0, track: 2 * Math.PI };
    };
    // Bank: rolled in over a few seconds either side of each turn's start and end.
    const turning = (d, v) => {
      const { ends, R } = plan, w = 2.5 * v;
      const k = smooth(ends[1] - w, ends[1] + w, d) - smooth(ends[2] - w, ends[2] + w, d) + smooth(ends[3] - w, ends[3] + w, d) - smooth(ends[4] - w, ends[4] + w, d);
      return Math.atan((v * v * k) / (g * R)) * R2D;
    };
    const beginPattern = () => {
      plan = makePlan();
      P = { t: T.t, d: 0, x: T.x, X: -T.x, Z: 0, track: 0, v: T.v, h: T.h, gamma: T.gamma, pitch: T.pitch, yaw: T.yaw, roll: T.roll, bump: T.bump,
        wheel: T.wheel, prop: T.prop, power: 1, reheat: 0, tG: null, done: false, leg: 'Upwind' };
      part = 'pattern'; s = P;
    };
    const stepP = dt => {
      P.t += dt;
      const t = P.t, { ends, D, vt, v1, dG, dF } = plan;
      const v = P.d < ends[2] ? lerp(v1, vt, smooth(0, ends[2], P.d)) : lerp(vt, vapp, smooth(ends[3], ends[4], P.d));
      P.v = v;
      P.d = Math.min(D, P.d + v * Math.cos(P.gamma) * dt);
      const d = P.d, here = at(d), h = plan.h(d), dh = (plan.h(d + 1) - plan.h(d - 1)) / 2;
      P.X = here.X; P.Z = here.Z; P.track = here.track; P.x = -here.X; P.h = h;
      P.gamma = Math.atan(dh);
      // A helicopter's attitude does not follow its flight path: it holds its cruise attitude round the circuit.
      P.pitch = heli ? lerp(plan.p1, plan.pL, smooth(ends[3], D, d)) : P.gamma * R2D + lerp(plan.a1, plan.aL, smooth(ends[3], D, d));
      const bank = turning(d, v), rate = (bank - (P.bank ?? bank)) / dt;
      P.bank = bank;
      const wk = windAt(wind, t), wv = wk * KT;
      P.yaw = wind ? -Math.atan2(wv * Math.cos(here.track), v) * R2D : 0;
      P.roll = bank + gusty * 3.5 * noise(t * 0.8, 2);
      P.bump = gusty * 0.6 * noise(t * 0.6, 3);
      P.leg = d < ends[1] ? 'Upwind' : d < (ends[1] + ends[2]) / 2 ? 'Crosswind' : d < ends[3] ? 'Downwind' : d < (ends[3] + ends[4]) / 2 ? 'Base' : 'Final';
      if (P.tG === null && d >= dG) P.tG = t;
      // Climb power, then circuit power on the downwind leg, and back to approach power on final.
      const power = d < ends[2] ? lerp(1, 0.55, smooth(0, ends[2], d)) : lerp(0.55, 0.35, smooth(dG, D, d));
      P.power = power;
      P.prop += 5400 * dt;
      blur.set(1);
      if (anim) {
        const after = t - plan.tL, tG = P.tG ?? Infinity;
        const down = smooth(tG, tG + gearTime, t), flap = plan.flaps * smooth(dG, dF, d);
        for (const p of gearProps) anim.values[p] = Math.max(after < 3 ? 1 : 1 - smooth(3, 3 + gearTime, after), down);
        for (const p of [...mainComp, ...noseComp]) anim.values[p] = 0;
        const ele = lerp(-0.12, -0.1, smooth(ends[3], D, d)) - 0.1 * Math.abs(bank) / 25;
        const ail = THREE.MathUtils.clamp(rate / 25, -0.5, 0.5) + 0.04 * Math.sin(t * 0.9);
        for (const p of anim.props) {
          if (/elevator-pos-norm$/.test(p)) anim.values[p] = rest[p] + ele;
          else if (/(flap|slat)(-inner|-outer)?-pos-norm$/.test(p)) anim.values[p] = rest[p] + flap;
          else if (p === nose?.prop) anim.values[p] = nose.value * Math.max(after < 20 ? 1 : 1 - smooth(20, 30, after), down);
          else if (/velocities\/uBody-fps$/.test(p)) anim.spin[p] = P.wheel;
        }
        for (const p of rpmProps) anim.spin[p] = P.prop;
        cockpit({
          kt: (v / KT) * iasK, ft: h * FT, fpm: v * Math.sin(P.gamma) * FT * 60, pitch: P.pitch, roll: P.roll, track: P.track, power,
          rpm: lerp(700, cfg.rpm ?? 2800, power), ele, ail, rud: 0.03 * Math.sin(t * 0.7) + ail * 0.15,
          throttle: Math.min(power, 0.9), reverse: 0, brake: 0, speedbrake: 0,
          gearLever: P.tG === null ? 0 : 1, flapLever: plan.flaps * (d >= dG ? 1 : 0),
        });
        anim.apply();
      }
      if (d >= D) { land.begin({ t: P.t, prop: P.prop, wheel: P.wheel }); part = 'landing'; s = landState; }
    };
    const placeP = () => {
      // The height is carried from the liftoff reference to the landing's (the gear down, at the approach
      // attitude) over the last stretch of final, so the handover does not jump.
      const { D, yLift } = plan, f = smooth(D - 10 * vapp, D, P.d);
      const y = f > 0 ? lerp(yLift, -lowestMain(), f) : yLift;
      pose(P.X, y + P.h + P.bump, P.pitch, P.track * R2D + P.yaw, P.roll, P.Z);
    };
    return {
      anim, cfg, water, heli, rotors, pivot, lowestMain, tailClear, vr, RUNUP, gearTime, gearProps, tail, readout, iasK, vapp, landing: model.landing,
      get part() { return part; }, get plan() { return plan; },
      step: dt => {
        if (part === 'takeoff') { step(dt); if (heli ? s.tR !== null && s.t - s.tR >= 25 : s.tL !== null && s.t - s.tL >= 22) beginPattern(); }
        else if (part === 'pattern') { stepP(dt); rotors?.turn(dt, 1); }
        else land.step(dt);
      },
      place: () => (part === 'takeoff' ? place() : part === 'pattern' ? placeP() : land.place()),
      get s() { return part === 'landing' ? land.s : s; }, get crew() { return crew; },
      reset: () => { reset(); T = s; part = 'takeoff'; P = null; plan = null; },
    };
  }
}

const PILOT = /(^|\/)(pilots?|pilot-[a-z]|copilot|general_(co)?pilot|liner_pilot|pilotWWII|ww[12]_pilot(_old)?|fighter_default|[a-z]+-pilote(-et-co)?|[a-z0-9]+-crew)\.ac$/i;

/**
 * Where the captain looks from: the head of the left-hand pilot figure in the front row, in root space
 * (studio pose), and that figure's meshes, which the cockpit view hides so it does not look out through
 * its own head. Models with no pilot (the Wright Flyer) use cfg.eye, else a point at pilot height over the centre;
 * with figures aboard, cfg.eye picks the captain as the figure whose head is nearest it.
 * cfg (takeoff.cockpit): offset [x, y, z] metres added to the eye (x aft, y up), hide: mesh or file
 * names ("/regex/" allowed) that block the view and are hidden in it (a head-up display), oneSided: skins
 * drawn from outside only in the view (the Concorde's nose, whose windows are painted on).
 * @param {THREE.Object3D} root
 * @param {{ offset?: number[], eye?: number[], hide?: string[], oneSided?: string[] }} [cfg]
 * @returns {{ eye: THREE.Vector3, hide: THREE.Mesh[], oneSided: THREE.Mesh[] }}
 */
export function captainEye(root, cfg = {}) {
  const re = s => (s.startsWith('/') ? new RegExp(s.slice(1, s.lastIndexOf('/')), s.slice(s.lastIndexOf('/') + 1)) : new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
  const pick = list => { const res = (list ?? []).map(re), out = []; if (res.length) root.traverse(o => { if (o.isMesh && res.some(r => r.test(o.userData.source ?? o.name) || r.test(o.userData.file ?? ''))) out.push(o); }); return out; };
  const extra = pick(cfg.hide), oneSided = pick(cfg.oneSided), shift = new THREE.Vector3(...(cfg.offset ?? [0, 0, 0]));
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), figures = new Map(), v = new THREE.Vector3();
  root.traverse(o => { if (o.isMesh && PILOT.test(o.userData.file ?? '')) { const k = o.userData.entry; if (!figures.has(k)) figures.set(k, []); figures.get(k).push(o); } });
  const list = [...figures.values()].map(meshes => {
    const pts = [];
    for (const o of meshes) { const a = o.geometry.attributes.position, M = inv.clone().multiply(o.matrixWorld); for (let i = 0; i < a.count; i += 2) pts.push(v.fromBufferAttribute(a, i).applyMatrix4(M).toArray()); }
    let top = -Infinity, minX = Infinity; for (const p of pts) { top = Math.max(top, p[1]); minX = Math.min(minX, p[0]); }
    // The head: everything within 25 cm of the top of the figure (one pilots.ac file can hold two
    // figures side by side, so the head is taken on the left half when it is wider than a person).
    let head = pts.filter(p => p[1] > top - 0.25);
    let zMin = Infinity, zMax = -Infinity; for (const p of head) { zMin = Math.min(zMin, p[2]); zMax = Math.max(zMax, p[2]); }
    if (zMax - zMin > 0.6) head = head.filter(p => p[2] > (zMin + zMax) / 2);
    const c = head.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map(x => x / head.length);
    return { meshes, minX, eye: new THREE.Vector3(c[0] - 0.06, top - 0.12, c[2]) };
  });
  if (!list.length) {
    // No figure aboard (the Wright Flyer, flown prone): cockpit.eye gives the pilot's eye point in model axes.
    if (cfg.eye) return { eye: new THREE.Vector3(...cfg.eye).add(shift), hide: extra, oneSided };
    const b = new THREE.Box3().setFromObject(root), c = b.getCenter(new THREE.Vector3());
    return { eye: new THREE.Vector3(c.x, b.min.y + 1.0, 0).add(shift), hide: extra, oneSided };
  }
  // A bomber's front row is the bombardier in the glazed nose: cockpit.eye then names the captain's seat,
  // and the figure whose head is nearest it is the captain.
  const want = cfg.eye && new THREE.Vector3(...cfg.eye);
  const front = Math.min(...list.map(f => f.minX));
  const row = list.filter(f => f.minX < front + 1.2);
  const captain = want ? list.reduce((a, f) => (f.eye.distanceTo(want) < a.eye.distanceTo(want) ? f : a)) : row.reduce((a, f) => (f.eye.z > a.eye.z ? f : a));
  return { eye: captain.eye.clone().add(shift), hide: [...captain.meshes, ...extra], oneSided };
}
