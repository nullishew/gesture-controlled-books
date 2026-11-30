import type { TrackedHand } from "./hooks/useHandTracking";

export type HandFrame = { hands: readonly TrackedHand[]; time: number; imageAspectRatio?: number };

export type Gesture = {
  detectHands: (history: readonly HandFrame[]) => (readonly TrackedHand[]);
  action: string;
};

export type Action = {
  condition: () => boolean;
  apply: (hands: readonly TrackedHand[]) => void;
};

export class GestureTracker {
  // Store recent camera frames and gestures that have already fired.
  private history: HandFrame[] = [];
  private activeGestures = new Set<string>();

  constructor(
    private gestures: Record<string, Gesture>,
    private actions: Record<string, Action>,
    private historyMs = 400
  ) { }

  update(hands: readonly TrackedHand[], time = performance.now(), imageAspectRatio = 1): void {
    // track the history in the relevant timeframe and clear/reset when needed
    const previousFrame = this.history.at(-1);
    if (previousFrame && time <= previousFrame.time) {
      this.history = [];
      this.activeGestures.clear();
    }
    this.history = this.history.filter((frame) => time - frame.time <= this.historyMs);
    this.history.push({ hands, time, imageAspectRatio });

    // detect every supported gesture using the hand tracking history
    const detectedGestures = new Set<string>();
    for (const [name, gesture] of Object.entries(this.gestures)) {
      // detect and register non duplicate gesture if it is being used
      const detectedHands = gesture.detectHands(this.history);
      if (detectedHands.length === 0) continue;
      detectedGestures.add(name);
      if (this.activeGestures.has(name)) continue;

      // activate gesture action if the conditions to use it are satisfied
      const action = this.actions[gesture.action];
      if (action?.condition()) action.apply(detectedHands);
    }

    // Remember gestures that are still detected to avoid firing every frame
    this.activeGestures = detectedGestures;
  }
}


export function createSwipe(
  direction: "left" | "right",
  action: string,
  { windowMs = 180, minDistancePalmLengths = 0.5, minRotationDegrees = 25 } = {},
): Gesture {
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
      const recent = history.filter((frame) => frame.time < current.time && current.time - frame.time <= windowMs);
      return current.hands.filter((hand) => {
        const end = measurePalm(hand, current.imageAspectRatio ?? 1);
        // Check recent palm movement in the requested screen direction.
        return recent.some((frame) => {
          const previous = frame.hands.find((sample) => sample.id === hand.id);
          if (!previous) return false;
          const start = measurePalm(previous, frame.imageAspectRatio ?? 1);
          if (start.length === 0) return false;
          const travel = (direction === "left" ? start.x - end.x : end.x - start.x) / start.length;
          const vertical = Math.abs(end.y - start.y) / start.length;
          const angle = end.angle - start.angle;
          const rotation = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 180 / Math.PI;
          return vertical <= travel && (travel >= minDistancePalmLengths || (travel >= 0.2 && rotation >= minRotationDegrees));
        });
      });
    },
  };
}
