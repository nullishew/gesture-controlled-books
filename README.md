# Gesture Controlled Books

A 3d scene with 3d books controlled by hand gestures.

## Run locally

Requires a web browser, Node.js 20.19+ or 22.12+, npm, and a webcam.
Disclaimer: the project does handtracking with the webcam and as such the accuracy and experience of using handgestures may degrade if the webcam used by your device is lower quality and misses fast movements, experiences lag, or is low-resolution. Similarly, if you device itself lags, gestures will be much harder to use since they track hand positions over multiple frames.

```sh
npm install
npm run dev
```

1. Open the local URL printed in the terminal.
2. Wait for the scene models to load.
3. Click **Start camera** and allow camera access.
4. Wait for hand tracking to load and the status to show **Camera on**.
5. Place your hands in the camera frame to begin tracking.

## Gestures

### Open Book

As if opening a book the size of your phone, start with your palms clapped together and then open your palms outward while keeping them touching.

<https://github.com/user-attachments/assets/5fd8ab84-8271-4c31-86c2-30125bb047c3>

### Close Book

As if closing a book the size of your phone, start with your palms open face up and touching, then rotate your hands to clap them shut.

<https://github.com/user-attachments/assets/2a3b28b3-cbb2-4720-a852-1a80047a4c2f>

### Turn Page

Swipe left from the right page or swipe right from the left page to turn the page in each direction.

<https://github.com/user-attachments/assets/7335a8f2-efe2-460b-a048-d92caf79c6b0>

### Tilt Book

Pinch over the reading book, move up or down, then release.

<https://github.com/user-attachments/assets/3abf95a2-c17b-45e3-8cb0-9e001960a138>

### Select Book

Point at a book on the shelf and then pinch it to switch the book in the reading position.

<https://github.com/user-attachments/assets/c8154fb0-8020-423d-8ca5-9898922ea0af>

## Dependencies

Versions below are from `package-lock.json`.

| Package | Version | Purpose |
| --- | --- | --- |
| `react`, `react-dom` | 19.3.1 | App interface |
| `three` | 0.187.0 | 3D rendering |
| `@react-three/fiber` | 9.8.2 | React integration for Three.js |
| `@mediapipe/tasks-vision` | 1.2.3 | MediaPipe Hand Landmarker |
| `typescript` | 7.0.2 | Type checking |
| `vite` | 8.3.5 | Development server and build |
| `@vitejs/plugin-react` | 6.2.1 | React support for Vite |
| `oxlint` | 1.90.0 | Linting |
| `oxfmt` | 0.75.0 | Formatting |
| `@types/node` | 24.19.2 | Node.js types |
| `@types/react`, `@types/react-dom` | 19.3.0 | React types |
| `@types/three` | 0.187.0 | Three.js types |

## Asset credits

- **Hand model:** [Rigged Lowpoly Hand](https://sketchfab.com/3d-models/rigged-lowpoly-hand-4a4a1ee282394250baba501a0d4ff0fc) by JanoschR, based on [Hand (low poly)](https://sketchfab.com/3d-models/hand-low-poly-d6c802a74a174c8c805deb20186d1877) by scribbletoad. Listed under Creative Commons Attribution. Used for the tracked hands and workbook demonstrations.
- **Font:** Roboto by The Roboto Project Authors, under the [SIL Open Font License 1.1](public/fonts/OFL.txt).
- **Tracking model:** Google MediaPipe Hand Landmarker, bundled with its WASM runtime in `public/mediapipe`.
