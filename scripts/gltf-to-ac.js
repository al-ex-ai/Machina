// Convert a glTF file (as FlightGear's shared instruments now ship) to AC3D, so it goes
// through the same loader, x-ray, drawings and tests as every other file. One AC object
// per glTF mesh node, named after the node, with the node transforms baked in. glTF and
// AC3D are both Y-up, so coordinates carry over as they are, unless --zup.
// Usage: node scripts/gltf-to-ac.js <in.gltf> <out.ac> [--texture <file>] [--scale x,y,z] [--zup]
//   --texture  replaces the texture of every textured material (FlightGear sets it from the XML)
//   --scale    scales about the origin in the file's own axes, for a scale animation the XML applies
//   --zup      the file is in FlightGear axes (x aft, y right, z up), as FlightGear's shared
//              FG1000 displays are: FlightGear reads them as they are, without the glTF Y-up turn
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const texture = opt('--texture');
const scale = (opt('--scale') ?? '1,1,1').split(',').map(Number);
const zup = args.includes('--zup');
if (zup) args.splice(args.indexOf('--zup'), 1);
// FlightGear (x, y, z) to AC3D (x, z, -y), the inverse of FlightGear's own AC import.
const toAC = zup ? ([x, y, z]) => [x, z, -y] : v => v;
const [input, output] = args;
if (!input || !output) { console.error('Usage: node scripts/gltf-to-ac.js <in.gltf> <out.ac> [--texture <file>] [--scale x,y,z]'); process.exit(1); }

const g = JSON.parse(readFileSync(input, 'utf8'));
const buffers = g.buffers.map(b => readFileSync(join(dirname(input), b.uri)));
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const READ = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
function accessor(i) {
  const a = g.accessors[i], v = g.bufferViews[a.bufferView], buf = buffers[v.buffer];
  const n = SIZE[a.type], stride = v.byteStride || n * BYTES[a.componentType];
  const dv = new DataView(buf.buffer, buf.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0));
  const out = [];
  for (let k = 0; k < a.count; k++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(dv[READ[a.componentType]](k * stride + c * BYTES[a.componentType], true));
    out.push(row);
  }
  return out;
}

// Column-major 4x4 matrices, as glTF stores them.
const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function local(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

const mats = (g.materials ?? [{}]).map(m => {
  const p = m.pbrMetallicRoughness ?? {}, c = p.baseColorFactor ?? [1, 1, 1, 1], e = m.emissiveFactor ?? [0, 0, 0];
  const tex = p.baseColorTexture ? (texture ?? g.images[g.textures[p.baseColorTexture.index].source].uri) : null;
  return { name: m.name ?? 'material', rgb: c.slice(0, 3), alpha: c[3], emis: e, tex, twoSided: !!m.doubleSided };
});

const objects = [];
function walk(ni, parent) {
  const n = g.nodes[ni], world = mul(parent, local(n));
  if (n.mesh !== undefined) {
    g.meshes[n.mesh].primitives.forEach((p, pi) => {
      if ((p.mode ?? 4) !== 4) return;
      const pos = accessor(p.attributes.POSITION).map(v => toAC(apply(world, v).map((x, i) => x * scale[i])));
      const uv = p.attributes.TEXCOORD_0 !== undefined ? accessor(p.attributes.TEXCOORD_0) : null;
      const idx = p.indices !== undefined ? accessor(p.indices).map(r => r[0]) : pos.map((_, i) => i);
      objects.push({ name: g.meshes[n.mesh].primitives.length > 1 && pi ? `${n.name}.${pi}` : n.name ?? `mesh${n.mesh}`, mat: p.material ?? 0, pos, uv, idx });
    });
  }
  for (const c of n.children ?? []) walk(c, world);
}
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
for (const ni of g.scenes[g.scene ?? 0].nodes) walk(ni, I);

const f = v => +v.toFixed(6);
const lines = ['AC3Db'];
for (const m of mats) lines.push(`MATERIAL "${m.name}" rgb ${m.rgb.map(f).join(' ')}  amb 0.2 0.2 0.2  emis ${m.emis.map(f).join(' ')}  spec 0.2 0.2 0.2  shi 32  trans ${f(1 - m.alpha)}`);
lines.push('OBJECT world', `kids ${objects.length}`);
for (const o of objects) {
  const m = mats[o.mat];
  lines.push('OBJECT poly', `name "${o.name}"`);
  if (m.tex) lines.push(`texture "${m.tex}"`);
  lines.push(`numvert ${o.pos.length}`, ...o.pos.map(v => v.map(f).join(' ')));
  const tris = o.idx.length / 3;
  lines.push(`numsurf ${tris}`);
  // glTF texture V runs down from the top; AC3D runs up.
  const ref = i => `${i} ${o.uv ? `${f(o.uv[i][0])} ${f(1 - o.uv[i][1])}` : '0 0'}`;
  for (let t = 0; t < tris; t++) lines.push(`SURF ${m.twoSided ? '0x30' : '0x10'}`, `mat ${o.mat}`, 'refs 3', ref(o.idx[t * 3]), ref(o.idx[t * 3 + 1]), ref(o.idx[t * 3 + 2]));
  lines.push('kids 0');
}
writeFileSync(output, lines.join('\n') + '\n');
console.log(`${output}: ${objects.length} objects, ${objects.reduce((s, o) => s + o.idx.length / 3, 0)} triangles`);
