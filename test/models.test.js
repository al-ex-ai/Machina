// Every model must be well formed, buildable, and match its published size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import '../src/builders/index.js';
import { buildModel, hasBuilder } from '../src/registry.js';
import { loadCatalog, expectedSize } from '../src/catalog-node.js';

const TOLERANCE = 0.02; // 2 percent
const { categories, models } = loadCatalog();
const categoryIds = new Set(categories.map(c => c.id));

test('collections only name listed models, at least two each', () => {
  const listed = new Set(models.map(m => m.id));
  for (const c of JSON.parse(readFileSync(new URL('../data/collections.json', import.meta.url), 'utf8'))) {
    const missing = c.ids.filter(id => !listed.has(id));
    assert.deepEqual(missing, [], `${c.id} names unlisted models`);
    assert.ok(c.ids.length >= 2, `${c.id} needs at least two models`);
  }
});

test('model ids are unique', () => {
  const ids = models.map(m => m.id);
  assert.equal(new Set(ids).size, ids.length);
});

for (const m of models) {
  test(`${m.id}: required fields`, () => {
    for (const k of ['id', 'name', 'category', 'class', 'builder', 'summary', 'specs', 'sources', ...(m.builder === 'asset' ? ['asset'] : ['geometry'])]) {
      assert.ok(m[k] !== undefined, `missing "${k}"`);
    }
    assert.ok(categoryIds.has(m.category), `unknown category "${m.category}"`);
    const cat = categories.find(c => c.id === m.category);
    assert.ok(cat.classes?.some(c => c.id === m.class), `class "${m.class}" is not one of ${m.category}'s classes`);
    assert.ok(!cat.planned, 'a listed model cannot be in a planned category');
    assert.ok(Array.isArray(m.specs.country) && m.specs.country.length, 'specs.country lists the country or countries of origin');
    assert.ok(hasBuilder(m.builder), `no builder "${m.builder}"`);
    assert.ok(m.sources.length > 0, 'needs at least one source');
    assert.ok(m._file.includes(`/${m.category}/`), 'file should live in its category folder');
  });

  if (m.builder === 'asset') continue;
  test(`${m.id}: parts are named and unique`, () => {
    const ids = [];
    buildModel(m).traverse(o => { if (o.userData.part) ids.push(o.userData.id); });
    assert.ok(ids.length >= 5, `only ${ids.length} parts`);
    assert.equal(new Set(ids).size, ids.length, `duplicate part ids: ${ids}`);
  });

  test(`${m.id}: built size matches published specs within ${TOLERANCE * 100}%`, () => {
    const size = new THREE.Box3().setFromObject(buildModel(m)).getSize(new THREE.Vector3());
    const exp = expectedSize(m);
    const tol = m.verify?.tolerance ?? {};
    if (Object.keys(tol).length) assert.ok(m.verify.note, 'a size tolerance needs a note explaining it');
    for (const [axis, got, want] of [['length', size.x, exp.length], ['width', size.z, exp.width], ['height', size.y, exp.height]]) {
      const err = Math.abs(got - want) / want;
      const limit = tol[axis] ?? TOLERANCE;
      assert.ok(err <= limit, `${axis} ${got.toFixed(2)} m vs published ${want} m (${(err * 100).toFixed(1)}% off, limit ${limit * 100}%)`);
    }
  });
}

// Detailed assets: parse in Node and check size against the specs, using the
// model's own documented tolerance where the asset is known to differ.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadAssetNode } from '../src/assets-node.js';
import { measureQuality } from '../src/quality.js';

for (const m of models.filter(x => x.asset)) {
  test(`${m.id}: detailed asset is licensed, credited, meets the quality standard and is within its stated tolerance`, () => {
    const a = m.asset;
    for (const k of ['path', 'license', 'author', 'source']) assert.ok(a[k], `asset missing "${k}"`);
    assert.ok(a.file || a.files?.length, 'asset needs file or files');
    assert.ok(existsSync(join(a.path, 'LICENSE')), 'asset folder needs a LICENSE file');
    assert.ok(existsSync(join(a.path, 'CREDITS.md')), 'asset folder needs a CREDITS.md file');
    const obj = loadAssetNode(m);
    const quality = measureQuality(obj, m);
    assert.ok(quality.pass, `below the quality standard: ${quality.fails.join('; ')}`);
    const ids = [];
    obj.traverse(o => { if (o.userData.part) ids.push(o.userData.id); });
    assert.ok(ids.length >= 10, `only ${ids.length} parts mapped`);
    obj.traverse(o => {
      if (!o.userData.part || !/^(left|right)-/.test(o.userData.id)) return;
      const z = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).z;
      assert.ok(o.userData.id.startsWith('left') ? z > 0 : z < 0, `${o.userData.id} is on the wrong side (z ${z.toFixed(2)})`);
    });
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const exp = expectedSize(m);
    const tol = a.verify?.tolerance ?? {};
    // A figure the sources do not publish (the M.C.72's height) is not compared.
    for (const [axis, got, want] of [['length', size.x, exp.length], ['width', size.z, exp.width], ['height', size.y, exp.height]].filter(([, , w]) => w)) {
      const limit = tol[axis] ?? TOLERANCE;
      const err = Math.abs(got - want) / want;
      assert.ok(err <= limit, `${axis} ${got.toFixed(2)} m vs ${want} m (${(err * 100).toFixed(1)}% off, limit ${limit * 100}%)`);
    }
  });
}
