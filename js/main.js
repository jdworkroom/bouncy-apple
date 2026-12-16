// Start-up, buttons, taps and the per-frame loop.

import { S, $, canvas, showErr } from './state.js';
import { VERSION } from './config.js';
import { initAudio } from './audio.js';
import { loadScanApple, scanStatus } from './apple.js';
import { loadFork } from './fork.js';
import { addApple, removeTop, removePiece, removeAll, upgradeApples, layout } from './pieces.js';
import { beginPress, release, stepAll } from './physics.js';
import { buildScene, sizeCanvas, hitGround, hitPiece } from './scene.js';
import { initHands, handStep, drawHand, frameGrabModule, hand } from './hands.js';

const DEBUG = location.search.includes('debug');
const forkReady = loadFork();
loadScanApple(() => { if (S.scene) upgradeApples(); });   // fetch the scanned apple right away

// ---------- buttons ----------

const addBtn = $('add'), delBtn = $('del');
function setAdd(on) {                  // add mode: tap the floor to put an apple there
  S.addMode = on; addBtn.classList.toggle('on', on);
  if (S.reticle) S.reticle.visible = on;
  if (on) setDel(false);
}
function setDel(on) {                  // delete mode: tap an apple to remove it, top first
  S.delMode = on; delBtn.classList.toggle('on', on);
  if (on) setAdd(false);
}
addBtn.addEventListener('click', () => setAdd(!S.addMode));
delBtn.addEventListener('click', () => setDel(!S.delMode));
$('reset').addEventListener('click', () => {
  removeAll();
  S.placed = false; setDel(false);
  // also restart floor tracking from where the phone is now (fixes a wrongly sized floor)
  if (window.XR8 && S.camera) {
    S.camera.position.set(0, 3, 0); S.camera.quaternion.identity();
    XR8.XrController.updateCameraProjectionMatrix({ origin: S.camera.position, facing: S.camera.quaternion });
    XR8.XrController.recenter();
  }
});

// ---------- taps ----------

window.addEventListener('pointerdown', e => {
  if (!S.scene || e.target.closest('#ui')) return;
  if (S.addMode) {
    const p = hitGround(e.clientX, e.clientY);
    if (p) { addApple(p); S.placed = true; }
    return;
  }
  const pc = hitPiece(e.clientX, e.clientY);
  if (!pc) return;
  if (S.delMode) {
    if (pc.apples.length > 1) removeTop(pc); else removePiece(pc);
    if (!S.pieces.length) { S.placed = false; setDel(false); }
    return;
  }
  if (beginPress(pc, 'touch')) S.touchPiece = pc;
});
const letGo = () => { if (S.touchPiece) { release(S.touchPiece); S.touchPiece = null; } };
window.addEventListener('pointerup', letGo);
window.addEventListener('pointercancel', letGo);

// ---------- frame loop (an 8th Wall pipeline module) ----------

let lastT = performance.now(), frameNo = 0;
const appModule = {
  name: 'fork-apple',
  onStart: () => {
    ({ scene: S.scene, camera: S.camera, renderer: S.renderer } = XR8.Threejs.xrScene());
    S.renderer.shadowMap.enabled = true;
    S.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    buildScene();
    S.camera.position.set(0, 3, 0);
    XR8.XrController.updateCameraProjectionMatrix({ origin: S.camera.position, facing: S.camera.quaternion });
    $('intro').classList.add('gone');
    $('ui').classList.add('on');
  },
  onCameraStatusChange: ({ status }) => { if (status === 'failed') showErr('camera failed'); },
  onUpdate: () => {
    if (!S.scene) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    if (S.addMode) {                   // the ring follows the floor just below the middle of the screen
      const r = canvas.getBoundingClientRect();
      const p = hitGround(r.left + r.width / 2, r.top + r.height * 0.62);
      if (p) S.reticle.position.set(p.x, 0.003, p.z);
    }
    if ((frameNo++ & 1) === 0) handStep(now);     // hand tracking every other frame
    drawHand(now);
    stepAll(dt);
    for (const pc of S.pieces) layout(pc);
    if (DEBUG && frameNo % 30 === 0) showDebug();
  },
  onException: showErr,
};

function showDebug() {
  const r = canvas.getBoundingClientRect(), el = $('err');
  el.style.display = 'block';
  el.textContent = `${VERSION} · scan ${scanStatus.ready ? 'y' : 'n ' + scanStatus.error} · pieces ${S.pieces.length} · ` +
    `win ${innerWidth}x${innerHeight} · canvas ${Math.round(r.width)}x${Math.round(r.height)} (${canvas.width}x${canvas.height}) · ` +
    `dpr ${devicePixelRatio} · hand ${hand.landmarks ? 'y' : 'n'}`;
}

// ---------- start ----------

const whenXR = () => new Promise(res => window.XR8 ? res(window.XR8) : window.addEventListener('xrloaded', () => res(window.XR8), { once: true }));

$('go').addEventListener('click', () => {
  const btn = $('go');
  if (btn.classList.contains('busy')) return;
  btn.classList.add('busy');
  initAudio();
  // iOS asks for motion access; it must be requested inside the tap
  const perms = [];
  for (const E of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
    try { if (E && E.requestPermission) perms.push(E.requestPermission()); } catch {}
  }
  Promise.allSettled(perms).then(() => Promise.all([whenXR(), forkReady])).then(([XR8]) => {
    sizeCanvas();
    window.addEventListener('resize', sizeCanvas);
    XR8.XrController.configure({ scale: 'responsive' });
    XR8.addCameraPipelineModules([
      XR8.GlTextureRenderer.pipelineModule(),   // camera feed
      frameGrabModule,                          // copy the feed for hand tracking
      XR8.Threejs.pipelineModule(),             // apples
      XR8.XrController.pipelineModule(),        // floor tracking
      appModule,
    ]);
    XR8.run({ canvas, allowedDevices: XR8.XrConfig.device().ANY, cameraConfig: { direction: XR8.XrConfig.camera().BACK } });
    initHands();
  }).catch(e => { btn.classList.remove('busy'); showErr(e); });
});
