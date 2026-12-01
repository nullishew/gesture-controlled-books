// Recognizes hand gestures and runs their assigned actions.
import type { TrackedHand } from "./hooks/useHandTracking";
import { Vector2, Vector3 } from 'three';

// Describes hand samples, gestures and actions.
export type HandFrame = { hands: readonly TrackedHand[]; time: number; imageAspectRatio?: number };

export type Gesture = {
  detectHands: (history: readonly HandFrame[]) => (readonly TrackedHand[]);
  action: string;
};

export type Action = {
  condition: () => boolean;
  apply: (hands: readonly TrackedHand[]) => void;
};

export type GestureEvent = { time: number; gesture: string; action: string; accepted: boolean };

export type Palm = { id: string; center: Vector2; size: number; up: Vector3; normal: Vector3 };

// Measures a palm with mirrored, aspect-scaled image coordinates and a handedness-corrected world normal.
// Image Y points up here by becoming negative. Size is measured in image units for distance comparisons.
export function measurePalm(hand: TrackedHand, aspect: number): Palm | null {
  const { landmarks: image, worldLandmarks: world } = hand;
  if (image.length !== 21 || world.length !== 21
    || ![...image, ...world].every(p => [p.x, p.y, p.z].every(Number.isFinite))) return null;
  // MediaPipe uses wrist 0 and finger bases 5, 9, 13 and 17. The middle base sets palm length.
  // Joint diagram: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models
  const point = (i: number): Vector3 => new Vector3(-world[i].x, -world[i].y, world[i].z);
  const up = point(9).sub(point(0));
  const across = point(5).sub(point(17));
  const normal = across.clone().cross(up);
  const length = Math.hypot((image[9].x - image[0].x) * aspect, image[9].y - image[0].y);
  const width = Math.hypot((image[5].x - image[17].x) * aspect, image[5].y - image[17].y);
  const size = Math.max(length, across.length() > 1e-6 ? width * up.length() / across.length() : 0);
  if (size < 1e-6 || up.lengthSq() < 1e-10 || normal.lengthSq() < 1e-10) return null;
  normal.normalize().multiplyScalar(hand.handedness === 'Left' ? -1 : 1);
  const center = new Vector2();
  for (const i of [5, 9, 13, 17]) center.add(new Vector2((1 - image[i].x) * aspect, -image[i].y));
  return { id: hand.id, center: center.multiplyScalar(0.25), size, up: up.normalize(), normal };
}

// Tracks recent hand movement and dispatches gestures.
export class GestureTracker {
  time = -Infinity;
  onGesture?: (event: GestureEvent) => void;
  onFrame?: (frame: HandFrame) => boolean;
  private history: HandFrame[] = [];
  private activeGestures = new Set<string>();

  constructor(
    private gestures: Record<string, Gesture>,
    private actions: Record<string, Action>,
    private historyMs = 400
  ) { }

  // Accepts one detection sample with a millisecond timestamp. A consuming onFrame handler blocks gestures.
  update(hands: readonly TrackedHand[], time = performance.now(), imageAspectRatio = 1): void {
    // Updates the hand history.
    const previousFrame = this.history.at(-1);
    if (previousFrame && time <= previousFrame.time) {
      this.history = [];
      this.activeGestures.clear();
    }
    this.history = this.history.filter((frame) => time - frame.time <= this.historyMs);
    const frame: HandFrame = { hands, time, imageAspectRatio };
    this.history.push(frame);
    this.time = time;
    // Pinch manipulation consumes the sample and clears movement that could otherwise become a swipe.
    if (this.onFrame?.(frame)) {
      this.history = [];
      this.activeGestures.clear();
      return;
    }

    // Recognizes gestures and runs eligible actions.
    const detectedGestures = new Set<string>();
    for (const [name, gesture] of Object.entries(this.gestures)) {
      const detectedHands = gesture.detectHands(this.history);
      if (detectedHands.length === 0) continue;
      detectedGestures.add(name);
      // Fire once while a detector stays matched, including when its action condition rejects the gesture.
      if (this.activeGestures.has(name)) continue;

      const action = this.actions[gesture.action];
      const accepted = action?.condition() ?? false;
      this.onGesture?.({ time, gesture: name, action: gesture.action, accepted });
      if (accepted) action.apply(detectedHands);
    }

    this.activeGestures = detectedGestures;
  }
}


// Recognizes a palm swipe in the requested direction.
export function createSwipe(
  direction: "left" | "right",
  action: string,
  { windowMs = 180, minDistancePalmLengths = 0.5, minRotationDegrees = 25,
    condition = () => true }: {
      windowMs?: number; minDistancePalmLengths?: number; minRotationDegrees?: number;
      condition?: (start: TrackedHand, end: TrackedHand) => boolean;
    } = {},
): Gesture {
  // Use the four knuckles for the screen-space center and the wrist-to-middle-base vector for size/angle.
  const measurePalm = ({ landmarks }: TrackedHand, aspect: number) => {
    const knuckles = [5, 9, 13, 17].map((index) => landmarks[index]);
    const x = (1 - knuckles.reduce((sum, point) => sum + point.x, 0) / 4) * aspect;
    const y = -knuckles.reduce((sum, point) => sum + point.y, 0) / 4;
    return {
      x, y,
      length: Math.hypot((landmarks[9].x - landmarks[0].x) * aspect, landmarks[9].y - landmarks[0].y),
      angle: Math.atan2(y + landmarks[0].y, x - (1 - landmarks[0].x) * aspect),
    };
  };

  return {
    action,
    detectHands(history) {
      const current = history.at(-1);
      if (!current) return [];
      // Compare only samples of the same hand within the swipe window.
      const recent = history.filter((frame) => frame.time < current.time && current.time - frame.time <= windowMs);
      return current.hands.filter((hand) => {
        const end = measurePalm(hand, current.imageAspectRatio ?? 1);
        return recent.some((frame) => {
          const previous = frame.hands.find((sample) => sample.id === hand.id);
          if (!previous || !condition(previous, hand)) return false;
          const start = measurePalm(previous, frame.imageAspectRatio ?? 1);
          if (start.length === 0) return false;
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          // Normalize travel by palm length. A smaller sweep can qualify when accompanied by wrist rotation.
          const travel = dx * (direction === 'left' ? -1 : 1) / start.length;
          const vertical = Math.abs(dy) / start.length;
          const angle = end.angle - start.angle;
          const rotation = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 180 / Math.PI;
          return vertical <= travel && (travel >= minDistancePalmLengths || (travel >= 0.2 && rotation >= minRotationDegrees));
        });
      });
    },
  };
}

// Recognizes two-hand book opening and closing.
export function createBookGesture(open: boolean, action: string): Gesture {
  // Consume completed transitions so an old closed/open pose cannot trigger another action.
  let consumedThrough = -Infinity;
  let lastTime = -Infinity;
  const angle = (a: Palm, b: Palm): number => Math.PI - a.normal.angleTo(b.normal);
  const close = (a: Palm, b: Palm): boolean =>
    a.center.distanceTo(b.center) <= 1.5 * (a.size + b.size) / 2;

  return {
    action,
    detectHands(history): readonly TrackedHand[] {
      const current = history.at(-1);
      if (!current) return [];
      if (current.time <= lastTime) consumedThrough = -Infinity;
      lastTime = current.time;
      if (current.hands.length !== 2) return [];
      // Both palms must point roughly the same way along the fingers before comparing their normals.
      const [a, b] = current.hands.map(h => measurePalm(h, current.imageAspectRatio ?? 1));
      if (!a || !b || a.up.angleTo(b.up) > Math.PI / 3) return [];
      // Compares earlier and current palm poses.
      for (const frame of history) {
        if (frame.time <= consumedThrough || frame.time >= current.time || current.time - frame.time > 700) continue;
        const first = frame.hands.find(h => h.id === a.id);
        const second = frame.hands.find(h => h.id === b.id);
        if (!first || !second) continue;
        const p = measurePalm(first, frame.imageAspectRatio ?? 1);
        const q = measurePalm(second, frame.imageAspectRatio ?? 1);
        if (!p || !q || p.up.angleTo(q.up) > Math.PI / 3) continue;
        const before = angle(p, q);
        const after = angle(a, b);
        // These are app gesture thresholds. The hands must also be nearby at the closed end of the motion.
        const closedAngle = 40 * Math.PI / 180;
        const openAngle = 110 * Math.PI / 180;
        const matches = open
          ? before <= closedAngle && after >= openAngle && close(p, q)
          : before >= openAngle && after <= closedAngle && close(a, b);
        if (matches) {
          consumedThrough = current.time;
          return current.hands;
        }
      }
      return [];
    },
  };
}
