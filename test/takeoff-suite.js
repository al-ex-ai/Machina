// Shared by the takeoff-NN.test.js shards: each runs every Nth model in its own process, so the
// suite spreads over the cores (one file took 45 minutes on one core). MODELS=id,id limits it to those models.
// Every listed fixed-wing asset model has a takeoff scene, with figures the scripted profile can fly
// and animations that only name objects present in the asset file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../src/catalog-node.js';
import { loadAssetNode } from '../src/assets-node.js';
import { measureTakeoff, measureTakeoffRun, cockpitMotion } from '../src/takeoff-check.js';
import { captainEye, createTakeoffSim } from '../src/takeoff-sim.js';
import { lightPoints } from '../src/aircraft-lights.js';
import { enginePoints } from '../src/engine-glow.js';
import { applyConditions, DEFAULT_CONDITIONS, isDefault, lightSet } from '../src/conditions.js';
import * as THREE from 'three';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const { models } = loadCatalog();
// Helicopters with takeoff figures take off and land in the same scenes.
const listed = models.filter(m => m.asset && (m.category === 'aviation' || (m.category === 'helicopters' && m.takeoff)) && m.listed !== false);
// MODEL_STANDARD.md rules 23 to 25. Gear parts that are not wheels (doors, wells, struts, bumpers) are
// held only to the retraction rule when they carry wheels.
const JUMP = 0.03, BELOW = -0.03, ABOVE = 0.05, UNDER_BELLY = 0.1;
const isWheel = id => !/door|well|structure|bumper/.test(id);
// A run is clean when nothing goes under the runway; a flying boat's hull, floats and cabin (takeoff.water.wet)
// float below the water no deeper than its draft and the swell, and nothing else gets wet.
const clean = (m, r, kind) => {
  const where = m.takeoff?.water ? 'into the water' : 'under the runway';
  assert.ok(r.depth <= 0.02, `${kind ? kind + ': ' : ''}${r.part} ${r.mesh} is ${r.depth.toFixed(2)} m ${where} during the ${r.phase} (t ${r.t} s)`);
  if (m.takeoff?.water) {
    const max = m.takeoff.water.draft_m * 1.1 + 0.05;
    assert.ok(r.hull.depth <= max, `${kind ? kind + ': ' : ''}${r.hull.part} ${r.hull.mesh} sinks ${r.hull.depth.toFixed(2)} m, deeper than the ${m.takeoff.water.draft_m} m draft, during the ${r.hull.phase} (t ${r.hull.t} s)`);
    assert.ok(r.hull.depth >= m.takeoff.water.draft_m * 0.8, `the hull floats only ${r.hull.depth.toFixed(2)} m deep`);
  }
};

const only = process.env.MODELS ? new Set(process.env.MODELS.split(',')) : null;

/** Register this shard's tests: every model whose index is shard modulo of, and the general ones on shard 0. */
export function suite(shard, of) {
const mine = (_, i) => i % of === shard;
for (const m of listed.filter(m => !only || only.has(m.id)).filter(mine)) {
  test(`${m.id}: takeoff figures`, () => {
    const t = m.takeoff;
    assert.ok(t, 'no takeoff block');
    assert.ok(t.vr_kt > 15 && t.vr_kt < 260, `rotation speed ${t.vr_kt} kt`);
    assert.ok(t.roll_m > 20 && t.roll_m < 3000, `ground roll ${t.roll_m} m (runway is 3000 m)`);
    if (t.lof_kt) assert.ok(t.lof_kt >= t.vr_kt, 'liftoff before rotation');
    if (t.tailwheel) assert.ok(t.tail_deg > 0 && t.pitch_deg < 0, 'a tailwheel airplane lowers its nose from the ground attitude');
    for (const k of ['flaps']) if (t[k] !== undefined) assert.ok(t[k] >= 0 && t[k] <= 1, `${k} ${t[k]}`);
  });
  test(`${m.id}: takeoff starts still, on its wheels, and the gear closes`, () => {
    const t = m.takeoff ?? {}, r = measureTakeoff(loadAssetNode(m), m);
    if (!r) return; // no animations: nothing moves, the studio pose is the start
    assert.ok(r.jump <= JUMP, `${r.jumpMesh} jumps ${r.jump.toFixed(2)} m when the takeoff starts`);
    for (const [id, y] of Object.entries(r.ground)) {
      assert.ok(y >= BELOW, `${id} is ${(-y).toFixed(2)} m below the ground at the start`);
      if (isWheel(id) && !t.water && !(t.offGround ?? []).includes(id)) assert.ok(y <= ABOVE, `${id} floats ${y.toFixed(2)} m above the ground at the start`);
    }
    for (const [id, y] of Object.entries(r.retracted ?? {})) {
      if (!isWheel(id) || (t.exposed ?? []).includes(id)) continue;
      assert.ok(y >= r.belly - UNDER_BELLY, `${id} hangs ${(r.belly - y).toFixed(2)} m below the belly with the gear up`);
    }
  });
  test(`${m.id}: nothing goes through the runway at any moment of the takeoff`, () => {
    clean(m, measureTakeoffRun(loadAssetNode(m), m));
  });
  if (m.landing) test(`${m.id}: lands on its wheels and nothing goes through the runway`, () => {
    clean(m, measureTakeoffRun(loadAssetNode(m), m, { kind: 'landing' }));
    const l = m.landing;
    assert.ok(l.vapp_kt > 20 && l.vapp_kt < 200 && l.roll_m > 20 && l.roll_m < 3000, 'landing figures out of range');
  });
  test(`${m.id}: gusty crosswind, heavy, high and hot: nothing goes through the runway, and the lights sit on the airframe`, () => {
    const root = loadAssetNode(m), conditions = { wind: 'gusty', load: 'heavy', airport: 'high' };
    for (const kind of m.landing ? ['takeoff', 'landing'] : ['takeoff']) {
      clean(m, measureTakeoffRun(root, m, { kind, conditions, every: 0.25 }), kind);
    }
    const p = lightPoints(root), size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    assert.ok(p, 'no light positions');
    // A helicopter's navigation lights are on the fuselage or stub wings, well inside the rotor disc.
    if (m.category !== 'helicopters') assert.ok(p.left.z > 0.4 * size.z && p.right.z < -0.4 * size.z, `wingtip lights at z ${p.left.z.toFixed(1)} and ${p.right.z.toFixed(1)}, span ${size.z.toFixed(1)}`);
    assert.ok(p.top.y > p.belly.y + 0.5, 'beacons not on top and bottom of the fuselage');
    const c = applyConditions(m, conditions);
    assert.ok(c.takeoff.roll_m * 1.1 < c.runway_m, `${c.takeoff.roll_m} m run on a ${c.runway_m} m runway`);
  });
  if (m.takeoff?.jet) test(`${m.id}: one exhaust per engine, at the back of a nacelle`, () => {
    const root = loadAssetNode(m), e = enginePoints(root, m), box = new THREE.Box3().setFromObject(root).expandByScalar(0.2);
    assert.equal(e.length, m.specs.engine_count, `${e.length} nozzles found for ${m.specs.engine_count} engines`);
    for (const { at, r } of e) {
      assert.ok(box.containsPoint(at), `nozzle at ${at.toArray().map(v => v.toFixed(1))} is off the airframe`);
      assert.ok(r > 0.15 && r < 1.8, `nozzle radius ${r.toFixed(2)} m`);
    }
  });
  test(`${m.id}: the cockpit view looks out`, () => {
    // Rays from the captain's eye across the middle of the view: nothing solid closer than 43 cm (glass is
    // see-through from inside; head-up displays and visors that block it are hidden by takeoff.cockpit).
    const root = loadAssetNode(m), { eye, hide } = captainEye(root, m.takeoff?.cockpit), hid = new Set(hide), meshes = [];
    root.traverse(o => { if (!o.isMesh || hid.has(o)) return; for (let p = o; p; p = p.parent) if (!p.visible) return; let p = o; while (p && !p.userData.part) p = p.parent; if (p?.userData.system === 'glazing' || [o.material].flat().some(x => x.transparent && x.opacity < 1)) return; o.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); meshes.push(o); });
    const rc = new THREE.Raycaster(); rc.far = 0.43;
    for (const yaw of [-10, 0, 10]) for (const pitch of [-3, 3]) {
      rc.set(eye, new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(pitch - 7)).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(yaw)));
      const h = rc.intersectObjects(meshes, false)[0];
      assert.ok(!h, `${h?.object.userData.source ?? h?.object.name} is ${h?.distance.toFixed(2)} m in front of the captain's eyes`);
    }
  });
  // MODEL_STANDARD.md rule 31: the cockpit is alive in both scenes. Controls (yoke, stick or pedals), throttles
  // and gauges move, unless takeoff.cockpit.still says why the package's cockpit cannot.
  for (const kind of m.landing ? ['takeoff', 'landing'] : ['takeoff']) test(`${m.id}: the cockpit moves during the ${kind}`, () => {
    const c = m.takeoff?.cockpit ?? {};
    // FlightGear 2D panels (scripts/fg-panel.js) count when their picture changes.
    const panels = (m.asset.files ?? []).filter(f => f.panel2d).map(f => ({ name: f.file, spec: JSON.parse(readFileSync(`${ROOT}${m.asset.path}/${f.panel2d}`, 'utf8')) }));
    const r = cockpitMotion(loadAssetNode(m), m, { kind, panels });
    assert.ok(r.moved.length >= 3, `only ${r.moved.length} cockpit meshes move (${r.moved.join(', ')})`);
    // takeoff.cockpit.still: { kind: why } for what the package's cockpit cannot move (no separate lever drawn, glass displays).
    const still = c.still ?? {};
    for (const [k, why] of Object.entries(still)) assert.ok(typeof why === 'string' && why.length > 10, `cockpit.still.${k} needs a reason`);
    for (const k of ['controls', 'gauges', 'throttle']) if (!still[k]) assert.ok(r.kinds.has(k), `no ${k} move in the cockpit (moving: ${[...r.kinds].join(', ') || 'nothing'})`);
  });
  test(`${m.id}: pilots aboard`, () => {
    const files = (m.asset.files ?? [{ file: m.asset.file }]).map(f => f.file);
    const crew = files.filter(f => /(^|\/)(pilots?|pilot-[a-z]|copilot|general_(co)?pilot|liner_pilot|pilotWWII|ww[12]_pilot(_old)?|fighter_default|[a-z]+-pilote(-et-co)?|[a-z0-9]+-crew)\.ac$/i.test(f));
    assert.ok(crew.length || m.asset.noCrew, 'no pilot figure and no asset.noCrew reason');
  });
  const animated = (m.asset.files ?? []).filter(f => f.anim?.length);
  if (!animated.length) continue;
  test(`${m.id}: takeoff animations name objects in their files`, () => {
    for (const f of animated) {
      const ac = readFileSync(`${ROOT}${m.asset.path}/${f.file}`, 'latin1');
      const names = new Set([...ac.matchAll(/^name "?([^"\r\n]*)"?/gm)].map(x => x[1]));
      // Names can be FlightGear groups (file.groups), which hold objects or further groups.
      const expand = n => f.groups?.[n] ? f.groups[n].flatMap(expand) : [n];
      const hits = f.anim.filter(a => a.objects.flatMap(expand).some(o => names.has(o))).length;
      assert.ok(hits > 0, `${f.file}: none of ${f.anim.length} animations match an object`);
    }
  });
}

if (shard === 0 && !only) {
test('conditions: the published case leaves the figures alone, and harder conditions need more runway', () => {
  const m = listed.find(x => x.id === 'b737-300');
  const d = applyConditions(m, DEFAULT_CONDITIONS);
  assert.equal(d.takeoff.vr_kt, m.takeoff.vr_kt);
  assert.equal(d.takeoff.roll_m, m.takeoff.roll_m);
  assert.equal(d.landing.roll_m, m.landing.roll_m);
  assert.equal(d.wind.kt, 0);
  assert.ok(isDefault({ ...DEFAULT_CONDITIONS, time: 'night' }), 'the time of day does not change the figures');
  const hard = applyConditions(m, { load: 'heavy', airport: 'high', runway: 'wet' });
  assert.ok(hard.takeoff.roll_m > 1.5 * m.takeoff.roll_m, `heavy, high and hot run ${hard.takeoff.roll_m} m`);
  assert.ok(hard.takeoff.vr_kt * hard.iasK > m.takeoff.vr_kt, 'heavier rotates at a higher indicated speed');
  assert.ok(hard.landing.roll_m > 1.4 * m.landing.roll_m, 'wet landing roll');
  assert.ok(applyConditions(m, { load: 'light' }).takeoff.roll_m < m.takeoff.roll_m);
  const cub = listed.find(x => x.id === 'j3-cub');
  if (cub) assert.ok(applyConditions(cub, { wind: 'cross' }).wind.kt < 15, 'a slow airplane gets a lighter crosswind');
});

test('lights by era: none on the Wright Flyer, no strobes before the jet age, a double flash on Airbuses', () => {
  const by = id => listed.find(x => x.id === id);
  if (by('wright-flyer')) assert.deepEqual(lightSet(by('wright-flyer')), { nav: false, landing: false, beacon: false, strobe: 0 });
  if (by('spitfire-ix')) assert.equal(lightSet(by('spitfire-ix')).strobe, 0);
  if (by('a320neo')) assert.equal(lightSet(by('a320neo')).strobe, 2);
  if (by('b737-300')) assert.equal(lightSet(by('b737-300')).strobe, 1);
});
}

// The circuit: takeoff, a 500 ft left-hand circuit and the landing as one flight. One of each kind of airplane
// is flown frame by frame (a light airplane, a taildragger, an airliner, the droop-nose Tu-144D, a fixed-gear
// dive bomber, a flying boat); every one flies the same code.
for (const id of ['cessna-172s', 'spitfire-ix', 'b747-400', 'tu144d', 'ju87', 'h4'].filter(id => !only || only.has(id)).filter(mine)) {
  const m = listed.find(x => x.id === id);
  if (!m) continue;
  test(`${id}: flies a circuit without a jump at either handover, and lands where the landing does`, () => {
    const root = loadAssetNode(m);
    const sim = createTakeoffSim(root, m, { kind: 'circuit' });
    const p = new THREE.Vector3(), q = new THREE.Vector3(), dt = 0.05;
    sim.place(); p.setFromMatrixPosition(root.matrix);
    const parts = [], legs = new Set();
    let jump = 0, maxZ = 0, lowest = Infinity, track = 0;
    for (let i = 0; i < 20000 && !sim.s.done; i++) {
      const v = sim.s.v;
      sim.step(dt); sim.place();
      q.setFromMatrixPosition(root.matrix);
      jump = Math.max(jump, q.distanceTo(p) - v * dt);
      p.copy(q);
      if (parts.at(-1) !== sim.part) parts.push(sim.part);
      if (sim.part === 'pattern') { legs.add(sim.s.leg); lowest = Math.min(lowest, sim.s.h); track = Math.max(track, sim.s.track); }
      maxZ = Math.max(maxZ, q.z);
    }
    sim.anim?.reset();
    assert.deepEqual(parts, ['takeoff', 'pattern', 'landing']);
    assert.deepEqual([...legs], ['Upwind', 'Crosswind', 'Downwind', 'Base', 'Final']);
    assert.ok(sim.s.done && sim.s.v === 0, 'stopped on the runway');
    assert.ok(jump < 0.05, `the airplane jumps ${jump.toFixed(2)} m in one frame`);
    assert.ok(Math.abs(track - 2 * Math.PI) < 1e-6, 'turns through 360 degrees');
    assert.ok(lowest >= 45, `down to ${lowest.toFixed(0)} m before final`);
    const { R, D } = sim.plan;
    assert.ok(Math.abs(maxZ - 2 * R) < 0.05 * R + 5, `downwind ${maxZ.toFixed(0)} m out for a ${R.toFixed(0)} m turn radius`);
    assert.ok(Math.abs(p.z) < 0.01, 'lands on the centreline');
    assert.ok(D < 40000, `circuit ${(D / 1000).toFixed(1)} km long`);
  });
}
}
