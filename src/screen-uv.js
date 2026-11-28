// Texture coordinates that show a picture upright on a cockpit screen, from the screen's own geometry: the
// screen's face is found from its triangles, "up" is the model's up (or forward, for a screen lying on the
// pedestal), and the picture fills the screen's rectangle. A mesh holding several separate screens (the
// 747's two primary flight displays in one object) gets the whole picture on each. Model space: x aft,
// y up, z left.
import * as THREE from 'three';

// Triangles grouped into pieces that share corners.
function pieces(geo) {
  const pos = geo.attributes.position, idx = geo.index;
  const tri = idx ? idx.count / 3 : pos.count / 3;
  const corner = (t, k) => (idx ? idx.getX(3 * t + k) : 3 * t + k);
  const key = i => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const parent = Array.from({ length: tri }, (_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const owner = new Map();
  for (let t = 0; t < tri; t++) for (let k = 0; k < 3; k++) {
    const kk = key(corner(t, k));
    if (owner.has(kk)) parent[find(t)] = find(owner.get(kk)); else owner.set(kk, t);
  }
  const groups = new Map();
  for (let t = 0; t < tri; t++) { const r = find(t); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); }
  return { groups: [...groups.values()], corner };
}

/**
 * @param {THREE.BufferGeometry} geo the screen mesh's geometry in model space
 * @param {boolean} [flipZ] the model is mirrored (asset.flipZ)
 * @returns {{ uv: Float32Array, aspect: number }} aspect: width over height of the (first) screen
 */
export function screenUV(geo, flipZ = false) {
  const pos = geo.attributes.position;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  const { groups, corner } = pieces(geo);
  for (let i = 0; i < (geo.index ? geo.index.count : pos.count) / 3; i++) {
    a.fromBufferAttribute(pos, corner(i, 0)); b.fromBufferAttribute(pos, corner(i, 1)); c.fromBufferAttribute(pos, corner(i, 2));
    t.subVectors(b, a).cross(c.sub(a));
    // Faces on either side of a thin screen count the same way.
    if (n.lengthSq() && t.dot(n) < 0) t.negate();
    n.add(t);
  }
  n.normalize();
  // Toward the crew: aft and up.
  if (n.x + n.y < 0) n.negate();
  const up0 = Math.abs(n.y) < 0.8 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(-1, 0, 0);
  const right = new THREE.Vector3().crossVectors(up0, n).normalize();
  if (flipZ) right.negate();
  const up = new THREE.Vector3().crossVectors(n, right).normalize();
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  let aspect = 1;
  groups.forEach((tris, g) => {
    const verts = new Set(tris.flatMap(tt => [corner(tt, 0), corner(tt, 1), corner(tt, 2)]));
    let r0 = Infinity, r1 = -Infinity, u0 = Infinity, u1 = -Infinity;
    for (const i of verts) { p.fromBufferAttribute(pos, i); const r = p.dot(right), u = p.dot(up); r0 = Math.min(r0, r); r1 = Math.max(r1, r); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
    for (const i of verts) { p.fromBufferAttribute(pos, i); uv[2 * i] = (p.dot(right) - r0) / (r1 - r0 || 1); uv[2 * i + 1] = (p.dot(up) - u0) / (u1 - u0 || 1); }
    if (g === 0) aspect = (r1 - r0) / (u1 - u0 || 1);
  });
  return { uv, aspect };
}

/** The meshes a display entry names: by object name, within one file when it gives one. */
export function displayMeshes(root, d, name = d.mesh) {
  const out = [];
  root.traverse(o => { if (o.isMesh && (o.userData.source ?? o.name) === name && (!d.file || o.userData.file === d.file)) out.push(o); });
  return out;
}
