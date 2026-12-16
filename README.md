# bouncy-apple 🍎

An AR toy for the phone: fork-legged apples stand on your real floor. Press one down with your palm, let go, and it springs into the air.

Inspired by the viral "apple on plastic forks" trick — push the apple down and the forks' spring sends it flying.

**Play:** open https://jdworkroom.github.io/bouncy-apple/ in Safari (iPhone) or Chrome (Android), tap the apple, and allow camera and motion access.

## How to play
- **Apple+** — turn it on, then tap the floor to place apples. Tap it again to stop.
- **Stack** — tap between two pieces of the same height to bridge them with an apple on top (its two forks stick into the apples below). Tap the middle of four single apples for a 4+1 pyramid. Up to three levels; a stack jumps as one.
- **Press** — push an apple down with your palm (or hold a finger on it) and let go. The deeper the press, the higher the jump.
- **Trash** — tap apples to remove them, top first.
- **Reset** — clears everything and finds the floor again (use it if apples look the wrong size).

Tip: start with the phone about 1 m above a textured floor and move it slowly side to side.

## How it works
- **Floor tracking** — [8th Wall](https://8thwall.org) engine (SLAM) finds the floor with the rear camera and motion sensors, in the mobile browser.
- **Hand tracking** — [MediaPipe](https://ai.google.dev/edge/mediapipe) Hand Landmarker finds 21 hand points on the exact camera frame shown on screen. A palm over an apple that moves down or grows (comes closer) presses it.
- **Hand in front** — each frame the hand is cut out of the camera image by matching skin colour sampled from that hand, and drawn over the apples.
- **3D** — [three.js](https://threejs.org). The apple is a real 3D scan ([Poly Haven](https://polyhaven.com/a/food_apple_01)), tinted in a shader for green apples. The plastic fork was modelled in Blender with Python.
- **Physics** — a hand-written spring: pressing splays the forks and stores energy, letting go launches the piece, gravity and bounces bring it down.

## Files
| file | what it does |
|---|---|
| `index.html`, `style.css` | page and buttons |
| `js/main.js` | start-up, buttons, taps, frame loop |
| `js/config.js` | every tunable number (sizes, jump height, spread…) |
| `js/state.js` | shared state and page elements |
| `js/pieces.js` | apples and stacks: adding, joining, removing, pose for a press |
| `js/physics.js` | press, take-off, flight, landing |
| `js/apple.js` | scanned apple loader and tint; painted stand-in apple |
| `js/fork.js` | fork mesh, colours, flex |
| `js/hands.js` | hand tracking, palm press, hand cut-out |
| `js/scene.js` | lights, floor, ring, canvas size, screen/world helpers |
| `js/audio.js` | pop and thud sounds |
| `assets/fork.json` | fork mesh used by the page |
| `model/` | Blender fork (`fork.blend`, `fork.glb`) and the script that builds it |

Runs as a static site (GitHub Pages); it needs HTTPS for the camera.

## Authors
- **Jade (Jieun) Lee** ([@jdworkroom](https://github.com/jdworkroom)) — idea, design and direction
- Built together with Claude (Anthropic)

## Credits
- [three.js](https://github.com/mrdoob/three.js) — MIT
- [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (Hand Landmarker) — Apache-2.0
- [Food Apple 01](https://polyhaven.com/a/food_apple_01) by Poly Haven — CC0 (loaded at runtime)
- [8th Wall Engine Binary](https://github.com/8thwall/engine) — limited-use binary license; see its license and attribution guidelines

---

### 한국어 소개
바닥에 포크 다리로 선 사과를 손바닥으로 꾹 눌렀다 떼면, 포크의 탄성으로 사과가 튀어 오르는 AR 장난감이에요. SNS에서 유행한 "포크 꽂은 사과 놀이"에서 시작했어요. 사과는 3단까지 쌓을 수 있고, 쌓인 탑은 한 덩어리로 뛰어올라요.

만든 사람: 이지은 (Jade Lee, @jdworkroom) · Claude와 함께 바이브코딩
