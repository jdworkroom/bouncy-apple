// The plastic fork: a mesh modelled in Blender (model/make_fork.py), stored in assets/fork.json.
// Local axes: x runs from the tine tips (0) to the handle end (L), y is up.

import { T, rand } from './state.js';
import { L, LEGS } from './config.js';

let forkGeo = null;

export async function loadFork() {
  const d = await (await fetch('assets/fork.json')).json();
  const buf = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0)).buffer;
  forkGeo = new T.BufferGeometry();
  forkGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(buf(d.p)), 3));
  forkGeo.setIndex(new T.BufferAttribute(new Uint16Array(buf(d.i)), 1));
  forkGeo.computeVertexNormals();
  forkGeo.userData.rest = Float32Array.from(forkGeo.attributes.position.array);
}

const FORK_MATS = [
  new T.MeshPhysicalMaterial({ color: 0xf6f6f2, roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.4 }),   // white
  new T.MeshPhysicalMaterial({ color: 0x141414, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.3 }),   // black
];
export const randomForkMat = () => FORK_MATS[(Math.random() * FORK_MATS.length) | 0];

// Every apple gets its own copy of the fork geometry so its forks can flex on their own.
export function newForkGeo() { return forkGeo.clone(); }

// Bow the fork upward by b at its middle (cached: skipped if b hasn't changed).
export function bendForks(apple, b) {
  const key = b.toFixed(4);
  if (key === apple.lastBend) return;
  apple.lastBend = key;
  const rest = forkGeo.userData.rest, p = apple.geo.attributes.position.array;
  for (let i = 0; i < p.length; i += 3) p[i + 1] = rest[i + 1] + b * Math.sin(Math.PI * Math.min(1, Math.max(0, rest[i] / L)));
  apple.geo.attributes.position.needsUpdate = true;
  apple.geo.computeVertexNormals();
}

// Put forks on an apple, one per angle (radians around the apple, in its own frame).
// Replaces any it already has, keeping their colour.
export function setForks(apple, angles, mat = apple.forks[0] && apple.forks[0].mesh.material) {
  for (const f of apple.forks) apple.g.remove(f.yawG);
  apple.forks = angles.map(phi => {
    const yawG = new T.Group(), pivot = new T.Group(), mesh = new T.Mesh(apple.geo, mat);
    mesh.castShadow = true;
    pivot.add(mesh); yawG.add(pivot);
    yawG.rotation.y = -phi;           // local +x now points along angle phi
    apple.g.add(yawG);
    return { yawG, pivot, mesh, phi };
  });
}

export const legAngles = (n = LEGS) => Array.from({ length: n }, (_, i) => i / n * Math.PI * 2 + (n === LEGS ? rand(-0.12, 0.12) : Math.PI / 4 + rand(-0.1, 0.1)));
