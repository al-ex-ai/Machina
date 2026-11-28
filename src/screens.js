// Cockpit screens drawn live in the browser: FlightGear 2D panels hung on their quads (src/panel2d.js) and
// glass displays drawn on the package's screen meshes (asset.displays, src/glass.js).
// Each screen paints onto a canvas texture from the takeoff or landing simulation's readings; parked (no
// simulation yet) it shows the airplane at rest on the ground.
import * as THREE from 'three';
import { paintPanel, panelReader } from './panel2d.js';
import { paintDisplay, readings } from './glass.js';
import { screenUV, displayMeshes } from './screen-uv.js';

const K = 2; // canvas pixels per panel unit
/** The canvases drawn, for looking at a panel on its own (the screenshot tools). */
export const canvases = new Map();

/**
 * Find the screen quads of a loaded asset model and draw them once, parked.
 * @param {THREE.Object3D} root the assembled model (before finalize)
 * @param {any} model catalog entry
 * @param {string} base asset folder URL
 * @returns {Promise<null | { update(sim: any, force?: boolean): void, dispose(): void }>}
 */
export async function attachScreens(root, model, base) {
  const entries = (model.asset.files ?? []).map((f, i) => [f, i]).filter(([f]) => f.panel2d);
  const displays = model.asset.displays ?? [];
  if (!entries.length && !displays.length) return null;
  const screens = [];
  // Panels share textures (bulbs, knobs, needles): each loads once.
  const loaded = new Map();
  const image = url => { if (!loaded.has(url)) loaded.set(url, fetch(url).then(r => (r.ok ? r.blob() : null)).then(b => (b ? createImageBitmap(b) : null)).catch(() => null)); return loaded.get(url); };
  await Promise.all(entries.map(async ([f, i]) => {
    const spec = await fetch(base + f.panel2d).then(r => r.json());
    const dir = new URL(base, location.href);
    const images = await Promise.all(spec.textures.map(t => image(new URL(t, dir).href)));
    const canvas = document.createElement('canvas');
    const [x0, y0, x1, y1] = spec.extent ?? [0, 0, spec.w, spec.h];
    canvas.width = Math.round((x1 - x0) * K);
    canvas.height = Math.round((y1 - y0) * K);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = 8;
    // The quad's texture coordinates run up from its bottom-left corner; the canvas runs down from the top.
    tex.repeat.set(1, -1);
    tex.offset.set(0, 1);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xd8d8d8, alphaTest: 0.5, side: THREE.DoubleSide });
    const meshes = [];
    root.traverse(o => { if (o.isMesh && o.userData.entry === i) { o.material = mat; meshes.push(o); } });
    canvases.set(`${model.id}/${f.file}`, canvas);
    screens.push({ spec, images, ctx: canvas.getContext('2d'), tex, mat, meshes });
  }));
  // Glass displays: each screen mesh gets its own canvas, mapped upright over the screen's rectangle.
  const glass = [];
  for (const d of displays) {
    for (const o of displayMeshes(root, d)) {
      const { uv, aspect } = screenUV(o.geometry, model.asset.flipZ);
      o.geometry = o.geometry.clone();
      o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const canvas = document.createElement('canvas');
      const side = 512;
      canvas.width = Math.round(aspect >= 1 ? side * Math.min(aspect, 2) : side);
      canvas.height = Math.round(aspect >= 1 ? side : side / Math.max(aspect, 0.5));
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide });
      o.material = mat;
      canvases.set(`${model.id}/${d.mesh}`, canvas);
      glass.push({ d, ctx: canvas.getContext('2d'), canvas, tex, mat });
    }
    // Overlays a package draws over its screen (its own 3D display, an "off" cover) would hide the picture:
    // hide names objects in the display's file, "file::name" in another, and "*" every other object of a file.
    for (const h of d.hide ?? []) {
      const [file, name] = h.includes('::') ? h.split('::') : [d.file, h];
      root.traverse(o => { if (o.isMesh && (!file || o.userData.file === file) && (name === '*' ? (o.userData.source ?? o.name) !== d.mesh : (o.userData.source ?? o.name) === name)) o.visible = false; });
    }
  }
  const paintGlass = crew => {
    const r = readings(crew, model);
    for (const g of glass) { paintDisplay(g.ctx, g.canvas.width, g.canvas.height, g.d.kind, r, g.d.style ?? 'boeing', g.d.engines ?? model.specs?.engine_count ?? 2); g.tex.needsUpdate = true; }
  };
  let last = -Infinity;
  // A panel is redrawn only when one of its readings changed (the engineer's panels hardly ever do).
  const paint = get => {
    for (const s of screens) {
      const key = s.spec.props.map(p => { const v = get(p); return typeof v === 'number' ? Math.round(v * 100) : v; }).join('|');
      if (key === s.key) continue;
      s.key = key;
      paintPanel(s.ctx, s.spec, s.images, get, K);
      s.tex.needsUpdate = true;
    }
  };
  paint(panelReader(null));
  paintGlass(null);
  return {
    /** Redraw from the simulation's readings, at most 15 times a second unless forced. */
    update(sim, force = false) {
      const now = performance.now();
      if (!force && now - last < 66) return;
      last = now;
      paint(panelReader(sim));
      paintGlass(sim?.crew ?? null);
    },
    dispose() {
      for (const s of screens) { s.tex.dispose(); s.mat.dispose(); }
      for (const p of loaded.values()) p.then(b => b?.close?.());
      for (const g of glass) { g.tex.dispose(); g.mat.dispose(); }
    },
  };
}
