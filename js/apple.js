// Apples. The scanned apple (Poly Haven "Food Apple 01", CC0) is fetched on the phone; until it
// arrives, or if it can't load, a painted apple stands in and is swapped once the scan is ready.

import { T, rand } from './state.js';
import { R, APPLE_BRIGHT } from './config.js';

export const VARIETIES = [
  {
    name: 'red', stem: 0x5a3a1e,
    scan: { hue: 0, bright: 1, sat: 1 },                       // the scan is red already
    paint: { ground: [214, 190, 80], blush: [[150, 14, 34], [120, 8, 26], [178, 30, 40]], cover: 0.95, dots: 'rgba(245,225,170,' },
  },
  {
    name: 'green', stem: 0x4f3a1c,
    scan: { hue: 0.21, bright: 1.55, sat: 0.62 },              // turn the red skin light green
    paint: { ground: [152, 194, 86], blush: [[168, 202, 96], [136, 180, 74], [184, 210, 108]], cover: 0.15, dots: 'rgba(232,246,200,' },
  },
];
const pickVariety = () => VARIETIES[(Math.random() * VARIETIES.length) | 0];

// ---------- scanned apple ----------

const PH = 'https://dl.polyhaven.org/file/ph-assets/Models/';
const SCAN_FILES = {
  gltf: 'gltf/1k/food_apple_01/food_apple_01_1k.gltf',
  bin: 'gltf/8k/food_apple_01/food_apple_01.bin',
  map: 'jpg/1k/food_apple_01/food_apple_01_diff_1k.jpg',
  normal: 'jpg/1k/food_apple_01/food_apple_01_nor_gl_1k.jpg',
  rough: 'jpg/1k/food_apple_01/food_apple_01_rough_1k.jpg',
};
export const scanStatus = { ready: false, error: '' };
let scan = null;                    // { geos, map, normalMap, roughnessMap }
let tries = 0;

// A minimal glTF reader: positions, normals, uvs and indices of every mesh, with node transforms.
function readGltf(gl, bin) {
  const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const TYPES = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const accessor = i => {
    const a = gl.accessors[i], view = gl.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type], C = TYPES[a.componentType], size = C.BYTES_PER_ELEMENT;
    const off = (view.byteOffset || 0) + (a.byteOffset || 0);
    if (!view.byteStride || view.byteStride === n * size) return new C(bin.slice(off, off + a.count * n * size));
    const out = new C(a.count * n), dv = new DataView(bin);
    const get = { 4: o => C === Float32Array ? dv.getFloat32(o, true) : dv.getUint32(o, true), 2: o => dv.getUint16(o, true), 1: o => dv.getUint8(o) }[size];
    for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) out[k * n + j] = get(off + k * view.byteStride + j * size);
    return out;
  };
  const geos = [];
  const visit = (ni, parent) => {
    const node = gl.nodes[ni], m = new T.Matrix4();
    if (node.matrix) m.fromArray(node.matrix);
    else m.compose(new T.Vector3(...(node.translation || [0, 0, 0])), new T.Quaternion(...(node.rotation || [0, 0, 0, 1])), new T.Vector3(...(node.scale || [1, 1, 1])));
    m.premultiply(parent);
    if (node.mesh !== undefined) for (const prim of gl.meshes[node.mesh].primitives) {
      const g = new T.BufferGeometry(), at = prim.attributes;
      g.setAttribute('position', new T.BufferAttribute(accessor(at.POSITION), 3));
      if (at.NORMAL !== undefined) g.setAttribute('normal', new T.BufferAttribute(accessor(at.NORMAL), 3));
      if (at.TEXCOORD_0 !== undefined) g.setAttribute('uv', new T.BufferAttribute(accessor(at.TEXCOORD_0), 2));
      if (prim.indices !== undefined) g.setIndex(new T.BufferAttribute(accessor(prim.indices), 1));
      g.applyMatrix4(m);
      if (!g.attributes.normal) g.computeVertexNormals();
      geos.push(g);
    }
    for (const c of node.children || []) visit(c, m);
  };
  for (const ni of gl.scenes[gl.scene || 0].nodes) visit(ni, new T.Matrix4());
  return geos;
}

export async function loadScanApple(onReady) {
  try {
    const gl = await (await fetch(PH + SCAN_FILES.gltf)).json();
    const bin = await (await fetch(PH + SCAN_FILES.bin)).arrayBuffer();
    const geos = readGltf(gl, bin);
    // centre on the apple body and scale to our apple (width sets the scale; the stem only adds height)
    const box = new T.Box3();
    for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox); }
    const size = box.getSize(new T.Vector3()), ctr = box.getCenter(new T.Vector3());
    const width = Math.max(size.x, size.z), s = (2 * R) / width, bodyMidY = box.min.y + width / 2;
    for (const g of geos) { g.translate(-ctr.x, -bodyMidY, -ctr.z); g.scale(s, s, s); }

    const loader = new T.TextureLoader(); loader.setCrossOrigin('anonymous');
    const tex = (file, srgb) => new Promise((res, rej) => loader.load(PH + file, t => {
      t.flipY = false; t.anisotropy = 4; if (srgb) t.colorSpace = T.SRGBColorSpace; res(t);
    }, undefined, rej));
    const [map, normalMap, roughnessMap] = await Promise.all([tex(SCAN_FILES.map, true), tex(SCAN_FILES.normal), tex(SCAN_FILES.rough)]);
    scan = { geos, map, normalMap, roughnessMap };
    scanStatus.ready = true;
    onReady && onReady();
  } catch (e) {
    console.warn('scanned apple unavailable, using the painted apple', e);
    scanStatus.error = String((e && e.message) || e).slice(0, 60);
    if (tries++ < 2) setTimeout(() => loadScanApple(onReady), 3000);
  }
}

// The scan's skin is red; other varieties rotate its hue in the shader and adjust brightness/saturation.
function scanMaterial(v) {
  const mat = new T.MeshPhysicalMaterial({
    map: scan.map, normalMap: scan.normalMap, roughnessMap: scan.roughnessMap, roughness: 1,
    clearcoat: 0.35, clearcoatRoughness: 0.35, sheen: 0.2, sheenRoughness: 0.6,
  });
  const tinted = v.scan.hue !== 0;   // red keeps the scan's own colour; others get a little variation
  const hue = tinted ? -v.scan.hue * Math.PI * 2 + rand(-0.06, 0.06) : 0;
  const bright = tinted ? v.scan.bright * rand(0.94, 1.06) : v.scan.bright;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, {
      uHue: { value: hue }, uBright: { value: bright }, uSat: { value: v.scan.sat }, uLift: { value: APPLE_BRIGHT },
    });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uHue, uBright, uSat, uLift;
vec3 hueRot(vec3 c, float a) {                       // rotate hue in YIQ space
  const mat3 toYIQ = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  const mat3 toRGB = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 y = toYIQ * c; float ca = cos(a), sa = sin(a);
  y.yz = vec2(y.y * ca - y.z * sa, y.y * sa + y.z * ca);
  return max(toRGB * y, 0.0);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 c = hueRot(diffuseColor.rgb, uHue) * uBright;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat);
  diffuseColor.rgb = c * uLift;
}`);
  };
  mat.customProgramCacheKey = () => 'scan-apple';
  return mat;
}

// ---------- painted apple (stand-in) ----------

const PROFILE = [[0, -0.86], [0.25, -0.93], [0.6, -0.86], [0.88, -0.55], [1, -0.08], [0.98, 0.35], [0.88, 0.68], [0.66, 0.88], [0.38, 0.86], [0.14, 0.7], [0, 0.62]];
let latheGeo = null;

// Paints skin colour and a bump map onto canvases wrapped around the lathe (canvas top = stem end).
function paintSkin(p) {
  const W = 1024, H = 512;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const bc = document.createElement('canvas'); bc.width = W / 2; bc.height = H / 2;
  const g = cv.getContext('2d'), b = bc.getContext('2d');
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const wrap = (fn, x) => { fn(x); fn(x - W); fn(x + W); };        // draw across the seam too
  const blob = (x, y, r, col) => wrap(xx => {
    const gd = g.createRadialGradient(xx, y, 0, xx, y, r);
    gd.addColorStop(0, col); gd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gd; g.fillRect(xx - r, y - r, r * 2, r * 2);
  }, x);

  g.fillStyle = rgba(p.ground, 1); g.fillRect(0, 0, W, H);
  b.fillStyle = '#808080'; b.fillRect(0, 0, W / 2, H / 2);
  for (let i = 0; i < 70; i++) {                                    // soft drift in the ground colour
    const j = rand(-22, 22);
    blob(rand(0, W), rand(0, H), rand(40, 160), rgba([p.ground[0] + j, p.ground[1] + j * 0.8, p.ground[2] + j * 0.3], 0.35));
  }
  // the blush is strongest on one side of the apple
  const side = rand(0, 1);
  const sideMask = u => Math.max(0, Math.min(1, p.cover * 1.5 - 0.5 + (0.5 + 0.5 * Math.cos((u - side) * Math.PI * 2)) * 0.9 * (1 - p.cover * 0.4)));
  const streaks = Math.round(500 + 900 * p.cover);
  for (let i = 0; i < streaks; i++) {                               // streaks from stem to base
    const u = rand(0, 1), m = sideMask(u);
    if (m <= 0.02) continue;
    const col = p.blush[(Math.random() * p.blush.length) | 0];
    const w = rand(2, 9), top = rand(-20, H * 0.12), bot = rand(H * 0.55, H * 0.95), a = m * rand(0.08, 0.32);
    wrap(x => {
      const gd = g.createLinearGradient(0, top, 0, bot);
      gd.addColorStop(0, rgba(col, a)); gd.addColorStop(0.75, rgba(col, a * 0.8)); gd.addColorStop(1, rgba(col, 0));
      g.fillStyle = gd;
      g.beginPath(); g.moveTo(x, top);
      g.bezierCurveTo(x + rand(-6, 6), top + (bot - top) * 0.3, x + rand(-8, 8), top + (bot - top) * 0.7, x + rand(-4, 4), bot);
      g.lineTo(x + w, bot);
      g.bezierCurveTo(x + w + rand(-8, 8), top + (bot - top) * 0.7, x + w + rand(-6, 6), top + (bot - top) * 0.3, x + w, top);
      g.fill();
    }, u * W);
  }
  for (let i = 0; i < 40; i++) {                                    // a wash so streaks sit in a colour field
    const u = rand(0, 1), m = sideMask(u);
    if (m > 0.05) blob(u * W, rand(H * 0.1, H * 0.7), rand(60, 150), rgba(p.blush[0], 0.25 * m));
  }
  for (let i = 0; i < 1700; i++) {                                  // lenticels: pale dots, also as bumps
    const x = rand(0, W), y = rand(H * 0.04, H * 0.97), r = rand(0.4, 1.25);
    g.fillStyle = p.dots + rand(0.12, 0.42).toFixed(2) + ')';
    g.beginPath(); g.ellipse(x, y, r * 1.3, r, 0, 0, Math.PI * 2); g.fill();
    b.fillStyle = 'rgba(150,150,150,0.8)';
    b.beginPath(); b.arc(x / 2, y / 2, Math.max(0.6, r / 2), 0, Math.PI * 2); b.fill();
  }
  const band = (y0, y1, rgb, a) => {                                // russet at the stem well and the calyx
    const gd = g.createLinearGradient(0, y0, 0, y1);
    gd.addColorStop(0, `rgba(${rgb},${a})`); gd.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gd; g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
  };
  band(0, H * 0.1, '120,96,40', 0.55);
  band(H, H * 0.9, '90,70,30', 0.6);
  for (let i = 0; i < 9000; i++) {                                  // fine waxy grain in the bump map
    b.fillStyle = `rgba(${Math.random() < 0.5 ? '100,100,100' : '160,160,160'},0.18)`;
    b.fillRect(rand(0, W / 2), rand(0, H / 2), 1, 1);
  }
  const map = new T.CanvasTexture(cv); map.colorSpace = T.SRGBColorSpace; map.wrapS = T.RepeatWrapping; map.anisotropy = 4;
  const bump = new T.CanvasTexture(bc); bump.wrapS = T.RepeatWrapping;
  return { map, bump };
}

function paintedApple(v, g) {
  if (!latheGeo) {
    const curve = new T.SplineCurve(PROFILE.map(([x, y]) => new T.Vector2(x * R, y * R)));
    latheGeo = new T.LatheGeometry(curve.getPoints(48), 72);
    latheGeo.computeVertexNormals();
  }
  const { map, bump } = paintSkin(v.paint);
  const body = new T.Mesh(latheGeo, new T.MeshPhysicalMaterial({
    map, bumpMap: bump, bumpScale: 0.6, color: new T.Color(APPLE_BRIGHT, APPLE_BRIGHT, APPLE_BRIGHT),
    roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, sheen: 0.25, sheenRoughness: 0.6,
  }));
  body.castShadow = true;
  g.add(body);
  const stem = new T.Mesh(
    new T.TubeGeometry(new T.QuadraticBezierCurve3(
      new T.Vector3(0, 0.6 * R, 0), new T.Vector3(rand(0, 0.03), 0.95 * R, 0),
      new T.Vector3(rand(0.03, 0.08), rand(1.08, 1.2) * R, rand(-0.02, 0.02))), 8, 0.0095, 6),
    new T.MeshStandardMaterial({ color: v.stem, roughness: 0.9 }));
  stem.castShadow = true; g.add(stem);
  if (Math.random() < 0.45) {
    const s = new T.Shape();
    s.moveTo(0, 0); s.quadraticCurveTo(0.06, 0.05, 0.14, 0); s.quadraticCurveTo(0.06, -0.05, 0, 0);
    const leaf = new T.Mesh(new T.ShapeGeometry(s, 10), new T.MeshStandardMaterial({ color: 0x3f8f2f, roughness: 0.6, side: T.DoubleSide }));
    leaf.position.set(0.035, 1.02 * R, 0.005); leaf.rotation.set(-0.5, rand(-1.2, 0.2), 0.45);
    leaf.castShadow = true; g.add(leaf);
  }
  return body;
}

// ---------- public ----------

// Returns { g: group to position, body: what to hit-test, v: variety, scanned }.
export function makeApple(v = pickVariety()) {
  const g = new T.Group();
  let body;
  if (scan) {
    const mat = scanMaterial(v);
    body = new T.Group();
    for (const geo of scan.geos) { const m = new T.Mesh(geo, mat); m.castShadow = true; body.add(m); }
    body.userData.mat = mat;
    g.add(body);
  } else {
    body = paintedApple(v, g);
  }
  body.rotation.y = rand(0, Math.PI * 2);
  body.scale.setScalar(rand(0.94, 1.06));
  return { g, body, v, scanned: !!scan };
}

export function disposeApple(body) {
  if (body.userData.mat) { body.userData.mat.dispose(); return; }
  body.material.map.dispose(); body.material.bumpMap.dispose(); body.material.dispose();
}
