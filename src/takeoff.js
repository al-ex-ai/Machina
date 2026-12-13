// Takeoff scene: the model on a runway, run up, rolled, rotated and flown off, with its gear, oleos,
// flaps, elevator, propellers and wheels moved by its own FlightGear animations (src/fg-anim.js).
// A scripted profile from the model's published takeoff figures, not a flight model.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTakeoffSim, captainEye, smooth } from './takeoff-sim.js';
import { CONDITIONS, DEFAULT_CONDITIONS, applyConditions, isDefault, windAt } from './conditions.js';
import { createAircraftLights } from './aircraft-lights.js';
import { createEngineGlow } from './engine-glow.js';
import { buildWaterScenery } from './water.js';

const KT = 0.514444, FT = 3.28084, UP = new THREE.Vector3(0, 1, 0);
const RUNWAY = { length: 3000, width: 45, start: 100 }; // the model starts 100 m past the threshold, facing -x
const RUNWAY0 = RUNWAY;
// The conditions last chosen, kept for the next takeoff in this visit.
let chosen = { ...DEFAULT_CONDITIONS };

/**
 * Runway, grass and a scatter of trees for a sense of speed. width: meters, wide enough for the wings;
 * length: meters (long airports for heavy, hot and high takeoffs); time: runway, approach and edge lights
 * and stars after dark; wet: a darker, glossier surface. Returns the group and update(t, windKt) for the
 * windsocks.
 */
function buildScenery(width, length = RUNWAY0.length, { time = 'day', wet = false, wind = null } = {}) {
  const RUNWAY = { ...RUNWAY0, length };
  const RW = { ...RUNWAY, width };
  const g = new THREE.Group();
  g.name = 'takeoff-scenery';
  // The grass has a hole where the runway is: two surfaces stacked a little apart fight for depth (and
  // flicker) once the camera is a few hundred meters away.
  const field = new THREE.Shape().moveTo(-8000 - RUNWAY.length / 2, -8000).lineTo(8000 - RUNWAY.length / 2, -8000).lineTo(8000 - RUNWAY.length / 2, 8000).lineTo(-8000 - RUNWAY.length / 2, 8000).closePath();
  const hw0 = RW.width / 2, s0 = RUNWAY.start, e0 = RUNWAY.start - RUNWAY.length;
  field.holes.push(new THREE.Path().moveTo(e0, -hw0).lineTo(e0, hw0).lineTo(s0, hw0).lineTo(s0, -hw0).closePath());
  const grass = new THREE.Mesh(new THREE.ShapeGeometry(field), new THREE.MeshStandardMaterial({ color: '#7d8f5c', roughness: 1 }));
  grass.rotation.x = -Math.PI / 2;
  grass.receiveShadow = true;
  g.add(grass);
  // Asphalt with a little grain, so speed reads even where there are no markings.
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = wet ? '#3a3e42' : '#55595d';
  ctx.fillRect(0, 0, 256, 256);
  // Soft patches a few pixels across, not single-pixel grain: fine grain sparkles as the runway slides past.
  for (let i = 0; i < 1400; i++) { const l = (wet ? 54 : 78) + Math.random() * 24; ctx.fillStyle = `rgba(${l},${l + 2},${l + 4},0.35)`; ctx.beginPath(); ctx.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 6, 0, 7); ctx.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(RUNWAY.length / 12, RW.width / 12);
  tex.anisotropy = 8;
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.length, RW.width), new THREE.MeshStandardMaterial({ map: tex, roughness: wet ? 0.28 : 0.92, metalness: wet ? 0.15 : 0 }));
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.set(RUNWAY.start - RUNWAY.length / 2, 0, 0);
  asphalt.receiveShadow = true;
  g.add(asphalt);
  // Markings, all in one mesh: threshold bars, centerline, aiming points, touchdown zones, edge lines.
  const strips = [];
  const strip = (x0, x1, z, w) => {
    const p = new THREE.PlaneGeometry(Math.abs(x1 - x0), w);
    p.rotateX(-Math.PI / 2);
    p.translate((x0 + x1) / 2, 0.04, z);
    strips.push(p);
  };
  const s = RUNWAY.start, e = RUNWAY.start - RUNWAY.length, hw = RW.width / 2;
  for (const end of [s, e]) {
    const dir = end === s ? -1 : 1;
    for (let k = 0; k < Math.max(6, Math.floor((hw - 4) / 3.2)); k++) for (const side of [1, -1]) strip(end + dir * 6, end + dir * 36, side * (3 + k * 3.2), 1.8);
    for (const side of [1, -1]) strip(end + dir * 400, end + dir * 445, side * 9, 6);
    for (const d of [150, 300, 600, 750, 900]) for (const side of [1, -1]) for (let b = 0; b < (d < 400 ? 3 : d < 700 ? 2 : 1); b++) strip(end + dir * d, end + dir * (d + 22.5), side * (6 + b * 1.6), 1);
  }
  for (let x = s - 50; x > e + 50; x -= 50) strip(x, x - 30, 0, 0.9);
  for (const side of [1, -1]) strip(s, e, side * (hw - 0.6), 0.9);
  const marks = new THREE.Mesh(mergeGeometries(strips), new THREE.MeshStandardMaterial({ color: wet ? '#c9ccc7' : '#e9ebe6', roughness: wet ? 0.35 : 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 }));
  marks.receiveShadow = true;
  g.add(marks);
  const m = new THREE.Matrix4();
  // Trees, seeded so the scene is the same every time.
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const crown = new THREE.ConeGeometry(1, 1, 7);
  crown.translate(0, 0.5, 0);
  const trees = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: '#3f5a33', roughness: 1, flatShading: true }), 900);
  const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < trees.count; i++) {
    const side = rnd() < 0.5 ? -1 : 1, h = 7 + rnd() * 9;
    p.set(s + 400 - rnd() * (RUNWAY.length + 2400), 0, side * (hw + 120 + rnd() ** 1.6 * 1600)); // clear of the runway spotter at hw + 110
    sc.set(h * 0.32, h, h * 0.32);
    trees.setMatrixAt(i, m.compose(p, q, sc));
  }
  trees.castShadow = false;
  g.add(trees);
  if (time !== 'day') g.add(runwayLights(s, e, hw, time));
  if (time === 'night') g.add(stars());
  // Windsocks: one by the threshold, one across from the runway spotter. They hang limp in calm air and
  // stand out downwind (to the left of the runway heading, the wind blowing from the right) as it picks up.
  const socks = [[s - 320, -(hw + 45)], [-(length * 0.3), hw + 70]].map(([x, z]) => { const w = windsock(); w.position.set(x, 0, z); g.add(w); return w; });
  return {
    group: g,
    update(t) {
      const kt = windAt(wind, t), ext = Math.min(1, kt / 15);
      for (const w of socks) {
        const sock = w.userData.sock;
        sock.rotation.x = -(1 - ext) * 1.35 - 0.05 + 0.05 * Math.sin(t * 7 + w.position.x);
        sock.rotation.y = 0.06 * Math.sin(t * 1.7 + w.position.z) * (wind?.gust ? 2 : 1);
      }
    },
  };
}

/** A windsock on a pole: orange and white bands, hinged at the top and pointing along +z when the wind fills it. */
function windsock() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6, 8), new THREE.MeshStandardMaterial({ color: '#d9dcdf', roughness: 0.6 }));
  pole.position.y = 3;
  g.add(pole);
  const sock = new THREE.Group();
  sock.position.y = 6;
  for (let i = 0; i < 5; i++) {
    const r0 = 0.45 - i * 0.06, r1 = r0 - 0.06;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 0.7, 14, 1, true), new THREE.MeshStandardMaterial({ color: i % 2 ? '#f4f4f0' : '#ff6a1a', roughness: 0.9, side: THREE.DoubleSide }));
    band.rotation.x = Math.PI / 2;
    band.position.z = 0.35 + i * 0.7;
    sock.add(band);
  }
  g.add(sock);
  g.userData.sock = sock;
  return g;
}

/** Dots of light a fixed size on screen (runway and approach lights read as points at any distance). */
function lightDots(points, color, size) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d'), r = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.7)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = r; x.fillRect(0, 0, 32, 32);
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const p = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, map: new THREE.CanvasTexture(c), sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  p.frustumCulled = false;
  return p;
}

/**
 * Runway lighting: white edge lights every 60 m (amber over the last 600 m), centreline lights every 30 m
 * (red over the last 300 m), a green threshold bar, red lights across the far end, and a line of approach
 * lights with a crossbar 300 m out, leading in to the threshold.
 */
function runwayLights(s, e, hw, time) {
  const g = new THREE.Group();
  const k = time === 'night' ? 1 : 0.7, V = (x, z) => new THREE.Vector3(x, 0.3, z);
  const edge = [], amber = [], centre = [], red = [], green = [], end = [], approach = [];
  for (let x = s; x >= e; x -= 60) for (const z of [hw + 1, -hw - 1]) (x - e < 600 ? amber : edge).push(V(x, z));
  for (let x = s - 15; x > e; x -= 30) (x - e < 300 ? red : centre).push(V(x, 0));
  for (let z = -hw - 4; z <= hw + 4; z += 3) { green.push(V(s + 1, z)); end.push(V(e - 1, z)); }
  for (let d = 60; d <= 900; d += 30) for (const z of [-1.5, 0, 1.5]) approach.push(V(s + d, z));
  for (let z = -15; z <= 15; z += 1.5) approach.push(V(s + 300, z));
  g.add(lightDots(edge, '#fff3dd', 6 * k), lightDots(amber, '#ffc048', 6 * k), lightDots(centre, '#ffffff', 4 * k), lightDots(red, '#ff3020', 4 * k),
    lightDots(green, '#3dff7a', 7 * k), lightDots(end, '#ff2a1a', 7 * k), lightDots(approach, '#fff6e6', 7 * k));
  return g;
}

/** A sky of stars for the night scene. */
function stars() {
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pts = [], dim = [];
  for (let i = 0; i < 1600; i++) {
    const az = rnd() * Math.PI * 2, el = Math.asin(0.05 + 0.95 * rnd()), r = 8500;
    (rnd() < 0.85 ? dim : pts).push(new THREE.Vector3(Math.cos(az) * Math.cos(el) * r - 1500, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r));
  }
  const g = new THREE.Group();
  g.add(lightDots(dim, '#9fb0cc', 2), lightDots(pts, '#ffffff', 3));
  return g;
}

/**
 * Rotor blur: a turning rotor is seen as a soft disc with the blades faint in it, as in a film of one; drawn
 * blade by blade at a screen's frame rate it would seem to judder. One disc per rotor (sim.rotors.discs), on
 * its shaft; set(k) fades the blades and brings the disc in as the rotor comes up to speed (0..1).
 */
function rotorBlur(root, rotors) {
  const discs = [], saved = new Map(), shadow = new Map(), blades = (rotors?.discs ?? []).flatMap(d => d.blades);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.15, 'rgba(255,255,255,0.3)');
  r.addColorStop(0.9, 'rgba(255,255,255,0.65)'); r.addColorStop(0.98, 'rgba(255,255,255,0.2)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const ring = new THREE.CanvasTexture(c);
  for (const d of rotors?.discs ?? []) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(d.R, 64), new THREE.MeshBasicMaterial({ color: '#6d747c', alphaMap: ring, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.axis);
    disc.position.copy(d.c);
    disc.visible = false;
    disc.name = 'rotor-blur';
    root.add(disc);
    discs.push(disc);
  }
  return {
    set(k) {
      for (const o of blades) {
        if (!saved.has(o)) { saved.set(o, o.material); o.material = [o.material].flat().map(m => m.clone()); if (!Array.isArray(saved.get(o))) o.material = o.material[0]; }
        for (const m of [o.material].flat()) { m.transparent = k > 0; m.opacity = 1 - 0.92 * k; m.depthWrite = k < 0.5; }
        // A blurred rotor casts no blade shadows, only the faint shade of its disc (none here).
        if (!shadow.has(o)) shadow.set(o, o.castShadow);
        o.castShadow = shadow.get(o) && k < 0.3;
      }
      for (const disc of discs) { disc.visible = k > 0.02; disc.material.opacity = 0.3 * k; }
    },
    dispose() {
      for (const [o, m] of saved) { [o.material].flat().forEach(x => x.dispose()); o.material = m; }
      for (const [o, c] of shadow) o.castShadow = c;
      saved.clear(); shadow.clear();
      for (const disc of discs) { root.remove(disc); disc.geometry.dispose(); disc.material.dispose(); }
      ring.dispose();
    },
  };
}

/**
 * Propeller blur. Each propeller (meshes spun by an engine's rpm, grouped by their spin axis) gets a faint
 * disc the size of its blades; set(k) fades the blades out and the disc in (0 standing, 1 at power).
 * Hubs and spinners, close to the axis, stay solid.
 */
function propellerBlur(root, anim) {
  const groups = new Map();
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  for (const o of anim?.meshes ?? []) {
    // Piston propellers turn with rpm, turboprops (the Twin Otter) with n2; jet fans (n1) stay as they are.
    const fa = o.userData.fgAnim, t = fa.chain.find(t => t.type === 'spin' && /engines\/engine\[\d+\]\/(rpm|n2)$/.test(t.prop));
    if (!t) continue;
    // Some models spin their wheels on a spare engine's rpm (the Tu-144D): those are not propellers.
    let part = o; while (part && !part.userData.part) part = part.parent;
    if (part?.userData.system === 'gear') continue;
    // F maps the file's space into the mesh's parent; the disc hangs off the root.
    const P = toRoot.clone().multiply(o.parent.matrixWorld).multiply(fa.F);
    const center = new THREE.Vector3(...t.origin).applyMatrix4(P), axis = new THREE.Vector3(...t.axis).transformDirection(P);
    const key = center.toArray().map(c => c.toFixed(2)).join(',');
    if (!groups.has(key)) groups.set(key, { center, axis, meshes: [] });
    groups.get(key).meshes.push(o);
  }
  const v = new THREE.Vector3(), d = new THREE.Vector3();
  const blades = [], discs = [], saved = new Map();
  const ring = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 6, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.2, 'rgba(255,255,255,0.35)');
    r.addColorStop(0.85, 'rgba(255,255,255,0.7)'); r.addColorStop(0.97, 'rgba(255,255,255,0.25)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  for (const { center, axis, meshes } of groups.values()) {
    // Distance from the spin axis of every vertex: the propeller's radius, and which meshes are blades.
    let R = 0, along = 0, n = 0;
    const reach = new Map();
    for (const o of meshes) {
      const a = o.geometry.attributes.position, M = toRoot.clone().multiply(o.matrixWorld);
      let r = 0;
      for (let i = 0; i < a.count; i++) {
        d.copy(v.fromBufferAttribute(a, i).applyMatrix4(M)).sub(center);
        const x = d.dot(axis);
        r = Math.max(r, d.addScaledVector(axis, -x).length());
        along += x; n++;
      }
      reach.set(o, r);
      R = Math.max(R, r);
    }
    if (R < 0.3) continue;
    for (const o of meshes) if (reach.get(o) > 0.45 * R) blades.push(o);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 48), new THREE.MeshBasicMaterial({ color: '#9aa1a8', alphaMap: ring, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
    disc.position.copy(center).addScaledVector(axis, n ? along / n : 0);
    disc.visible = false;
    disc.name = 'propeller-blur';
    root.add(disc);
    discs.push(disc);
  }
  return {
    set(k) {
      for (const o of blades) {
        if (!saved.has(o)) { saved.set(o, o.material); o.material = [o.material].flat().map(m => m.clone()); if (!Array.isArray(saved.get(o))) o.material = o.material[0]; }
        for (const m of [o.material].flat()) { m.transparent = k > 0; m.opacity = 1 - 0.94 * k; m.depthWrite = k < 0.5; }
      }
      for (const disc of discs) { disc.visible = k > 0.02; disc.material.opacity = 0.24 * k; }
    },
    dispose() {
      for (const [o, m] of saved) { [o.material].flat().forEach(x => x.dispose()); o.material = m; }
      saved.clear();
      for (const disc of discs) { root.remove(disc); disc.geometry.dispose(); disc.material.dispose(); }
      ring.dispose();
    },
  };
}


/**
 * @param {ReturnType<import('./scene.js').createViewer>} viewer the model page's viewer, with the model on stage
 * @param {any} model catalog entry with a takeoff block
 * @param {HTMLElement} hud element to draw the readout and controls into
 * @param {() => void} onExit called when the user leaves the scene
 * @param {'takeoff' | 'landing' | 'circuit'} [start] which scene to open on (landing and circuit only where the model has landing figures)
 * @returns {() => void} stops the scene and puts the studio back
 */
export function startTakeoff(viewer, model, hud, onExit, start = 'takeoff') {
  const root = viewer.getModel();
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  // Real runways are 45 to 60 m wide and the biggest wings overhang them; here the wingtips stay over the asphalt.
  const width = Math.max(RUNWAY.width, Math.ceil((size.z + 16) / 5) * 5);
  const L = Math.max(size.x, size.z);
  const cam = viewer.camera, controls = viewer.controls;
  const pilot = captainEye(root, model.takeoff.cockpit);
  const water = Boolean(model.takeoff.water);

  // Everything the conditions change is built by build() and taken down by teardown(): the scenery (runway
  // length, lights, wet surface), the simulations (figures, wind), the airplane's lights and the sky.
  let cond = { ...chosen }, cx, scenery, sims, sim, blur = null, rotorFade = null, lights, exhaust, flood = null, screens = null, cfg;
  // The circuit flies the takeoff, a 500 ft circuit and the landing in one go; not for the 1903 Flyer, which
  // only flew straight.
  const circuitOk = Boolean(model.landing) && model.landing.circuit !== false;
  const kinds = ['takeoff', ...(model.landing ? ['landing'] : []), ...(circuitOk ? ['circuit'] : [])];
  let kind = kinds.includes(start) ? start : 'takeoff';
  const build = () => {
    cx = applyConditions(model, cond);
    cfg = cx.takeoff;
    const m = { ...model, takeoff: cx.takeoff, landing: cx.landing };
    // Takeoff, and landing where the model has landing figures: one simulation each, on the same model; only
    // the one shown moves it (switching resets the other's animations first).
    const opts = { blur: a => blur?.set(a), wind: cx.wind, iasK: cx.iasK };
    sims = { takeoff: createTakeoffSim(root, m, opts) };
    // A flying boat runs on a sea lane in a harbour instead of a runway.
    scenery = water
      ? buildWaterScenery(root, sims.takeoff.pivot, { width, length: cx.runway_m, start: RUNWAY.start, time: cond.time, L })
      : buildScenery(width, cx.runway_m, { time: cond.time, wet: cx.wet, wind: cx.wind });
    viewer.scene.add(scenery.group);
    viewer.setOutdoor(true, cond.time);
    if (model.landing) sims.landing = createTakeoffSim(root, m, { ...opts, kind: 'landing' });
    if (circuitOk) sims.circuit = createTakeoffSim(root, m, { ...opts, kind: 'circuit' });
    if (!sims[kind]) kind = 'takeoff';
    sim = sims[kind];
    blur = propellerBlur(root, sims.takeoff.anim);
    rotorFade = rotorBlur(root, sims.takeoff.rotors);
    lights = createAircraftLights(root, model, cond.time);
    exhaust = createEngineGlow(root, model, cond.time);
    // After dark a dim flood light over the instrument panel, as crews fly with at night.
    if (cond.time !== 'day') {
      flood = new THREE.PointLight('#ffd7a3', cond.time === 'night' ? 0.18 : 0.08, 1.8, 2);
      flood.position.copy(pilot.eye).add(new THREE.Vector3(-0.5, -0.15, 0));
      root.add(flood);
    }
    // Cockpit screens (FlightGear 2D panels) drawn from the simulation while it runs.
    screens = null;
    root.traverse(o => { if (o.userData.screens) screens = o.userData.screens; });
  };
  const teardown = () => {
    sim.anim?.reset();
    sim.rotors?.rest();
    viewer.scene.remove(scenery.group);
    scenery.dispose?.();
    scenery.group.traverse(o => { if (o.isMesh || o.isPoints) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
    blur.dispose();
    rotorFade.dispose();
    lights.dispose();
    exhaust.dispose();
    if (flood) { root.remove(flood); flood.dispose(); flood = null; }
  };
  build();
  const step = dt => sim.step(dt), place = () => sim.place();
  const reset = () => { sim.reset(); blur.set(0); rotorFade.set(0); scenery.reset?.(); };

  // Cameras: follow (orbit freely while it tracks the model), runway (a spectator beside the runway
  // near the liftoff point), chase (behind and above) and cockpit (from the captain's eyes, the captain
  // figure hidden, with a near plane close enough for the panel).
  const focus = new THREE.Vector3(), last = new THREE.Vector3(), tmp = new THREE.Vector3();
  const near0 = cam.near;
  // From inside, glass is mostly clear (sim liveries and tints are made to be seen from outside).
  const glass = [], skins = new Map();
  root.traverse(o => { if (!o.isMesh) return; let p = o; while (p && !p.userData.part) p = p.parent; if (p?.userData.system === 'glazing') for (const m of [o.material].flat()) glass.push([m, m.transparent, m.opacity]); });
  for (const o of pilot.oneSided) for (const m of [o.material].flat()) skins.set(m, m.side);
  const inside = on => {
    for (const o of pilot.hide) o.visible = !on;
    for (const [m, t, op] of glass) { m.transparent = on || t; m.opacity = on ? Math.min(op, 0.18) : op; m.needsUpdate = true; }
    for (const [m, side] of skins) { m.side = on ? THREE.FrontSide : side; m.needsUpdate = true; }
  };
  let mode = 'follow';
  const setMode = m => {
    mode = m;
    controls.enabled = m === 'follow';
    inside(m === 'cockpit');
    const near = m === 'cockpit' ? 0.08 : near0;
    if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    if (m === 'follow') {
      focus.copy(center).applyMatrix4(root.matrix);
      cam.position.copy(focus).add(new THREE.Vector3(-1.25 * L, 0.2 * L, 0.95 * L));
      controls.target.copy(focus);
      last.copy(focus);
      controls.update();
    }
    hud.querySelectorAll('[data-cam]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cam === m)));
  };
  // A spotter beside the runway just short of the liftoff point, with a long lens that keeps the model
  // about a third of the frame wide however far away it is.
  // In the circuit the spotter watches the takeoff from there, then the rest from the tower by the touchdown
  // point: 30 m up, over the trees (16 m at most) that would hide the downwind leg from the ground.
  const spotAt = k => {
    const circling = k === 'circuit' && sim.part !== 'takeoff';
    return new THREE.Vector3(k === 'landing' || circling ? -((model.landing.touchdown_m ?? 400) - 100) : -(cfg.roll_m * 0.92), circling ? 30 : 1.7, width / 2 + 110);
  };
  let spot = spotAt(kind);
  const fov0 = cam.fov;
  const aim = () => {
    focus.copy(center).applyMatrix4(root.matrix);
    let fov = fov0;
    if (mode === 'follow') {
      cam.position.add(tmp.copy(focus).sub(last));
      last.copy(focus);
    } else if (mode === 'runway') {
      cam.position.copy(spot);
      fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan((L * 1.5) / (2 * spot.distanceTo(focus)))), 4, fov0);
    } else if (mode === 'cockpit') {
      // Eyes on the captain's seat, looking ahead and a little down over the nose, pitching with the model.
      cam.position.copy(pilot.eye).applyMatrix4(root.matrix);
      focus.copy(pilot.eye).add(tmp.set(-20, -2.4, 0)).applyMatrix4(root.matrix);
      fov = 70;
    } else {
      // Behind and above, turning with the track round the circuit.
      cam.position.copy(focus).add(tmp.set(1.6 * L, 0.32 * L, 0.45 * L).applyAxisAngle(UP, sim.s.track ?? 0));
    }
    // The orbit controls re-aim the camera at their target every frame, even while disabled, before this
    // runs: aim now as well, or the view lags the model by a frame.
    controls.target.copy(focus);
    cam.lookAt(focus);
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // Depth precision follows the subject: from a camera kilometres away (the runway spotter's long lens) a
    // near plane a metre out leaves the depth buffer half a metre coarse there, and close surfaces (a
    // radome's inner shell under its skin) flicker through. Outside, the near plane is 1% of the distance.
    if (mode !== 'cockpit') {
      const near = THREE.MathUtils.clamp(cam.position.distanceTo(focus) * 0.01, near0, 100);
      if (Math.abs(cam.near - near) > near * 0.05) { cam.near = near; cam.updateProjectionMatrix(); }
    }
    viewer.sunAround(tmp.copy(center).applyMatrix4(root.matrix), L * 0.9);
  };

  let speed = 2;
  const heli = model.category === 'helicopters';
  const runupLabel = heli ? 'Rotor run-up' : model.takeoff.jet ? 'Spool up' : 'Engine run-up';
  const label = s => (water && s === 'runway' ? 'Boat' : s[0].toUpperCase() + s.slice(1));
  hud.hidden = false;
  hud.classList.remove('cond-open');
  hud.innerHTML = `
    <div class="to-read">
      <span class="to-phase" id="to-phase">${runupLabel}</span>
      <span><b id="to-kt">0</b> kt</span><span><b id="to-ft">0</b> ft</span><span><b id="to-m">0</b> m</span>
    </div>
    <div class="to-bar" role="toolbar" aria-label="Takeoff controls">
      ${kinds.length > 1 ? `<span class="to-group" aria-label="Scene">${kinds.map(k => `<button type="button" class="tool" data-kind="${k}" aria-pressed="${k === kind}">${label(k)}</button>`).join('')}</span>` : ''}
      <span class="to-group" aria-label="Camera">${['follow', 'cockpit', 'runway', 'chase'].map(c => `<button type="button" class="tool" data-cam="${c}" aria-pressed="false">${label(c)}</button>`).join('')}</span>
      <span class="to-group" aria-label="Speed">${[1, 2, 4].map(k => `<button type="button" class="tool" data-speed="${k}" aria-pressed="${k === speed}">${k}×</button>`).join('')}</span>
      <button type="button" class="tool" data-to="conditions" aria-expanded="false" aria-controls="to-cond">Conditions</button>
      <button type="button" class="tool" data-to="replay">Replay</button>
      <button type="button" class="tool" data-to="exit">Exit</button>
    </div>
    <div class="to-bar to-cond" id="to-cond" role="group" aria-label="Conditions" hidden>
      ${Object.entries(CONDITIONS).filter(([k]) => !(water && k === 'runway')).map(([k, opts]) => `<span class="to-group" aria-label="${label(k)}"><span class="to-k">${label(k)}</span>${Object.entries(opts).map(([v, name]) => `<button type="button" class="tool" data-cond="${k}" data-v="${v}" aria-pressed="${cond[k] === v}">${name}</button>`).join('')}</span>`).join('')}
    </div>
    <p class="to-note" id="to-note"></p>`;
  const $ = sel => hud.querySelector(sel);
  const fmt = n => Math.round(n).toLocaleString('en');
  const note = () => {
    const anim = sims.takeoff.anim, gear = sims.takeoff.gearProps.length;
    const moved = !anim ? '' : `${water ? 'Rudder' : gear ? 'Gear, flaps' : 'Flaps'} and elevator move by the model's own animations.`;
    const ias = kt => fmt(kt * cx.iasK);
    const plain = isDefault(cond);
    const what = plain ? 'Scripted from published' : `Published figures scaled to ${cx.airportNote}, ${CONDITIONS.load[cond.load].toLowerCase()} load${cx.wet ? ', wet runway' : ''}${cx.wind.kt ? `, ${cx.wind.kt} kt crosswind${cx.wind.gust ? ` gusting ${cx.wind.kt + cx.wind.gust}` : ''}` : ''}`;
    if (heli) {
      const turning = 'The rotors are drawn blurred as they turn, as a camera sees them.';
      $('#to-note').innerHTML = kind === 'circuit'
        ? `${what}${plain ? ' figures' : ''} (climb speed ${ias(cfg.vr_kt)} kt, approach ${ias(cx.landing.vapp_kt)} kt), round a left-hand circuit at 500 ft. ${turning}`
        : kind === 'landing'
        ? `${what}${plain ? ' figures' : ''}: an approach at ${ias(cx.landing.vapp_kt)} kt down a slope of ${cx.landing.glide_deg ?? 8} degrees, slowing to a hover over the spot, then set down. ${turning}`
        : `${what}${plain ? ' figures' : ''}: a ${cfg.hover_ft ?? 5} ft hover, then away at a climb speed of ${ias(cfg.vr_kt)} kt and ${fmt(cfg.climb_fpm ?? 1000)} ft a minute. ${turning}`;
      return;
    }
    $('#to-note').innerHTML = kind === 'circuit'
      ? `${what}${plain ? ' takeoff and landing figures' : ''} (V<sub>R</sub> ${ias(cfg.vr_kt)} kt, V<sub>APP</sub> ${ias(cx.landing.vapp_kt)} kt), round a left-hand circuit at 500 ft (higher for an airplane that has climbed past it before turning), with turns at 25 degrees of bank. ${moved}`
      : kind === 'landing'
      ? `${what}${plain ? ' landing figures' : ''} (V<sub>APP</sub> ${ias(cx.landing.vapp_kt)} kt, ${fmt(cx.landing.roll_m)} m ${water ? 'run on the water' : 'roll'}). ${moved}`
      : `${what}${plain ? ' takeoff figures' : ''} (V<sub>R</sub> ${ias(cfg.vr_kt)} kt, ${fmt(cfg.roll_m)} m ${water ? 'run on the water' : 'roll'}${!water && cx.runway_m > RUNWAY.length ? ` on a ${fmt(cx.runway_m)} m runway` : ''}). ${moved}`;
  };
  hud.querySelectorAll('[data-cam]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.cam)));
  hud.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => {
    speed = Number(b.dataset.speed);
    hud.querySelectorAll('[data-speed]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  }));
  $('[data-to="replay"]').addEventListener('click', () => { reset(); spot = spotAt(kind); place(); setMode(mode); });
  hud.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.kind === kind) return;
    sim.anim?.reset();
    sim.rotors?.rest();
    kind = b.dataset.kind; sim = sims[kind]; spot = spotAt(kind);
    hud.querySelectorAll('[data-kind]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    note(); reset(); place(); setMode(mode);
  }));
  $('[data-to="conditions"]').addEventListener('click', e => {
    const open = $('#to-cond').hidden;
    $('#to-cond').hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', String(open));
    // On a phone the panel takes the place of the other controls while it is open (style.css .cond-open).
    hud.classList.toggle('cond-open', open);
    e.currentTarget.textContent = open ? 'Done' : 'Conditions';
  });
  // On a phone each group shows only its current choice (style.css); tapping it opens a picker wheel with
  // every choice of that group, to swipe through or tap, instead of stepping through them one by one.
  const compact = matchMedia('(max-width: 760px), (max-height: 500px) and (orientation: landscape)');
  let picker = null, picking = false;
  const off = new AbortController(); // the hud outlives the scene, so its listeners go with it
  const closePicker = () => { picker?.remove(); picker = null; };
  const openPicker = group => {
    const opts = [...group.querySelectorAll('.tool')];
    const cur = opts.findIndex(o => o.getAttribute('aria-pressed') === 'true');
    picker = document.createElement('div');
    picker.className = 'to-pick';
    picker.innerHTML = `<span class="to-pick-k">${group.getAttribute('aria-label')}</span>
      <div class="to-wheel" role="listbox" aria-label="${group.getAttribute('aria-label')}">${opts.map((o, i) =>
        `<button type="button" role="option" data-i="${i}" aria-selected="${i === cur}">${o.textContent}</button>`).join('')}</div>`;
    hud.append(picker);
    const bar = group.closest('.to-bar'), hb = hud.getBoundingClientRect();
    picker.style.bottom = `${hb.bottom - bar.getBoundingClientRect().top + 6}px`;
    const wheel = picker.querySelector('.to-wheel'), items = [...wheel.children], row = items[0].offsetHeight;
    wheel.scrollTop = cur * row;
    let chosen = cur, timer = 0;
    const choose = i => {
      if (i === chosen) return;
      chosen = i;
      items.forEach((x, k) => x.setAttribute('aria-selected', String(k === i)));
      picking = true; opts[i].click(); picking = false;
    };
    // The row that settles in the middle band is the choice, as on a time picker.
    wheel.addEventListener('scroll', () => {
      const i = Math.max(0, Math.min(items.length - 1, Math.round(wheel.scrollTop / row)));
      items.forEach((x, k) => x.classList.toggle('mid', k === i));
      clearTimeout(timer);
      timer = setTimeout(() => choose(i), 160);
    });
    items.forEach((x, i) => x.addEventListener('click', () => {
      if (Math.round(wheel.scrollTop / row) === i) { choose(i); closePicker(); }
      else wheel.scrollTo({ top: i * row, behavior: 'smooth' });
    }));
    items[cur].classList.add('mid');
  };
  hud.addEventListener('click', e => {
    if (picking) return;
    if (picker && !picker.contains(e.target)) { const same = e.target.closest('.to-group'); closePicker(); if (same) { e.stopPropagation(); return; } }
    const b = e.target.closest('.to-group .tool[aria-pressed="true"]');
    if (!b || !compact.matches) return;
    e.stopPropagation();
    openPicker(b.parentElement);
  }, { capture: true, signal: off.signal });
  // Tapping the stage outside the controls closes the picker.
  document.addEventListener('pointerdown', e => { if (picker && !hud.contains(e.target)) closePicker(); }, { capture: true, signal: off.signal });
  // A new condition starts the scene again under it, keeping the camera and the takeoff or landing.
  hud.querySelectorAll('[data-cond]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.cond, all = [...hud.querySelectorAll(`[data-cond="${k}"]`)];
    const pick = b;
    if (cond[k] === b.dataset.v) return;
    cond = { ...cond, [k]: pick.dataset.v };
    chosen = cond;
    all.forEach(x => x.setAttribute('aria-pressed', String(x === pick)));
    teardown();
    build();
    spot = spotAt(kind);
    note(); reset(); place(); setMode(mode);
  }));
  note();
  $('[data-to="exit"]').addEventListener('click', () => onExit());

  place();
  setMode('follow');
  let prev = performance.now();
  const phase = () => {
    if (kind === 'circuit' && sim.part === 'pattern') return sim.s.leg;
    if (kind === 'landing' || (kind === 'circuit' && sim.part === 'landing')) {
      const l = sim.s;
      if (heli) return l.tD !== null ? (l.t - l.tD < 2 ? 'Touchdown' : l.t - l.tD < 3 ? 'Landed' : l.rotor > 0.01 ? 'Rotor run-down' : 'Stopped') : l.tH !== null ? (l.t - l.tH < 3 ? 'Hover' : 'Set down') : l.tF !== null ? 'Slowing to the hover' : kind === 'circuit' ? 'Final' : 'Approach';
      if (water && l.tD !== null) return l.tN === null ? 'On the step' : l.v > 0 ? 'Off the step' : 'Afloat';
      return l.tD === null ? (l.tF === null ? (kind === 'circuit' ? 'Final' : 'Approach') : 'Flare') : l.tN === null ? 'Touchdown' : l.v > 0 ? 'Rollout' : 'Stopped';
    }
    const { vr, RUNUP, gearTime, gearProps, tail } = sims.takeoff;
    if (sim.s.t < RUNUP) return runupLabel;
    if (heli) return sim.s.tL === null ? runupLabel : sim.s.tR === null ? (sim.s.t - sim.s.tL < 3 ? 'Lift to hover' : 'Hover check') : sim.s.v < 0.8 * vr ? 'Transition' : sim.s.done ? 'Climb out' : 'Climb';
    if (water && sim.s.tR === null) return sim.s.v < 0.2 * vr ? 'Displacement' : sim.s.v < 0.45 * vr ? 'Over the hump' : 'On the step';
    if (sim.s.tR === null) return tail && sim.s.v > 0.5 * vr ? 'Tail up' : 'Takeoff roll';
    if (sim.s.tL === null) return 'Rotate';
    const a = sim.s.t - sim.s.tL;
    return a < 3 ? 'Liftoff' : gearProps.length && a < 3 + gearTime ? 'Gear up' : sim.s.done ? 'Climb out' : 'Climb';
  };
  const stopLoop = viewer.animate(now => {
    const dt = Math.min(0.05, (now - prev) / 1000) * speed;
    prev = now;
    if (!sim.s.done) {
      const was = sim.part;
      for (let k = 0, n = Math.ceil(dt / 0.01); k < n; k++) step(dt / n);
      if (sim.part !== was) spot = spotAt(kind);
      place();
    }
    aim();
    scenery.update(sim.s.t, { s: sim.s, vr: sims.takeoff.vr });
    lights.update(now / 1000, { done: sim.s.done });
    exhaust.update(now / 1000, sim.s);
    // The rotors blur as they come up to speed (the circuit's pattern leg has them at full rpm).
    if (sims.takeoff.heli) rotorFade.set(smooth(0.3, 0.9, sim.s.rotor ?? 1));
    if (mode === 'cockpit') screens?.update(sim);
    $('#to-phase').textContent = phase();
    $('#to-kt').textContent = Math.round((sim.s.v / KT) * cx.iasK);
    $('#to-ft').textContent = Math.round(sim.s.h * FT);
    $('#to-m').textContent = Math.round(sim.s.x).toLocaleString('en');
    return true;
  });

  return function stop() {
    stopLoop();
    teardown();
    screens?.update(null, true);
    root.matrix.identity();
    root.matrixAutoUpdate = true;
    root.matrixWorldNeedsUpdate = true;
    controls.enabled = true;
    inside(false);
    cam.near = near0;
    cam.fov = fov0;
    cam.updateProjectionMatrix();
    off.abort();
    hud.hidden = true;
    hud.innerHTML = '';
    viewer.setOutdoor(false);
  };
}
