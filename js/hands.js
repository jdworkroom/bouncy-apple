// Hand tracking (MediaPipe Hand Landmarker) on the exact camera frame shown on screen:
//  - pressing: a palm over an apple that moves down or grows (comes closer) presses it
//  - occlusion: the real hand is cut out of the camera frame and drawn over the apples

import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
import { S, canvas, handCanvas, showErr } from './state.js';
import { CMAX } from './config.js';
import { nearestAppleOnScreen } from './scene.js';
import { beginPress, release } from './physics.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FINGERS = [[0, 1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const BONES = [[0, 5], [0, 17], [5, 17], [0, 9], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20]];

let detector = null;
export const hand = { landmarks: null, seenAt: 0 };

// The camera frame as drawn, copied before the apples are drawn over it (see frameGrabModule).
const frame = document.createElement('canvas'), frameCx = frame.getContext('2d');
let frameReady = false;

export async function initHands() {
  try {
    const files = await FilesetResolver.forVisionTasks(MP);
    const opts = delegate => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numHands: 1,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    try { detector = await HandLandmarker.createFromOptions(files, opts('GPU')); }
    catch { detector = await HandLandmarker.createFromOptions(files, opts('CPU')); }
  } catch (e) { showErr(e); }
}

// 8th Wall pipeline module: runs after the camera feed is drawn and before three.js draws.
export const frameGrabModule = {
  name: 'frame-grab',
  onRender: () => {
    if (!S.placed || !S.scene) return;
    if (frame.width !== handCanvas.width || frame.height !== handCanvas.height) { frame.width = handCanvas.width; frame.height = handCanvas.height; }
    try { frameCx.drawImage(canvas, 0, 0, frame.width, frame.height); frameReady = true; } catch {}
  },
};

// landmarks are fractions of the on-screen frame -> canvas CSS pixels
const toScreen = lm => { const r = canvas.getBoundingClientRect(); return { x: lm.x * r.width, y: lm.y * r.height }; };

// ---------- pressing ----------

export function handStep(now) {
  if (!detector || !frameReady || !S.placed) return;
  let res;
  try { res = detector.detectForVideo(frame, now); } catch { return; }
  const lm = res && res.landmarks && res.landmarks[0];
  hand.landmarks = lm || null;
  if (lm) { hand.seenAt = now; maskDirty = true; }
  const pc = S.handPiece;
  if (!lm) {                                          // hand gone for a few frames: let go
    if (pc && ++pc.press.lost > 4) release(pc);
    return;
  }
  let px = 0, py = 0;
  for (const i of [0, 5, 9, 13, 17]) { const p = toScreen(lm[i]); px += p.x / 5; py += p.y / 5; }
  const w = toScreen(lm[0]), m = toScreen(lm[9]);
  const size = Math.hypot(w.x - m.x, w.y - m.y);    // wrist to middle knuckle: grows as the hand comes closer

  if (!pc) {                                          // start pressing the piece under the palm
    let best = null, bestD = Infinity;
    for (const p of S.pieces) {
      if (p.mode !== 'ground' || p.press) continue;
      const a = nearestAppleOnScreen(p, px, py);
      if (a.front && a.d < a.r * 1.8 + size * 0.3 && a.d < bestD) { bestD = a.d; best = p; }
    }
    if (best && beginPress(best, 'hand', { y0: py, s0: size })) S.handPiece = best;
    return;
  }
  const a = nearestAppleOnScreen(pc, px, py);
  pc.press.lost = 0;
  const depth = Math.max(0, (py - pc.press.y0) / (a.r * 1.2)) + Math.max(0, size / pc.press.s0 - 1) * 1.5;
  pc.cTarget = Math.min(1, depth) * CMAX;
  pc.press.maxC = Math.max(pc.press.maxC, pc.cTarget);
  const away = a.d > a.r * 2.8 + size * 0.4;
  const lifting = pc.press.maxC > CMAX * 0.25 && pc.cTarget < pc.press.maxC * 0.45;
  if (away || lifting) release(pc);
}

// ---------- cut-out ----------
// Rebuilt when new landmarks arrive. The landmarks give a padded area round the hand; inside it each
// pixel is kept or dropped by comparing its colour with skin sampled along the finger bones in this
// very frame, so it adapts to any skin tone and light. A thin core along the bones is always kept,
// and the forearm/sleeve is kept as a band.

const SCALE = 0.35;                                   // processing size, as a fraction of the overlay
const work = document.createElement('canvas'), workCx = work.getContext('2d', { willReadFrequently: true });
const zone = document.createElement('canvas'), zoneCx = zone.getContext('2d', { willReadFrequently: true });
const mask = document.createElement('canvas'), maskCx = mask.getContext('2d');
const handCx = handCanvas.getContext('2d');
let prevAlpha = null, prevBox = '', maskDirty = false, maskOk = false;

const median = arr => { const s = [...arr].sort((a, b) => a - b); return s[s.length >> 1]; };
const chroma = (R, G, B) => [0.5 * R - 0.4187 * G - 0.0813 * B, -0.1687 * R - 0.3313 * G + 0.5 * B];   // YCbCr Cr, Cb

function buildMask() {
  const W = handCanvas.width, H = handCanvas.height;
  const ww = Math.max(8, Math.round(W * SCALE)), wh = Math.max(8, Math.round(H * SCALE));
  if (work.width !== ww || work.height !== wh) { work.width = zone.width = mask.width = ww; work.height = zone.height = mask.height = wh; prevAlpha = null; }
  const r = canvas.getBoundingClientRect(), k = ww / r.width;
  const pts = hand.landmarks.map(p => { const s = toScreen(p); return [s.x * k, s.y * k]; });
  const palm = Math.hypot(pts[0][0] - pts[9][0], pts[0][1] - pts[9][1]);

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = palm * 0.5;
  const rx = Math.max(0, Math.floor(x0 - pad)), ry = Math.max(0, Math.floor(y0 - pad));
  const rw = Math.min(ww, Math.ceil(x1 + pad)) - rx, rh = Math.min(wh, Math.ceil(y1 + pad)) - ry;
  maskCx.clearRect(0, 0, ww, wh);

  if (rw > 2 && rh > 2) {
    // a hand-shaped area at a given stroke width, read back as pixels
    zoneCx.lineCap = zoneCx.lineJoin = 'round';
    const area = (palmW, fingerW, thumbW) => {
      zoneCx.clearRect(rx, ry, rw, rh);
      zoneCx.fillStyle = zoneCx.strokeStyle = '#f00';
      zoneCx.beginPath(); for (const i of [0, 1, 2, 5, 9, 13, 17]) zoneCx.lineTo(pts[i][0], pts[i][1]); zoneCx.closePath();
      zoneCx.fill(); zoneCx.lineWidth = palmW; zoneCx.stroke();
      for (const f of FINGERS) {
        zoneCx.lineWidth = f[0] === 0 ? thumbW : fingerW;
        zoneCx.beginPath(); f.forEach((i, j) => j ? zoneCx.lineTo(pts[i][0], pts[i][1]) : zoneCx.moveTo(pts[i][0], pts[i][1])); zoneCx.stroke();
      }
      return zoneCx.getImageData(rx, ry, rw, rh).data;
    };
    const search = area(palm * 0.45, palm * 0.4, palm * 0.45);
    const inner = area(palm * 0.12, palm * 0.2, palm * 0.24);
    const core = area(palm * 0.06, palm * 0.08, palm * 0.1);
    workCx.drawImage(frame, 0, 0, ww, wh);
    const px = workCx.getImageData(rx, ry, rw, rh).data;

    // skin colour from this frame (median and MAD, so samples that miss the hand don't matter)
    const crs = [], cbs = [];
    for (const [i, j] of BONES) for (const t of [0.3, 0.5, 0.7]) {
      const x = Math.round(pts[i][0] + (pts[j][0] - pts[i][0]) * t) - rx, y = Math.round(pts[i][1] + (pts[j][1] - pts[i][1]) * t) - ry;
      if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
      const o = (y * rw + x) * 4, [cr, cb] = chroma(px[o], px[o + 1], px[o + 2]);
      crs.push(cr); cbs.push(cb);
    }
    if (crs.length >= 4) {
      const mCr = median(crs), mCb = median(cbs);
      const sCr = Math.max(3.5, median(crs.map(v => Math.abs(v - mCr))) * 1.4826);
      const sCb = Math.max(3.5, median(cbs.map(v => Math.abs(v - mCb))) * 1.4826);
      const n = rw * rh, A = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        if (core[o]) { A[i] = 1; continue; }
        if (!search[o]) continue;
        const R = px[o], G = px[o + 1], B = px[o + 2], [cr, cb] = chroma(R, G, B);
        const d = Math.hypot((cr - mCr) / sCr, (cb - mCb) / sCb);
        const deep = inner[o] > 0;                    // well inside the hand: be generous
        const lo = deep ? 4.5 : 2.2, hi = deep ? 7 : 3.6;
        let a = d < lo ? 1 : d > hi ? 0 : 1 - (d - lo) / (hi - lo);
        // pale highlights on skin carry little colour
        if (deep && a < 1 && 0.299 * R + 0.587 * G + 0.114 * B > 150 && Math.abs(cr) + Math.abs(cb) < 22) a = 1;
        A[i] = a;
      }
      for (let y = 1; y < rh - 1; y++) for (let x = 1; x < rw - 1; x++) {   // close pin-holes
        const i = y * rw + x;
        if (A[i] >= 0.5 || !search[i * 4]) continue;
        if (A[i - 1] + A[i + 1] + A[i - rw] + A[i + rw] + A[i - rw - 1] + A[i - rw + 1] + A[i + rw - 1] + A[i + rw + 1] >= 5.5) A[i] = 1;
      }
      const box = `${rx},${ry},${rw},${rh}`, blend = prevAlpha && prevBox === box;
      const out = maskCx.createImageData(rw, rh), od = out.data;
      const next = new Float32Array(n);
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {  // soft edge, light smoothing over time
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= rh) continue;
          for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= rw) continue; s += A[yy * rw + xx]; c++; }
        }
        const i = y * rw + x;
        let a = s / c;
        if (blend) a = a * 0.7 + prevAlpha[i] * 0.3;
        next[i] = a;
        const o = i * 4; od[o] = od[o + 1] = od[o + 2] = 255; od[o + 3] = a * 255;
      }
      prevAlpha = next; prevBox = box;
      maskCx.putImageData(out, rx, ry);
    }
  }
  // forearm / sleeve
  const wx = pts[0][0] - pts[9][0], wy = pts[0][1] - pts[9][1];
  maskCx.strokeStyle = '#fff'; maskCx.lineCap = 'round'; maskCx.lineWidth = palm * 0.62;
  maskCx.beginPath(); maskCx.moveTo(pts[0][0] + wx * 0.25, pts[0][1] + wy * 0.25); maskCx.lineTo(pts[0][0] + wx * 3, pts[0][1] + wy * 3); maskCx.stroke();
  maskOk = true;
}

export function drawHand(now) {
  const W = handCanvas.width, H = handCanvas.height;
  handCx.clearRect(0, 0, W, H);
  if (!hand.landmarks || !frameReady || now - hand.seenAt > 250 || !S.placed) { prevAlpha = null; maskOk = false; return; }
  if (maskDirty || !maskOk) { maskDirty = false; buildMask(); }
  handCx.globalCompositeOperation = 'source-over';
  handCx.drawImage(frame, 0, 0, W, H);
  handCx.globalCompositeOperation = 'destination-in';
  handCx.drawImage(mask, 0, 0, W, H);
  handCx.globalCompositeOperation = 'source-over';
}
