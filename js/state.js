// Shared state and the few page elements every module touches.

export const T = window.THREE;
export const $ = id => document.getElementById(id);
export const rand = (a, b) => a + Math.random() * (b - a);

export const canvas = $('camerafeed');   // 8th Wall draws the camera and three.js draws the scene here
export const handCanvas = $('handfx');   // the cut-out hand, drawn over the scene

export const S = {
  scene: null, camera: null, renderer: null,
  light: null, ground: null, reticle: null,
  pieces: [],          // everything standing on the floor; see pieces.js
  placed: false,       // at least one apple is out
  addMode: false,      // tapping the floor adds an apple
  delMode: false,      // tapping an apple removes it (top first)
  handPiece: null,     // the piece the hand is pressing
  touchPiece: null,    // the piece a finger is pressing
};

export function showErr(e) {
  const el = $('err');
  el.textContent = String((e && e.message) || e);
  el.style.display = 'block';
  console.error(e);
}
