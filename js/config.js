// Every tunable number in one place. Distances are scene units (about 0.4 m each on the
// floor 8th Wall finds); times are seconds.

export const VERSION = 'v1.2';

// apple and fork
export const R = 0.25;                              // apple radius
export const L = 0.95;                              // fork length
export const LEGS = 6;                              // forks under a single apple
export const LEG_ANGLE = 62 * Math.PI / 180;        // fork angle from the floor at rest
export const ATT_R = R * 0.72;                      // where the tines go into the apple: out from its centre
export const ATT_Y = -R * 0.18;                     //   ...and down from its centre
export const Y0 = L * Math.sin(LEG_ANGLE) - ATT_Y;  // apple centre height at rest
export const APPLE_BRIGHT = 1.35;                   // overall lift on the apple skin

// pressing and jumping
export const CMAX = 0.26;                           // deepest press
export const GRAVITY = 22;
export const VMAX = 9.5;                            // take-off speed at a full press
export const SPRING = 420, DAMP = 11;               // wobble after a light press or a landing
export const BOUNCE = 0.32;                         // speed kept on each bounce
export const TOUCH_PRESS_TIME = 0.45;               // holding a finger on an apple presses it fully in this time

// stacks
export const STACK_GAP = 1.5;                       // distance between the two apples a bridge rests on
export const STACK_SPREAD = 0.22;                   // how far each floor apple slides out at a full press
export const EMBED = 0.12;                          // how far an upper fork's handle goes into the apple below
export const MAX_LEVEL = 4;
export const MAX_PIECES = 20;                       // separate things on the floor
export const MAX_APPLES = 32;                       // apples in total (a 4-level pyramid is 30)
