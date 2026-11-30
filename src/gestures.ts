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
  {
    windowMs = 200,
    minDistancePalmLengths = 0.5,
    maxVerticalDriftPalmLengths = 0.5,
    minRotationDegrees = 25,
  } = {},
): Gesture {
  const knuckles = [5, 9, 13, 17];
  const measurePalm = ({ landmarks }: TrackedHand, aspectRatio: number) => {
    // Mirrored horizontal screen coordinates to match the hand mirroring, y points up.
    // coorindates in image-height units.
    const wrist = { x: (1 - landmarks[0].x) * aspectRatio, y: -landmarks[0].y };
    const vectors = knuckles.map((index) => ({
      x: (1 - landmarks[index].x) * aspectRatio - wrist.x,
      y: -landmarks[index].y - wrist.y,
    }));
    return {
      x: wrist.x + vectors.reduce((sum, vector) => sum + vector.x, 0) / 5,
      y: wrist.y + vectors.reduce((sum, vector) => sum + vector.y, 0) / 5,
      // 1 palm length = projected distance from wrist point 0 to middle palm point 9.
      length: Math.hypot(vectors[1].x, vectors[1].y),
      vectors,
    };
  };

  return {
    action,
    detectHands(history) {
      const currentFrame = history.at(-1);
      if (!currentFrame) return [];
      const recentFrames = history.filter((frame) =>
        frame.time < currentFrame.time && currentFrame.time - frame.time <= windowMs);

      return currentFrame.hands.filter((hand) => {
        const end = measurePalm(hand, currentFrame.imageAspectRatio ?? 1);
        // Compare this hand with its earlier positions.
        return recentFrames.some((frame) => {
          const previousHand = frame.hands.find((previous) => previous.id === hand.id);
          if (!previousHand) return false;
          const start = measurePalm(previousHand, frame.imageAspectRatio ?? 1);
          if (start.length < 1e-6) return false;

          // Check horizontal travel and vertical drift in palm lengths.
          const travel = (direction === "left" ? start.x - end.x : end.x - start.x) / start.length;
          const verticalDrift = Math.abs(end.y - start.y) / start.length;
          if (travel >= minDistancePalmLengths && verticalDrift <= maxVerticalDriftPalmLengths) return true;

          // Average the four knuckles' rotation around the wrist and check the angle margin.
          const validVectors = start.vectors.every((vector, index) =>
            Math.hypot(vector.x, vector.y) >= 1e-6
            && Math.hypot(end.vectors[index].x, end.vectors[index].y) >= 1e-6);
          const rotationDegrees = start.vectors.reduce((sum, vector, index) => {
            const next = end.vectors[index];
            return sum + Math.atan2(vector.x * next.y - vector.y * next.x,
              vector.x * next.x + vector.y * next.y);
          }, 0) * 180 / Math.PI / knuckles.length;
          const rotation = direction === "left" ? rotationDegrees : -rotationDegrees;
          return validVectors && rotation >= minRotationDegrees;
        });
      });
    },
  };
}
