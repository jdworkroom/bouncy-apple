// Two small synthesized sounds: a pop on take-off and a thud on landing.

let ctx = null;

export function initAudio() {          // must run inside a tap
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch {}
}

function tone(type, f0, f1, sweep, peak, length) {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + length + 0.02);
}

export const pop = k => tone('triangle', 180 + 120 * k, 700 + 500 * k, 0.09, 0.35, 0.18);
export const thud = speed => tone('sine', 140, 60, 0.12, Math.min(0.4, 0.08 + speed * 0.05), 0.15);
