// Lights, the invisible floor, the placement ring, canvas sizing and screen <-> world helpers.

import { T, S, canvas, handCanvas } from './state.js';
import { R } from './config.js';

export function buildScene() {
  const { scene } = S;
  scene.add(new T.HemisphereLight(0xffffff, 0x7a5a3a, 1.1));
  S.light = new T.DirectionalLight(0xffffff, 1.8);
  S.light.castShadow = true;
  S.light.shadow.mapSize.set(2048, 2048);
  Object.assign(S.light.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 0.1, far: 14 });
  scene.add(S.light, S.light.target);
  // the real floor: invisible, it only catches shadows and taps
  S.ground = new T.Mesh(new T.PlaneGeometry(40, 40), new T.ShadowMaterial({ opacity: 0.32 }));
  S.ground.rotation.x = -Math.PI / 2; S.ground.receiveShadow = true;
  scene.add(S.ground);
  S.reticle = new T.Mesh(new T.RingGeometry(0.2, 0.24, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
  S.reticle.position.y = 0.003; S.reticle.visible = S.addMode;
  scene.add(S.reticle);
}

// Keep the camera's own 3:4 shape instead of filling the tall screen, so the feed isn't cropped.
// Sizes go through CSS variables with !important because the renderer rewrites the canvas's
// inline size to its pixel size.
export function sizeCanvas() {
  const portrait = innerHeight >= innerWidth, ar = portrait ? 3 / 4 : 4 / 3;
  let w = innerWidth, h = w / ar;
  if (h > innerHeight) { h = innerHeight; w = h * ar; }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rs = document.documentElement.style;
  rs.setProperty('--cw', w + 'px'); rs.setProperty('--ch', h + 'px');
  rs.setProperty('--cl', (innerWidth - w) / 2 + 'px'); rs.setProperty('--ct', (innerHeight - h) / 2 + 'px');
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  handCanvas.width = Math.round(w * Math.min(dpr, 1.5)); handCanvas.height = Math.round(h * Math.min(dpr, 1.5));
}

// ---------- screen <-> world ----------

const ray = new T.Raycaster();
function aim(px, py) {                 // px, py: page coordinates
  const { camera } = S, r = canvas.getBoundingClientRect();
  camera.updateMatrixWorld();
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();   // 8th Wall sets only the forward matrix
  ray.setFromCamera(new T.Vector2((px - r.left) / r.width * 2 - 1, -((py - r.top) / r.height) * 2 + 1), camera);
}

export function hitGround(px, py) {
  aim(px, py);
  const h = ray.intersectObject(S.ground, false)[0];
  return h ? h.point : null;
}

export function hitPiece(px, py) {
  aim(px, py);
  let best = null, bestD = Infinity;
  for (const pc of S.pieces) {
    const objs = [];
    for (const u of pc.apples) { objs.push(u.body); for (const f of u.forks) objs.push(f.mesh); }
    const hit = ray.intersectObjects(objs, true)[0];
    if (hit && hit.distance < bestD) { bestD = hit.distance; best = pc; }
  }
  return best;
}

// The piece's apple nearest to a canvas point: its screen centre, radius and distance.
const _w = new T.Vector3(), _r = new T.Vector3(), _p = new T.Vector3(), _q = new T.Vector3();
export function nearestAppleOnScreen(pc, x, y) {
  const { camera } = S, r = canvas.getBoundingClientRect();
  camera.updateMatrixWorld();
  _r.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(R);
  let best = null;
  for (const u of pc.apples) {
    u.apple.getWorldPosition(_w);
    _p.copy(_w).project(camera); _q.copy(_w).add(_r).project(camera);
    const sx = (_p.x + 1) / 2 * r.width, sy = (1 - _p.y) / 2 * r.height;
    const qx = (_q.x + 1) / 2 * r.width, qy = (1 - _q.y) / 2 * r.height;
    const o = { x: sx, y: sy, r: Math.hypot(qx - sx, qy - sy), front: _p.z < 1, d: Math.hypot(x - sx, y - sy) };
    if (!best || o.d < best.d) best = o;
  }
  return best;
}
