// A piece is one thing that jumps: a single apple, or apples joined into a stack.
// Level-1 apples stand on the floor on their own forks; a higher apple has one fork for each apple
// it rests on, with the fork's handle stuck into that apple. In a square pyramid a lower apple can
// carry several apples above it.
//
//   piece = { g, apples, top, mode, H, V, c, cv, cTarget, press, yaw, spin, tilt... }
//   apple = { g, apple (the fruit group), body, v, scanned, geo, forks, level, supports,
//             p0 (rest spot on the floor, floor apples only), pos, ay (centre height) }

import { T, S, rand } from './state.js';
import { R, L, Y0, ATT_R, ATT_Y, CMAX, LEGS, STACK_GAP, STACK_SPREAD, EMBED, MAX_LEVEL, MAX_PIECES, MAX_APPLES } from './config.js';
import { canvas } from './state.js';
import { hitGround, screenOf, screenRadius } from './scene.js';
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

// ---------- where things are ----------

const UP = new T.Vector3(0, 1, 0);
// Where an apple of a standing piece sits at rest, on the floor plane, in world space.
function restWorld(u, pc) {
  if (u.level === 1) return u.p0.clone().applyAxisAngle(UP, pc.yaw).add(pc.g.position).setY(0);
  const p = new T.Vector3();
  for (const s of u.supports) p.add(restWorld(s, pc));
  return p.multiplyScalar(1 / u.supports.length).setY(0);
}
const floorCount = pc => pc.apples.filter(u => u.level === 1).length;
const isSingle = pc => pc.apples.length === 1;
const _wp = new T.Vector3();
const appleScreen = u => { u.apple.getWorldPosition(_wp); return { ...screenOf(_wp), r: screenRadius(_wp, R) }; };

// ---------- adding ----------
// A tap in add mode, in order:
//  1. between four apples of the same height -> an apple on top of them, with 4 forks. Free single
//     apples snap into the square; apples already in a stack stay put. Pieces involved merge.
//     Repeat on the new apples to grow a square pyramid (up to MAX_LEVEL).
//  2. between the tops of two pieces of the same height -> a bridge over them (2 forks). Small
//     pieces are laid out afresh; bigger stacks keep their shape and slide together.
//  3. on or right next to an apple -> nothing (the floor behind it is far away).
//  4. anywhere else on the floor -> a new single apple.
// "Between" is judged on screen, around the apples themselves, not on the floor behind them.

const SIDE = STACK_GAP / Math.SQRT2;    // side of the square under a 4-fork apple
const HALF = STACK_GAP / 2;             // centre to corner

function fitSquare(group) {
  const fixed = group.filter(e => !isSingle(e.pc)), free = group.filter(e => isSingle(e.pc));
  const centroid = group.reduce((s, e) => s.add(e.w), new T.Vector3()).multiplyScalar(1 / group.length);
  let corners;
  if (fixed.length === 0) {                                    // all free: square around the middle
    const ang = e => Math.atan2(e.w.z - centroid.z, e.w.x - centroid.x);
    const a0 = ang(group[0]);
    corners = [0, 1, 2, 3].map(i => centroid.clone().add(new T.Vector3(Math.cos(a0 + i * Math.PI / 2) * HALF, 0, Math.sin(a0 + i * Math.PI / 2) * HALF)));
  } else if (fixed.length === 1) {                             // one corner fixed, square opens toward the others
    const F = fixed[0].w, dir = centroid.clone().sub(F).setY(0);
    if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0);
    dir.normalize();
    const M = F.clone().addScaledVector(dir, HALF), perp = new T.Vector3(-dir.z, 0, dir.x).multiplyScalar(HALF);
    corners = [F.clone(), M.clone().add(perp), M.clone().multiplyScalar(2).sub(F), M.clone().sub(perp)];
  } else {                                                     // two or more fixed: they set the square
    const [A, B] = [fixed[0].w, fixed[1].w], d = A.distanceTo(B);
    const along = B.clone().sub(A).normalize(), perp = new T.Vector3(-along.z, 0, along.x);
    if (Math.abs(d - SIDE) < 0.25) {                           // an edge: build on the side the others are
      const rest = group.filter(e => e !== fixed[0] && e !== fixed[1]);
      const rc = rest.reduce((s, e) => s.add(e.w), new T.Vector3()).multiplyScalar(1 / rest.length);
      if (rc.clone().sub(A).dot(perp) < 0) perp.negate();
      corners = [A.clone(), B.clone(), B.clone().addScaledVector(perp, SIDE), A.clone().addScaledVector(perp, SIDE)];
    } else if (Math.abs(d - 2 * HALF) < 0.3) {                 // a diagonal
      const M = A.clone().add(B).multiplyScalar(0.5);
      corners = [A.clone(), M.clone().addScaledVector(perp, HALF), B.clone(), M.clone().addScaledVector(perp, -HALF)];
    } else return null;
  }
  // the four must look like a square already: evenly around the middle, at similar distances
  const ang = group.map(e => Math.atan2(e.w.z - centroid.z, e.w.x - centroid.x)).sort((x, y) => x - y);
  const gaps = ang.map((t, i) => (i < 3 ? ang[i + 1] : ang[0] + Math.PI * 2) - t);
  const dist = group.map(e => e.w.distanceTo(centroid));
  if (gaps.some(g => Math.abs(g - Math.PI / 2) > 0.6) || Math.max(...dist) > 1.8 * Math.min(...dist) + 0.1) return null;
  const assign = new Map(), used = new Set();
  const take = (e, tol) => {
    let bi = -1, bd = Infinity;
    corners.forEach((c, i) => { if (!used.has(i)) { const dd = c.distanceTo(e.w); if (dd < bd) { bd = dd; bi = i; } } });
    if (bi < 0 || bd > tol) return false;
    used.add(bi); assign.set(e, corners[bi]); return true;
  };
  for (const e of fixed) if (!take(e, 0.3)) return null;       // stacked apples must already be in place
  for (const e of free) if (!take(e, 0.9)) return null;        // single apples slide a little into place
  return { assign, center: corners.reduce((s, c) => s.add(c), new T.Vector3()).multiplyScalar(0.25) };
}

function joinSquare(group, fit, level) {
  const pieces = [...new Set(group.map(e => e.pc))];
  const yaw = 0;                                               // the merged piece is world-aligned
  const moved = new Map(group.filter(e => isSingle(e.pc)).map(e => [e.u, fit.assign.get(e)]));
  const all = [];
  for (const pc of pieces) {
    for (const u of pc.apples) {
      if (u.level === 1) {
        const w = moved.get(u) || restWorld(u, pc);
        u.p0.copy(w).sub(fit.center).setY(0);
        u.g.rotation.y += pc.yaw - yaw;
        if (moved.has(u)) setForks(u, legAngles(4));           // pyramid floor apples stand on 4 forks
      }
    }
    all.push(...pc.apples);
  }
  for (const pc of pieces) detach(pc);
  const top = newApple([0, 1, 2, 3].map(i => i * Math.PI / 2), randomForkMat());
  top.level = level + 1; top.supports = group.map(e => e.u);
  return newPiece([...all, top], fit.center, yaw);
}

// The old bridge: two small pieces (single, 2+1, 4+1) side by side, joined by an apple on their tops.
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
    });
    apples.push(...pc.apples); supports.push(pc.top);
  });
  const top = newApple(slots, randomForkMat());   // one fork toward each part below
  top.level = level + 1; top.supports = supports;
  return newPiece([...apples, top], center, yaw);
}

// Any other two standing pieces of the same height: keep each as it is, slide them so their tops
// are a fork's reach apart, and lay an apple across their tops. A plain way to add one more level.
const RIGID_GAP = 2.35;                 // top-to-top distance for this kind of bridge (forks nearly flat)
function joinRigid(a, b) {
  const dir = b.w.clone().sub(a.w).setY(0), d = dir.length();
  if (d < 1e-4) dir.set(1, 0, 0); else dir.multiplyScalar(1 / d);
  const want = Math.min(RIGID_GAP, Math.max(STACK_GAP, d));
  const center = a.w.clone().add(b.w).multiplyScalar(0.5);
  const all = [];
  for (const [e, sign] of [[a, -1], [b, 1]]) {
    const shift = dir.clone().multiplyScalar(sign * (want - d) / 2);
    for (const u of e.pc.apples) if (u.level === 1) {
      u.p0.copy(restWorld(u, e.pc)).add(shift).sub(center).setY(0);
      u.g.rotation.y += e.pc.yaw;
    }
    all.push(...e.pc.apples);
  }
  detach(a.pc); detach(b.pc);
  const top = newApple([Math.PI, 0], randomForkMat());
  top.level = a.u.level + 1; top.supports = [a.u, b.u];
  return newPiece([...all, top], center, 0);
}

function combos(arr, k, start = 0, pick = [], out = []) {
  if (pick.length === k) { out.push(pick.slice()); return out; }
  for (let i = start; i < arr.length; i++) { pick.push(arr[i]); combos(arr, k, i + 1, pick, out); pick.pop(); }
  return out;
}
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

// Returns what a tap at canvas point (tx, ty) would build, or null.
function findJoin(tx, ty) {
  const standing = S.pieces.filter(pc => pc.mode === 'ground' && !pc.press);
  const entries = [];
  for (const pc of standing) for (const u of pc.apples) {
    if (u.level >= MAX_LEVEL) continue;
    const s = appleScreen(u);
    if (!s.front) continue;
    entries.push({ u, pc, s, w: restWorld(u, pc), d: Math.hypot(s.x - tx, s.y - ty) });
  }
  let best = null;
  const consider = (score, make) => { if (!best || score < best.score) best = { score, make }; };
  const near = (grp, reach) => {                 // tap close to the group's middle, on screen
    const cx = grp.reduce((s, e) => s + e.s.x, 0) / grp.length, cy = grp.reduce((s, e) => s + e.s.y, 0) / grp.length;
    const r = grp.reduce((s, e) => s + e.s.r, 0) / grp.length;
    const d = Math.hypot(cx - tx, cy - ty);
    return d < Math.max(44, reach * r) ? d / Math.max(1, r) : null;
  };
  // 1. squares of four
  for (let level = 1; level < MAX_LEVEL; level++) {
    const pool = entries.filter(e => e.u.level === level).sort((a, b) => a.d - b.d).slice(0, 6);
    if (pool.length < 4) continue;
    for (const grp of combos(pool, 4)) {
      const score = near(grp, 2.4);
      if (score === null) continue;
      const pcs = new Set(grp.map(e => e.pc));
      const already = [...pcs].some(pc => pc.apples.some(x => x.level === level + 1 && sameSet(x.supports, grp.map(e => e.u))));
      if (already) continue;
      const fit = fitSquare(grp);
      if (fit) consider(score, () => joinSquare(grp, fit, level));
    }
  }
  if (best) return best;                       // a square near the tap always wins over a bridge
  // 2. bridges between the tops of two small pieces
  const small = entries.filter(e => e.u === e.pc.top && e.pc.top.level <= 2 && [1, 2, 4].includes(floorCount(e.pc)));
  for (const [a, b] of combos(small.sort((x, y) => x.d - y.d).slice(0, 6), 2)) {
    if (a.u.level !== b.u.level || a.pc === b.pc) continue;
    if (a.w.distanceTo(b.w) > (a.u.level === 1 ? 3.2 : 4.5)) continue;
    const score = near([a, b], 1.8);
    if (score === null) continue;
    const center = a.w.clone().add(b.w).multiplyScalar(0.5);
    const at = new Map([[a.pc, a.w], [b.pc, b.w]]);
    consider(score, () => joinWithTop({ parts: [a.pc, b.pc], center, at }));
  }
  // 3. bridges between the tops of any other pieces (bigger stacks)
  const tops = entries.filter(e => e.u === e.pc.top && e.u.level > 1).sort((x, y) => x.d - y.d).slice(0, 6);
  for (const [a, b] of combos(tops, 2)) {
    if (a.u.level !== b.u.level || a.pc === b.pc) continue;
    if (small.includes(a) && small.includes(b)) continue;          // handled above
    if (a.w.distanceTo(b.w) > 7.0) continue;                      // they slide together
    const score = near([a, b], 1.8);
    if (score !== null) consider(score, () => joinRigid(a, b));
  }
  return best;
}

function makeRoom() {
  if (S.pieces.length >= MAX_PIECES) removePiece(S.pieces[0]);
  while (S.pieces.length && S.pieces.reduce((s, pc) => s + pc.apples.length, 0) >= MAX_APPLES) removePiece(S.pieces[0]);
}

// Add mode tap at page coordinates. Returns true if something was added.
export function addAt(px, py) {
  const rect = canvas.getBoundingClientRect(), tx = px - rect.left, ty = py - rect.top;
  const join = findJoin(tx, ty);
  if (join) { makeRoom(); join.make(); return true; }
  // on or right next to an apple: don't drop a new one on the floor far behind it
  for (const pc of S.pieces) for (const u of pc.apples) {
    const s = appleScreen(u);
    if (s.front && Math.hypot(s.x - tx, s.y - ty) < s.r * 1.3) return false;
  }
  const p = hitGround(px, py);
  if (!p) return false;
  makeRoom();
  newPiece([newApple(legAngles(), randomForkMat())], new T.Vector3(p.x, 0, p.z), rand(0, Math.PI * 2));
  return true;
}

// ---------- removing ----------

// Take off the highest apple (the one nearest the tap if there are several); whatever is left
// splits into the groups that still hold together, each standing on its own.
export function removeTop(pc, px, py) {
  const maxLevel = Math.max(...pc.apples.map(u => u.level));
  let top = pc.apples.find(u => u.level === maxLevel);
  if (px !== undefined) {
    const rect = canvas.getBoundingClientRect();
    let bd = Infinity;
    for (const u of pc.apples) if (u.level === maxLevel) {
      const s = appleScreen(u), d = Math.hypot(s.x - (px - rect.left), s.y - (py - rect.top));
      if (d < bd) { bd = d; top = u; }
    }
  }
  pc.c = 0; layout(pc);
  const rest = new Map(pc.apples.map(u => [u, restWorld(u, pc)]));
  detach(pc);
  disposeAppleNode(top);
  const left = pc.apples.filter(u => u !== top);
  // connected groups, following the forks both ways
  const links = new Map(left.map(u => [u, new Set()]));
  for (const u of left) for (const s of u.supports) if (links.has(s)) { links.get(u).add(s); links.get(s).add(u); }
  const seen = new Set();
  for (const start of left) {
    if (seen.has(start)) continue;
    const group = [], stack = [start];
    seen.add(start);
    while (stack.length) { const u = stack.pop(); group.push(u); for (const v of links.get(u)) if (!seen.has(v)) { seen.add(v); stack.push(v); } }
    const floor = group.filter(u => u.level === 1);
    const centre = floor.reduce((s, u) => s.add(rest.get(u)), new T.Vector3()).multiplyScalar(1 / floor.length);
    for (const u of floor) u.p0.copy(rest.get(u)).sub(centre).applyAxisAngle(UP, -pc.yaw).setY(0);
    if (group.length === 1 && group[0].forks.length !== LEGS) setForks(group[0], legAngles());   // a lone apple gets its 6 legs back
    newPiece(group, centre, pc.yaw);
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
