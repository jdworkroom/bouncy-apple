// Pressing, take-off, flight and landing. No physics engine: the press depth c is a spring, and
// a released press turns into an upward speed.

import { T, S } from './state.js';
import { CMAX, GRAVITY, VMAX, SPRING, DAMP, BOUNCE, TOUCH_PRESS_TIME } from './config.js';
import { pop, thud } from './audio.js';

export function beginPress(pc, src, extra) {
  if (pc.mode !== 'ground' || pc.press) return false;
  pc.press = Object.assign({ src, t0: performance.now(), maxC: 0, lost: 0 }, extra);
  return true;
}

// Let go: a press deeper than a fifth launches the piece; a shallow one just wobbles back.
export function release(pc) {
  if (!pc || !pc.press) return;
  if (S.handPiece === pc) S.handPiece = null;
  pc.press = null;
  const k = Math.min(1, Math.max(0, pc.c) / CMAX);
  if (k <= 0.2) return;
  const n = pc.apples.length;                     // bigger pieces jump lower and turn less
  const turn = n === 1 ? 1 : Math.max(0.15, 0.5 - 0.04 * n);
  pc.mode = 'air';
  pc.V = VMAX * k * Math.max(0.6, 1 - 0.04 * (n - 1));
  pc.spin = (Math.random() < 0.5 ? -1 : 1) * (1 + 3.5 * k * Math.random() + k) * turn;
  pc.tiltAxis.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
  pc.tiltAmp = (0.06 + 0.25 * k * Math.random()) * turn; pc.tiltT = 0;
  pc.c = 0; pc.cv = 0;
  pop(k);
}

const qYaw = new T.Quaternion(), qTilt = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);

function step(pc, dt) {
  if (pc.mode === 'ground') {
    if (pc.press) {
      if (pc.press.src === 'touch') pc.cTarget = Math.min(1, (performance.now() - pc.press.t0) / 1000 / TOUCH_PRESS_TIME) * CMAX;
      pc.c += (pc.cTarget - pc.c) * Math.min(1, dt * 16); pc.cv = 0;
    } else {
      pc.cv += (-SPRING * pc.c - DAMP * pc.cv) * dt;
      pc.c = Math.max(-0.04, Math.min(CMAX, pc.c + pc.cv * dt));
    }
    pc.spin *= Math.exp(-dt * 4);
    pc.tiltAmp *= Math.exp(-dt * 10);
    pc.H = 0;
  } else {
    pc.V -= GRAVITY * dt; pc.H += pc.V * dt;
    pc.tiltT += dt;
    if (pc.H <= 0 && pc.V < 0) {                  // landing: bounce, or settle with a little squash
      const vin = -pc.V;
      thud(vin);
      if (vin * BOUNCE > 1.6) { pc.V = vin * BOUNCE; pc.H = 0; pc.spin *= 0.6; pc.tiltAmp *= 0.5; }
      else { pc.mode = 'ground'; pc.H = 0; pc.V = 0; pc.c = 0; pc.cv = vin * 0.09; }
    }
  }
  pc.yaw += pc.spin * dt;
  pc.tilt = pc.tiltAmp * Math.sin(pc.tiltT * 7);
  qYaw.setFromAxisAngle(UP, pc.yaw); qTilt.setFromAxisAngle(pc.tiltAxis, pc.tilt);
  pc.g.quaternion.copy(qTilt).multiply(qYaw);
  pc.g.position.y = pc.H;
}

const _c = new T.Vector3();
export function stepAll(dt, substeps = 4) {
  if (!S.pieces.length) return;
  for (let i = 0; i < substeps; i++) for (const pc of S.pieces) step(pc, dt / substeps);
  // keep the shadow-casting light over the middle of everything
  _c.set(0, 0, 0);
  for (const pc of S.pieces) _c.add(pc.g.position);
  _c.multiplyScalar(1 / S.pieces.length).setY(0);
  S.light.position.set(_c.x + 1.2, 5, _c.z + 0.8);
  S.light.target.position.copy(_c);
}
