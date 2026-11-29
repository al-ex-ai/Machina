// An airplane's exterior lights for the takeoff and landing scenes: red and green navigation lights on the
// wingtips and a white one on the tail (steady), a red anti-collision beacon on top and under the belly
// (flashing about once a second), white strobes on the wingtips and tail (one flash or two), and landing
// lights in the wing roots that light the runway ahead. Positions come from the model's shape, so every
// airplane gets them without a list per model; which ones it carries comes from its era (lightSet).
import * as THREE from 'three';
import { lightSet } from './conditions.js';

/**
 * Where the lights sit, in root space (studio pose): x aft, y up, z to the left.
 * @param {THREE.Object3D} root
 * @returns {{ left: THREE.Vector3, right: THREE.Vector3, tail: THREE.Vector3, top: THREE.Vector3, belly: THREE.Vector3, landing: THREE.Vector3[] } | null}
 */
export function lightPoints(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), v = new THREE.Vector3();
  const pts = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    for (let q = o; q; q = q.parent) if (!q.visible) return;
    let part = o; while (part && !part.userData.part) part = part.parent;
    const sys = part?.userData.system;
    if (!part || sys === 'interior' || sys === 'gear' || sys === 'glazing' || /prop|rotor|blade|spinner/.test(part.userData.id)) return;
    const a = o.geometry.attributes.position, M = inv.clone().multiply(o.matrixWorld), step = Math.max(1, Math.floor(a.count / 20000));
    for (let i = 0; i < a.count; i += step) pts.push(v.fromBufferAttribute(a, i).applyMatrix4(M).clone());
  });
  if (pts.length < 10) return null;
  let zMax = -Infinity, zMin = Infinity, xMax = -Infinity;
  for (const p of pts) { zMax = Math.max(zMax, p.z); zMin = Math.min(zMin, p.z); }
  const mean = list => list.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(list.length || 1);
  // Wingtips: the outermost few centimetres, a little outboard so the glow is not inside the skin.
  const left = mean(pts.filter(p => p.z > zMax - 0.12)).add(new THREE.Vector3(0, 0, 0.12));
  const right = mean(pts.filter(p => p.z < zMin + 0.12)).add(new THREE.Vector3(0, 0, -0.12));
  const half = (zMax - zMin) / 2, mid = (zMax + zMin) / 2;
  // Tail: the rearmost point on the centreline (the tail cone, or the rudder's trailing edge).
  const centre = pts.filter(p => Math.abs(p.z - mid) < Math.max(0.5, half * 0.05));
  for (const p of centre) xMax = Math.max(xMax, p.x);
  const tail = mean(centre.filter(p => p.x > xMax - 0.1)).add(new THREE.Vector3(0.12, 0, 0));
  // Beacons: top and bottom of the fuselage over the wing.
  const wing = pts.filter(p => Math.abs(p.z - mid) > half * 0.5);
  const xc = wing.length ? mean(wing).x : mean(pts).x;
  // A window along the fuselage, widened until it holds a whole cross-section (one huge mesh, like the
  // A380's, is only sampled, so a narrow window may catch the belly alone).
  let yTop = -Infinity, yBot = Infinity;
  for (const w of [1.2, 2.5, 5, 10, Infinity]) {
    yTop = -Infinity; yBot = Infinity;
    for (const p of centre) if (Math.abs(p.x - xc) < w) { yTop = Math.max(yTop, p.y); yBot = Math.min(yBot, p.y); }
    if (yTop - yBot > Math.max(0.5, half * 0.04)) break;
  }
  const top = new THREE.Vector3(xc, yTop + 0.08, mid), belly = new THREE.Vector3(xc, yBot - 0.08, mid);
  // Landing lights: the leading edge of each wing a fifth of the way out.
  const landing = [1, -1].map(side => {
    const z0 = mid + side * half * 0.22;
    const band = pts.filter(p => Math.abs(p.z - z0) < Math.max(0.25, half * 0.03) && Math.abs(p.x - xc) < half * 0.6);
    if (!band.length) return new THREE.Vector3(xc - 1, (yTop + yBot) / 2, z0);
    const lead = band.reduce((a, p) => (p.x < a.x ? p : a));
    return new THREE.Vector3(lead.x - 0.1, lead.y, z0);
  });
  return { left, right, tail, top, belly, landing };
}

let glowTex = null;
function glow() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.25)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** A cluster of glowing dots, a fixed size on screen however far away (a light is a point at any distance). */
function dots(positions, color, size) {
  const geo = new THREE.BufferGeometry().setFromPoints(positions);
  const mat = new THREE.PointsMaterial({ color, size, map: glow(), sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const p = new THREE.Points(geo, mat);
  p.renderOrder = 2;
  p.frustumCulled = false;
  return p;
}

/**
 * Builds the lights onto the model and returns update(now, on) to blink them, and dispose().
 * @param {THREE.Object3D} root the model, which the lights ride on
 * @param {any} model catalog entry
 * @param {'day' | 'dusk' | 'night'} time how dark it is: lights read brighter, and light the runway only after dark
 */
export function createAircraftLights(root, model, time) {
  const set = lightSet(model), at = lightPoints(root);
  const group = new THREE.Group();
  group.name = 'aircraft-lights';
  if (!at || !(set.nav || set.landing || set.beacon || set.strobe)) return { update() {}, dispose() {} };
  root.add(group);
  const dark = time !== 'day', k = time === 'night' ? 1 : time === 'dusk' ? 0.8 : 0.45;
  const parts = [];
  const add = o => { group.add(o); parts.push(o); return o; };
  if (set.nav) {
    add(dots([at.left], '#ff2a1f', 12 * k));
    add(dots([at.right], '#22ff6a', 12 * k));
    add(dots([at.tail], '#ffffff', 10 * k));
  }
  // The flashing lights are only drawn at dusk and night: in daylight a flash this small does not show.
  const beacon = set.beacon && dark ? add(dots([at.top, at.belly], '#ff2416', 16)) : null;
  const strobe = set.strobe && dark ? add(dots([at.left.clone().add(new THREE.Vector3(0.3, 0, 0)), at.right.clone().add(new THREE.Vector3(0.3, 0, 0)), at.tail], '#ffffff', 30)) : null;
  const landingDots = set.landing ? add(dots(at.landing, '#fff4dc', 18 * k)) : null;
  // After dark the lights also light things: the landing lights the runway ahead, the beacon and strobes
  // flash on the skin around them. (Real lights, so only at dusk and night: they cost shading time.)
  const lamps = [];
  let beaconLamp = null, strobeLamps = [];
  if (dark) {
    if (set.landing) for (const p of at.landing) {
      const s = new THREE.SpotLight('#fff1d6', time === 'night' ? 2600 : 1600, 0, 0.17, 0.6, 2);
      s.position.copy(p);
      s.target.position.copy(p).add(new THREE.Vector3(-100, -4, 0)); // about 2.5 degrees down: the pool lands well ahead of the nose
      group.add(s, s.target);
      lamps.push(s);
    }
    if (set.beacon) { beaconLamp = new THREE.PointLight('#ff2a1a', 0, 9, 2); beaconLamp.position.copy(at.top); group.add(beaconLamp); }
    if (set.strobe) for (const p of [at.left, at.right]) { const l = new THREE.PointLight('#ffffff', 0, 14, 2); l.position.copy(p); group.add(l); strobeLamps.push(l); }
  }
  const pulse = (t, period, len, offset = 0) => ((t + offset) % period) < len;
  return {
    /** @param {number} now seconds; @param {{ landing?: boolean, done?: boolean }} [state] landing lights on or off, scene over */
    update(now, state = {}) {
      // Once the scene is over the airplane is frozen in place: the flashing lights stop with it.
      const live = !state.done;
      if (beacon) { const on = live && pulse(now, 1.0, 0.12); beacon.visible = on; if (beaconLamp) beaconLamp.intensity = on ? 40 : 0; }
      if (strobe) {
        // Boeing and most: one flash a second. Airbus: two quick flashes.
        const on = live && (pulse(now, 1.1, 0.05, 0.4) || (set.strobe === 2 && pulse(now, 1.1, 0.05, 0.25)));
        strobe.visible = on;
        for (const l of strobeLamps) l.intensity = on ? 160 : 0;
      }
      const ll = state.landing !== false;
      if (landingDots) landingDots.visible = ll;
      for (const s of lamps) s.visible = ll;
    },
    dispose() {
      root.remove(group);
      for (const o of parts) { o.geometry.dispose(); o.material.dispose(); }
      for (const s of lamps) s.dispose();
      beaconLamp?.dispose();
      for (const l of strobeLamps) l.dispose();
    },
  };
}
