// A piece is one thing that jumps: a single apple, or apples joined into a stack.
// Its apples form a small tree. Level-1 apples stand on the floor on their own forks; a higher
// apple has one fork for each apple it rests on, with the fork's handle stuck into that apple.
//
//   piece = { g, apples, top, mode, H, V, c, cv, cTarget, press, yaw, spin, tilt... }
//   apple = { g, apple (the fruit group), body, v, scanned, geo, forks, level, supports,
//             p0 (rest spot on the floor, floor apples only), pos, ay (centre height) }

import { T, S, rand } from './state.js';
import { L, Y0, ATT_R, ATT_Y, CMAX, LEGS, STACK_GAP, STACK_SPREAD, EMBED, MAX_LEVEL, MAX_PIECES, MAX_APPLES } from './config.js';
import { makeApple, disposeApple } from './apple.js';
import { newForkGeo, setForks, bendForks, legAngles, randomForkMat } from './fork.js';

const SQUARE = [1, 3, 5, 7].map(i => i * Math.PI / 4);
const slotAt = (angle, r = STACK_GAP / 2) => new T.Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r);

function newApple(forkAngles, forkMat) {
  const a = makeApple();
  const u = {
    g: new T.Group(), apple: a.g, body: a.body, v: a.v, scanned: a.scanned,
    geo: newForkGeo(), forks: [], lastBend: '',
    level: 1, supports: [], p0: new T.Vector3(), pos: new T.Vector3(), ay: 0,
  };
  u.g.add(u.apple);
  setForks(u, forkAngles, forkMat);
  return u;
}
function disposeAppleNode(u) { u.geo.dispose(); disposeApple(u.body); }

function newPiece(apples, pos, yaw) {
  const pc = {
    g: new T.Group(), apples, top: apples.reduce((m, n) => n.level > m.level ? n : m, apples[0]),
    mode: 'ground', H: 0, V: 0, c: 0, cv: 0, cTarget: 0, press: null,
    yaw, spin: 0, tilt: 0, tiltAmp: 0, tiltT: 0, tiltAxis: new T.Vector3(1, 0, 0),
  };
  for (const u of apples) { pc.g.add(u.g); u.lastBend = ''; }
  pc.g.position.copy(pos);
  pc.g.quaternion.setFromAxisAngle(new T.Vector3(0, 1, 0), yaw);
  S.scene.add(pc.g); S.pieces.push(pc);
  layout(pc);
  return pc;
}
function detach(pc) {                       // take a piece out of the scene, leaving its apples free
  S.scene.remove(pc.g);
  S.pieces.splice(S.pieces.indexOf(pc), 1);
  if (S.handPiece === pc) S.handPiece = null;
  if (S.touchPiece === pc) S.touchPiece = null;
  for (const u of pc.apples) pc.g.remove(u.g);
}
const topOnFloor = pc => { pc.g.updateMatrixWorld(true); return pc.g.localToWorld(pc.top.pos.clone()).setY(0); };

// ---------- adding ----------

// Which standing pieces would a tap at `here` join?  The middle of four single apples makes a
// 4+1 pyramid; the middle of two pieces of the same height makes a bridge over them.
function findGroup(here, pieces) {
  const at = new Map(pieces.map(pc => [pc, topOnFloor(pc)]));
  const byDist = [...pieces].sort((a, b) => at.get(a).distanceTo(here) - at.get(b).distanceTo(here));
  const singles = byDist.filter(pc => pc.top.level === 1);
  if (singles.length >= 4) {
    const four = singles.slice(0, 4);
    const c = four.reduce((s, pc) => s.add(at.get(pc)), new T.Vector3()).multiplyScalar(0.25);
    if (c.distanceTo(here) < 1.0 && four.every(pc => at.get(pc).distanceTo(here) < 2.8)) return { parts: four, center: c, at };
  }
  let best = null, bestD = Infinity;
  for (let i = 0; i < byDist.length; i++) for (let j = i + 1; j < byDist.length; j++) {
    const a = byDist[i], b = byDist[j];
    if (a.top.level !== b.top.level) continue;
    if (at.get(a).distanceTo(at.get(b)) > (a.top.level === 1 ? 3.2 : 4.5)) continue;
    const mid = at.get(a).clone().add(at.get(b)).multiplyScalar(0.5);
    const d = mid.distanceTo(here);
    if (d < 0.9 && d < bestD) { bestD = d; best = { parts: [a, b], center: mid, at }; }
  }
  return best;
}

function joinWithTop({ parts, center, at }) {
  const n = parts.length, level = parts[0].top.level;
  const angle = pc => Math.atan2(at.get(pc).z - center.z, at.get(pc).x - center.x);
  parts.sort((a, b) => angle(a) - angle(b));
  const slots = n === 2 ? [Math.PI, 0] : SQUARE;
  const yaw = slots[0] - angle(parts[0]);       // world angle = local angle - yaw
  const apples = [], supports = [];
  parts.forEach((pc, i) => {
    detach(pc);
    // lay each part out again in the new frame: a single apple sits on its slot; a stack is
    // turned so its floor apples run across the new bridge, centred on its slot
    const floor = pc.apples.filter(u => u.level === 1);
    const offsets = floor.length === 1 ? [new T.Vector3()]
      : floor.length === 2 ? [new T.Vector3(0, 0, -STACK_GAP / 2), new T.Vector3(0, 0, STACK_GAP / 2)]
      : SQUARE.map(t => slotAt(t));
    floor.forEach((u, j) => {
      u.p0.copy(slotAt(slots[i])).add(offsets[j]);
      u.g.rotation.y += pc.yaw - yaw;
      if (n === 4 && level === 1) setForks(u, legAngles(4));      // pyramid floor apples stand on 4 forks
    });
    apples.push(...pc.apples); supports.push(pc.top);
  });
  const top = newApple(slots, randomForkMat());   // one fork toward each part below
  top.level = level + 1; top.supports = supports;
  return newPiece([...apples, top], center, yaw);
}

export function addApple(p) {
  if (S.pieces.length >= MAX_PIECES) removePiece(S.pieces[0]);
  while (S.pieces.reduce((s, pc) => s + pc.apples.length, 0) >= MAX_APPLES) removePiece(S.pieces[0]);
  const here = new T.Vector3(p.x, 0, p.z);
  const standing = S.pieces.filter(pc => pc.mode === 'ground' && !pc.press && pc.top.level < MAX_LEVEL);
  const group = findGroup(here, standing);
  if (group) return joinWithTop(group);
  return newPiece([newApple(legAngles(), randomForkMat())], here, rand(0, Math.PI * 2));
}

// ---------- removing ----------

const below = (u, out = []) => { out.push(u); for (const s of u.supports) if (!out.includes(s)) below(s, out); return out; };
const restCentre = u => {                       // centre of the floor apples under u, at rest
  const floor = below(u).filter(x => x.level === 1);
  return floor.reduce((s, x) => s.add(x.p0), new T.Vector3()).multiplyScalar(1 / floor.length);
};

// Take the top apple off; each part it rested on stands on its own again.
export function removeTop(pc) {
  const top = pc.top;
  pc.c = 0; layout(pc);
  pc.g.updateMatrixWorld(true);
  const parts = top.supports.map(s => ({ s, apples: below(s), at: pc.g.localToWorld(restCentre(s)).setY(0) }));
  detach(pc);
  disposeAppleNode(top);
  for (const { s, apples, at } of parts) {
    const c = restCentre(s);
    for (const u of apples) if (u.level === 1) u.p0.sub(c);
    if (s.level === 1 && s.forks.length !== LEGS) setForks(s, legAngles());   // a lone apple gets its 6 legs back
    newPiece(apples, at, pc.yaw);
  }
}

export function removePiece(pc) {
  detach(pc);
  for (const u of pc.apples) disposeAppleNode(u);
}

export function removeAll() { while (S.pieces.length) removePiece(S.pieces[0]); }

// The scanned apple arrived: swap it in for every painted one.
export function upgradeApples() {
  for (const pc of S.pieces) {
    for (const u of pc.apples) {
      if (u.scanned) continue;
      disposeApple(u.body);
      u.g.remove(u.apple);
      const a = makeApple(u.v);
      u.apple = a.g; u.body = a.body; u.scanned = a.scanned;
      u.g.add(u.apple);
    }
    layout(pc);
  }
}

// ---------- pose ----------

const _ctr = new T.Vector3(), _d = new T.Vector3();

// Place every apple and fork of a piece for its current press depth c.
// Pressing pushes the floor apples outward; their legs keep their length and splay. The forks
// above keep their length too, so they open out and the apples above drop.
export function layout(pc) {
  const k = Math.max(0, pc.c) / CMAX;
  const y = Y0 - pc.c;
  const legTop = y + ATT_Y;
  const legAngle = Math.asin(Math.min(1, Math.max(0.02, legTop - 0.006) / L));

  const floor = pc.apples.filter(u => u.level === 1);
  _ctr.set(0, 0, 0); for (const u of floor) _ctr.add(u.p0); _ctr.multiplyScalar(1 / floor.length);
  for (const u of floor) {
    u.pos.copy(u.p0);
    if (floor.length > 1) {
      _d.copy(u.p0).sub(_ctr).setY(0);
      if (_d.lengthSq() > 1e-6) u.pos.addScaledVector(_d.normalize(), STACK_SPREAD * k);
    }
    u.ay = y;
    u.g.position.set(u.pos.x, 0, u.pos.z);
    u.apple.position.y = y;
    for (const f of u.forks) {
      f.yawG.position.set(Math.cos(f.phi) * ATT_R, legTop, Math.sin(f.phi) * ATT_R);
      f.pivot.rotation.z = -legAngle;
    }
    bendForks(u, 0.025 * k);
  }

  const upper = pc.apples.filter(u => u.level > 1).sort((a, b) => a.level - b.level);
  for (const u of upper) {
    u.pos.set(0, 0, 0);
    for (const s of u.supports) u.pos.add(s.pos);
    u.pos.multiplyScalar(1 / u.supports.length).setY(0);
    // height where each fork, at full length, reaches into its apple below (averaged)
    let h = 0;
    for (const s of u.supports) {
      const dx = Math.hypot(s.pos.x - u.pos.x, s.pos.z - u.pos.z) - EMBED - ATT_R;
      h += s.ay + EMBED + Math.sqrt(Math.max(0.01, L * L - dx * dx)) - ATT_Y;
    }
    u.ay = h / u.supports.length;
    u.g.position.set(u.pos.x, 0, u.pos.z); u.g.rotation.y = 0;
    u.apple.position.y = u.ay;
    u.supports.forEach((s, i) => {
      const f = u.forks[i], hx = s.pos.x - u.pos.x, hz = s.pos.z - u.pos.z;
      const phi = Math.atan2(hz, hx), dx = Math.hypot(hx, hz) - EMBED - ATT_R;
      f.phi = phi; f.yawG.rotation.y = -phi;
      f.yawG.position.set(Math.cos(phi) * ATT_R, u.ay + ATT_Y, Math.sin(phi) * ATT_R);
      f.pivot.rotation.z = -Math.atan2(u.ay + ATT_Y - (s.ay + EMBED), dx);
    });
    bendForks(u, 0.02 * k);
  }
}
