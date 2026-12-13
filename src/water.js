// The water scene for flying boats (takeoff.water): a harbour with a sea lane marked by buoys, shores with
// trees on either side, and the spray and wake the hull throws up as it runs. The takeoff and landing are the
// same simulation as on a runway (src/takeoff-sim.js), with the hull floating at its draft.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';

const KT = 0.514444;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/**
 * A tileable ripple normal map: sums of waves that repeat over the tile, so the surface has no seams.
 * @returns {THREE.CanvasTexture}
 */
function rippleNormals(size = 512) {
  seed = 3;
  // Long swells and short chop: the shorter a wave, the lower it is, as on open water.
  const waves = Array.from({ length: 40 }, (_, i) => { const f = 1 + Math.floor(rnd() * (i < 10 ? 4 : i < 25 ? 12 : 30)), th = rnd() * Math.PI * 2; return { fx: Math.round(f * Math.cos(th)), fy: Math.round(f * Math.sin(th)) || 1, a: (0.5 + rnd()) / Math.sqrt(f), p: rnd() * 6.28 }; });
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const w of waves) v += (w.a / Math.hypot(w.fx, w.fy)) * Math.sin(((w.fx * x + w.fy * y) / size) * Math.PI * 2 + w.p);
    h[y * size + x] = v;
  }
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d'), img = ctx.createImageData(size, size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 4, dy = (at(x, y + 1) - at(x, y - 1)) * 4;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize(), i = (y * size + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Soft round dot for spray particles and buoy lights. */
function dot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = r; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * The hull of a loaded model in root space: its beam, the step (sim.pivot), the bow and the wingtip floats.
 * @param {THREE.Object3D} root
 */
export function hullOf(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), box = new THREE.Box3(), floats = new THREE.Box3(), v = new THREE.Vector3(), low = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    let p = o; while (p && !p.userData.part) p = p.parent;
    if (p?.userData.system !== 'hull') return;
    const M = inv.clone().multiply(o.matrixWorld), a = o.geometry.attributes.position;
    const isFloat = /float/.test(p.userData.id);
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(M);
      (isFloat ? floats : box).expandByPoint(v);
      if (!isFloat) low.push(v.y, v.z);
    }
  });
  // The beam is taken where the hull meets the water: a package may draw the wing in the same mesh (the Albatross).
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < low.length; i += 2) if (low[i] < box.min.y + 1.2) { zMin = Math.min(zMin, low[i + 1]); zMax = Math.max(zMax, low[i + 1]); }
  return { box, floats: floats.isEmpty() ? null : floats, beam: box.isEmpty() ? 3 : zMax - zMin };
}

/**
 * Spray and wake: spray thrown out sideways and up from where the hull meets the water, more of it the
 * faster the hull runs while it is still in the water; a foam trail from the step that widens and fades,
 * and the two arms of the bow wave spreading behind at the 19.5 degrees every boat's wake keeps.
 */
// shade: how much light falls on the spray and foam (they are drawn unlit): 1 by day, less at dusk and night.
function createWake(root, hull, pivot, L, shade = 1) {
  const g = new THREE.Group();
  g.name = 'wake';
  // Spray: particles in world space, so they hang where they were thrown as the boat runs on.
  // Most of it droplets, thrown in sheets off the chines and falling back; a little mist that hangs and spreads.
  const N = 4000, pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), age = new Float32Array(N).fill(99), life = new Float32Array(N), size = new Float32Array(N), alpha = new Float32Array(N), base = new Float32Array(N), grow = new Float32Array(N);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
  const map = dot();
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, scale: { value: 600 }, tint: { value: new THREE.Color('#eef4f7').multiplyScalar(shade) } },
    vertexShader: `attribute float size; attribute float alpha; varying float vA; uniform float scale;
      void main() { vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying float vA;
      void main() { float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(tint, a); }`,
    transparent: true, depthWrite: false,
  });
  const spray = new THREE.Points(geo, mat);
  spray.frustumCulled = false;
  g.add(spray);
  let next = 0;

  // Wake ribbons: a strip of samples (world x, z, time, speed) laid down as the hull moves, drawn as quads.
  const MAXS = 260;
  const samples = [];
  const ribbon = (opacity, color) => {
    const n = MAXS * 2, rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    rg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    rg.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    const idx = [];
    for (let i = 0; i < MAXS - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    rg.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(color).multiplyScalar(shade) }, k: { value: opacity } },
      vertexShader: `attribute float alpha; varying float vA; varying vec2 vUv; void main() { vA = alpha; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 tint; uniform float k; varying float vA; varying vec2 vUv;
        float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() { float edge = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
          float foam = 0.65 + 0.35 * h(floor(vec2(vUv.x * 0.6, vUv.y * 6.0)));
          float a = vA * edge * foam * k; if (a < 0.01) discard; gl_FragColor = vec4(tint, a); }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(rg, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    g.add(mesh);
    return mesh;
  };
  const trail = ribbon(0.85, '#eef4f6'), armL = ribbon(0.55, '#e4eef2'), armR = ribbon(0.55, '#e4eef2');
  const SPREAD = Math.tan(THREE.MathUtils.degToRad(19.5));
  const fill = (mesh, now, offset, width) => {
    const p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv, al = mesh.geometry.attributes.alpha;
    let along = 0;
    for (let i = 0; i < MAXS; i++) {
      const s = samples[Math.max(0, samples.length - 1 - i)], q = samples[Math.max(0, samples.length - 2 - i)] ?? s;
      if (!s) { al.setX(i * 2, 0); al.setX(i * 2 + 1, 0); continue; }
      const a = now - s.t, dx = s.x - q.x, dz = s.z - q.z, len = Math.hypot(dx, dz) || 1, nx = -dz / len, nz = dx / len;
      along += len;
      const [o0, o1] = offset(s, a), w = width(s, a);
      p.setXYZ(i * 2, s.x + nx * (o0 - w), 0.05, s.z + nz * (o0 - w));
      p.setXYZ(i * 2 + 1, s.x + nx * (o1 + w), 0.05, s.z + nz * (o1 + w));
      uv.setXY(i * 2, along, 0); uv.setXY(i * 2 + 1, along, 1);
      const fade = s.k * Math.max(0, 1 - a / 40) * (i < 2 ? 0 : 1);
      al.setX(i * 2, fade); al.setX(i * 2 + 1, fade);
    }
    p.needsUpdate = uv.needsUpdate = al.needsUpdate = true;
  };

  const W = new THREE.Vector3(), V = new THREE.Vector3(), last = new THREE.Vector3(Infinity, 0, 0);
  const beam = hull.beam;
  let prevX = null;
  return {
    group: g,
    reset() { samples.length = 0; age.fill(99); last.set(Infinity, 0, 0); prevX = null; },
    /**
     * @param {number} t scene time (s)
     * @param {number} dt step (s)
     * @param {any} s the simulation state
     * @param {number} vr rotation speed (m/s), for how hard the hull is working
     */
    update(t, dt, s, vr) {
      const onWater = s.wet && (s.tL === null || s.tL === undefined) && (s.tD === undefined || s.tD !== null) && (s.h ?? 0) < 0.3;
      const v = s.v ?? 0;
      // Where the step meets the water, in the world.
      W.set(pivot.x, pivot.y + (s.dip ?? 0), 0).applyMatrix4(root.matrix);
      W.y = 0;
      const vx = prevX === null || dt <= 0 ? -v : (W.x - prevX) / dt;
      prevX = W.x;
      // Spray: heaviest over the hump and early on the step, thinning as the hull lifts out.
      const k = onWater ? Math.min(1, v / (0.3 * vr)) * (1 - 0.6 * Math.min(1, Math.max(0, (v - 0.5 * vr) / (0.5 * vr)))) * (1 - Math.min(1, (s.h ?? 0) / 0.3)) : 0;
      const rate = k * 2600;
      next += rate * dt;
      let j = 0;
      while (next >= 1) {
        next -= 1;
        for (let n = 0; n < N; n++) { j = (j + 37) % N; if (age[j] > life[j]) break; }
        const side = rnd() < 0.5 ? 1 : -1, fwd = (rnd() - 0.2) * 0.35 * L;
        V.set(pivot.x - fwd, pivot.y + (s.dip ?? 0) * 0.6, side * beam * 0.5).applyMatrix4(root.matrix);
        pos[j * 3] = V.x; pos[j * 3 + 1] = Math.max(0.2, V.y * 0.2); pos[j * 3 + 2] = V.z;
        const mist = rnd() < 0.12;
        const out = (3 + rnd() * 7) * (0.4 + k), up = (1.5 + rnd() * 6) * (0.3 + k);
        vel[j * 3] = vx * (0.3 + 0.4 * rnd()); vel[j * 3 + 1] = mist ? up * 0.4 : up; vel[j * 3 + 2] = side * out * (mist ? 0.5 : 1);
        age[j] = 0;
        if (mist) { life[j] = 1.5 + rnd() * 1.5; size[j] = beam * (0.3 + rnd() * 0.35); base[j] = 0.22; grow[j] = 1.2; }
        else { life[j] = 0.5 + rnd() * 0.9; size[j] = beam * (0.04 + rnd() * 0.09); base[j] = 0.9; grow[j] = 0.15; }
      }
      for (let i = 0; i < N; i++) {
        if (age[i] > life[i]) { alpha[i] = 0; continue; }
        age[i] += dt;
        vel[i * 3 + 1] -= 9.81 * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        // A droplet that falls back into the sea is gone; mist settles and thins.
        if (pos[i * 3 + 1] < 0) { if (grow[i] < 1) { age[i] = life[i] + 1; alpha[i] = 0; continue; } pos[i * 3 + 1] = 0; vel[i * 3 + 1] = 0; }
        vel[i * 3] *= 1 - 0.6 * dt; vel[i * 3 + 2] *= 1 - 0.6 * dt; // air drag
        const f = age[i] / life[i];
        alpha[i] = base[i] * (1 - f) * Math.min(1, f * 10);
        size[i] *= 1 + dt * grow[i];
      }
      geo.attributes.position.needsUpdate = geo.attributes.alpha.needsUpdate = geo.attributes.size.needsUpdate = true;
      // Wake: a sample every few metres while the hull is in the water (and a still one while it floats).
      if (onWater && (Math.hypot(W.x - last.x, W.z - last.z) > Math.max(2, beam * 0.6) || samples.length === 0)) {
        samples.push({ x: W.x, z: W.z, t, v, k: Math.min(1, 0.15 + v / (0.4 * vr)) });
        last.copy(W);
        if (samples.length > MAXS) samples.shift();
      } else if (!onWater && samples.length && samples[samples.length - 1].k > 0) samples.push({ ...samples[samples.length - 1], t, k: 0 });
      if (samples.length > MAXS) samples.shift();
      fill(trail, t, () => [-beam * 0.4, beam * 0.4], (q, a) => a * 0.35);
      fill(armL, t, (q, a) => { const d = beam * 0.5 + a * q.v * SPREAD * 0.5; return [d, d]; }, (q, a) => 1 + a * 0.12);
      fill(armR, t, (q, a) => { const d = -(beam * 0.5 + a * q.v * SPREAD * 0.5); return [d, d]; }, (q, a) => 1 + a * 0.12);
    },
    dispose() { map.dispose(); },
  };
}

/**
 * Harbour, sea lane and wake for a flying boat.
 * @param {THREE.Object3D} root the model
 * @param {THREE.Vector3} pivot the step, in root space (sim.pivot)
 * @param {{ width: number, length: number, start: number, time?: string, wind?: any, L: number }} o
 * @returns {{ group: THREE.Group, update: (t: number, ctx?: { dt: number, s: any, vr: number }) => void, reset: () => void, dispose: () => void }}
 */
export function buildWaterScenery(root, pivot, { width, length, start, time = 'day', L }) {
  const g = new THREE.Group();
  g.name = 'water-scenery';
  seed = 7;
  const night = time === 'night', dusk = time === 'dusk';
  // The surface: a mirror of the sky, the shores and the airplane itself, broken up by ripples sampled at
  // several scales and drifting different ways (so no tile repeats), deep blue-green looking down into it and
  // bright toward the horizon, with the sun's glitter on it.
  const normals = rippleNormals();
  const sea = new Water(new THREE.PlaneGeometry(18000, 18000), {
    textureWidth: 1024, textureHeight: 1024, waterNormals: normals, fog: true, alpha: 1,
    sunDirection: new THREE.Vector3(-0.45, night ? 0.2 : dusk ? 0.25 : 0.75, 0.5).normalize(),
    sunColor: night ? 0x1c2433 : dusk ? 0xffb27a : 0xfff4e0,
    waterColor: night ? 0x03121a : dusk ? 0x0e2c38 : 0x0f3d4c,
    distortionScale: 3.5,
  });
  // Ripples a few metres long, the size an airplane's wake and the chop of a sheltered harbour share.
  sea.material.uniforms.size.value = 2.5;
  // Water reflects 2% of the light straight down and nearly all of it at a grazing angle (the module's 30% made
  // it milky, a mirror of the pale sky even underfoot): deep water below, the sky toward the horizon.
  sea.material.fragmentShader = sea.material.fragmentShader
    .replace('float rf0 = 0.3;', 'float rf0 = 0.02;')
    .replace('vec3( 0.1 ) + reflectionSample * 0.9', 'waterColor * 0.4 + reflectionSample * 0.85');
  sea.material.needsUpdate = true;
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(start - length / 2, 0, 0);
  sea.receiveShadow = true;
  g.add(sea);
  // Shores well clear of the wings on either side, with a beach and woods: the sense of speed the trees give
  // beside a runway.
  const hw = width / 2, shore = Math.max(500, hw + 380);
  const landMat = new THREE.MeshStandardMaterial({ color: '#76885a', roughness: 1 }), sandMat = new THREE.MeshStandardMaterial({ color: '#cdbf98', roughness: 1 });
  for (const side of [1, -1]) {
    const land = new THREE.Mesh(new THREE.PlaneGeometry(18000, 6000), landMat);
    land.rotation.x = -Math.PI / 2;
    land.position.set(start - length / 2, 0.6, side * (shore + 40 + 3000));
    land.receiveShadow = true;
    g.add(land);
    const beach = new THREE.Mesh(new THREE.PlaneGeometry(18000, 40), sandMat);
    beach.rotation.x = -Math.PI / 2;
    beach.position.set(start - length / 2, 0.35, side * (shore + 20));
    g.add(beach);
  }
  const crown = new THREE.ConeGeometry(1, 1, 7);
  crown.translate(0, 0.5, 0);
  const trees = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: '#3f5a33', roughness: 1, flatShading: true }), 1100);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < trees.count; i++) {
    const side = rnd() < 0.5 ? -1 : 1, h = 7 + rnd() * 10;
    p.set(start + 600 - rnd() * (length + 3000), 0.6, side * (shore + 60 + rnd() ** 1.5 * 1500));
    sc.set(h * 0.32, h, h * 0.32);
    trees.setMatrixAt(i, m.compose(p, q, sc));
  }
  g.add(trees);
  // The sea lane: red buoys to the left, green to the right, every 150 m, lit after dark.
  const buoyGeo = new THREE.CylinderGeometry(0.5, 0.7, 1.6, 12);
  buoyGeo.translate(0, 0.5, 0);
  const lit = { red: [], green: [] };
  for (const [side, color] of [[1, '#c8352a'], [-1, '#2f8a4a']]) {
    const buoys = new THREE.InstancedMesh(buoyGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.6 }), Math.ceil(length / 150) + 1);
    for (let i = 0; i < buoys.count; i++) {
      const x = start - i * 150, z = side * (hw + 25);
      buoys.setMatrixAt(i, m.compose(p.set(x, 0, z), q, sc.set(1, 1, 1)));
      (side > 0 ? lit.red : lit.green).push(new THREE.Vector3(x, 1.6, z));
    }
    buoys.castShadow = true;
    g.add(buoys);
  }
  const map = dot();
  if (time !== 'day') {
    const k = night ? 1 : 0.7;
    for (const [pts, c] of [[lit.red, '#ff3b2a'], [lit.green, '#38ff6a']]) {
      const pg = new THREE.BufferGeometry().setFromPoints(pts);
      const pt = new THREE.Points(pg, new THREE.PointsMaterial({ color: c, size: 7 * k, map, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      pt.frustumCulled = false;
      g.add(pt);
    }
  }
  if (night) {
    seed = 11;
    const pts = [];
    for (let i = 0; i < 1600; i++) { const az = rnd() * Math.PI * 2, el = Math.asin(0.05 + 0.95 * rnd()), r = 8500; pts.push(new THREE.Vector3(Math.cos(az) * Math.cos(el) * r - 1500, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r)); }
    const st = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), new THREE.PointsMaterial({ color: '#c8d2e6', size: 2, map, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    st.frustumCulled = false;
    g.add(st);
  }
  const wake = createWake(root, hullOf(root), pivot, L, night ? 0.22 : dusk ? 0.6 : 1);
  g.add(wake.group);
  let prevT = null;
  return {
    group: g,
    update(t, ctx) {
      // Ripples drift with the breeze.
      sea.material.uniforms.time.value = t * 0.35;
      if (ctx?.s) {
        const dt = prevT === null || t < prevT ? 0 : t - prevT;
        if (prevT !== null && t < prevT) wake.reset();
        prevT = t;
        wake.update(t, dt, ctx.s, ctx.vr);
      }
    },
    reset() { wake.reset(); prevT = null; },
    dispose() { normals.dispose(); map.dispose(); wake.dispose(); sea.material.uniforms.mirrorSampler.value?.dispose?.(); },
  };
}

export { KT };
