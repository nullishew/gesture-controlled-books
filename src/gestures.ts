// Recognizes hand gestures and runs their assigned actions.
import type { TrackedHand } from "./hooks/useHandTracking";
import { Vector2, Vector3 } from "three";

// Describes hand samples, gestures and actions.
export type HandFrame = { hands: readonly TrackedHand[]; time: number; imageAspectRatio?: number };

export type Gesture = {
  detectHands: (history: readonly HandFrame[]) => readonly TrackedHand[];
  action: string;
  // Claims the contributing hand histories when this motion is recognized.
  consumesHands?: boolean;
  // Holds the moving hands out of competing gestures until the candidate ends.
  pendingHands?: () => readonly string[];
};

export type Action = {
  condition: () => boolean;
  apply: (hands: readonly TrackedHand[]) => void;
};

// Measures projected palm size in image-height units for distance-based gesture thresholds.
export function measurePalmSize(hand: TrackedHand, aspect: number) {
  const image = hand.landmarks;
  if (
    image.length !== 21 ||
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    !image.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  )
    return null;
  const length = Math.hypot((image[9].x - image[0].x) * aspect, image[9].y - image[0].y);
  const width = Math.hypot((image[5].x - image[17].x) * aspect, image[5].y - image[17].y);
  const world = hand.worldLandmarks;
  // Convert visible width to an equivalent palm length when the hand points toward the camera.
  let widthToLength = 1.25;
  if (world.length === 21) {
    const distance = (a: number, b: number) =>
      Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y, world[a].z - world[b].z);
    const ratio = distance(0, 9) / distance(5, 17);
    if (Number.isFinite(ratio)) widthToLength = Math.max(0.8, Math.min(2, ratio));
  }
  return hand.imageScale ?? Math.max(length, width * widthToLength);
}

// Tracks recent hand movement and dispatches gestures.
export class GestureTracker {
  time = -Infinity;
  onFrame?: (frame: HandFrame) => readonly string[];
  private history: HandFrame[] = [];
  private activeGestures = new Map<string, readonly string[]>();

  constructor(
    private gestures: Record<string, Gesture>,
    private actions: Record<string, Action>,
    private historyMs = 400,
  ) {}

  // Applies captured-hand interactions, then recognizes gestures from timestamped movement in milliseconds.
  update(hands: readonly TrackedHand[], time = performance.now(), imageAspectRatio = 1): void {
    // Remove movement across interrupted tracking so recovery cannot complete an old swipe.
    const discontinuous = new Set(
      hands
        .filter((hand) => hand.reacquired || hand.discontinuity || hand.associationAmbiguous)
        .map((hand) => hand.id),
    );
    if (discontinuous.size) {
      this.history = this.history.map((frame) => ({
        ...frame,
        hands: frame.hands.filter((hand) => !discontinuous.has(hand.id)),
      }));
      for (const [key, ids] of this.activeGestures)
        if (ids.some((id) => discontinuous.has(id))) this.activeGestures.delete(key);
    }
    const previousFrame = this.history.at(-1);
    if (previousFrame && time <= previousFrame.time) {
      this.history = [];
      this.activeGestures.clear();
    }
    this.history = this.history.filter((frame) => time - frame.time <= this.historyMs);
    const frame: HandFrame = { hands, time, imageAspectRatio };
    this.history.push(frame);
    this.time = time;
    // Remove histories owned by pinch interactions before evaluating book and page gestures.
    const consumed = this.onFrame?.(frame);
    if (consumed?.length) {
      const ids = new Set(consumed);
      this.history = this.history.map((sample) => ({
        ...sample,
        hands: sample.hands.filter((hand) => !ids.has(hand.id)),
      }));
    }

    // Recognize book motion first so its contributing hands cannot also request a page turn.
    const entries = Object.entries(this.gestures);
    const paired = entries.filter(([, gesture]) => gesture.consumesHands);
    const singles = entries.filter(([, gesture]) => !gesture.consumesHands);
    const detectedGestures = new Map<string, readonly string[]>();
    const consumedIds = new Set<string>();
    const reservedIds = new Set<string>();
    const pendingSingles: Array<[string, Gesture, readonly TrackedHand[]]> = [];
    for (const [name, gesture] of paired) {
      const detectedHands = gesture.detectHands(this.history);
      if (!detectedHands.length) continue;
      const ids = detectedHands.map((hand) => hand.id).sort();
      const key = JSON.stringify([name, ...ids]);
      detectedGestures.set(key, ids);
      for (const id of ids) consumedIds.add(id);
      if (this.activeGestures.has(key)) continue;
      const action = this.actions[gesture.action];
      const accepted = action?.condition() ?? false;
      if (accepted) {
        action.apply(detectedHands);
      }
    }
    // Hold incomplete book motions out of swipe recognition until they finish or expire.
    for (const [, gesture] of paired)
      for (const id of gesture.pendingHands?.() ?? []) reservedIds.add(id);
    for (const [name, gesture] of singles) {
      const detectedHands = gesture
        .detectHands(this.history)
        .filter((hand) => !consumedIds.has(hand.id) && !reservedIds.has(hand.id));
      if (detectedHands.length) pendingSingles.push([name, gesture, detectedHands]);
    }
    // Dispatch each hand's newly recognized gesture once, retaining active edges until motion ends.
    for (const [name, gesture, detectedHands] of pendingSingles) {
      for (const hand of detectedHands) {
        if (consumedIds.has(hand.id)) continue;
        const key = JSON.stringify([name, hand.id]);
        detectedGestures.set(key, [hand.id]);
        if (this.activeGestures.has(key)) continue;
        const action = this.actions[gesture.action];
        const accepted = action?.condition() ?? false;
        if (accepted) action.apply([hand]);
      }
    }
    // Retire completed book motion before the next observation can reuse it.
    if (consumedIds.size) {
      this.history = this.history.map((sample) => ({
        ...sample,
        hands: sample.hands.filter((hand) => !consumedIds.has(hand.id)),
      }));
    }
    this.activeGestures = detectedGestures;
  }
}

// Recognizes a horizontal sweep or sideways wrist flick in the requested screen direction.
export function createSwipe(
  direction: "left" | "right",
  action: string,
  {
    windowMs = 180,
    minDistancePalmLengths = 0.5,
    minRotationDegrees = 25,
    condition = () => true,
  }: {
    windowMs?: number;
    minDistancePalmLengths?: number;
    minRotationDegrees?: number;
    condition?: (start: TrackedHand, end: TrackedHand) => boolean;
  } = {},
): Gesture {
  return {
    action,
    detectHands(history) {
      const current = history.at(-1);
      if (!current) return [];
      // Compare only samples of the same hand within the swipe window.
      const recent = history.filter(
        (frame) => frame.time < current.time && current.time - frame.time <= windowMs,
      );
      return current.hands.filter((hand) => {
        const end = measureSwipeImage(hand, current.imageAspectRatio ?? 1);
        if (!end) return false;
        return recent.some((frame) => {
          const previous = frame.hands.find((sample) => sample.id === hand.id);
          if (!previous || !condition(previous, hand)) return false;
          const start = measureSwipeImage(previous, frame.imageAspectRatio ?? 1);
          if (!start || start.length < 1e-6 || current.time - frame.time > windowMs) return false;
          // Compare horizontal travel with the hand's size to recognize a broad sweep.
          const dx = end.center.x - start.center.x;
          const dy = end.center.y - start.center.y;
          const signedDx = dx * (direction === "left" ? -1 : 1);
          const translation =
            Math.abs(dx) > Math.abs(dy) && signedDx / start.length >= minDistancePalmLengths;

          // Recognize a flick from the knuckle arc around the wrist and its horizontal direction.
          const angularDelta = Math.atan2(
            Math.sin(end.heading - start.heading),
            Math.cos(end.heading - start.heading),
          );
          const tipDx = end.unit.x - start.unit.x;
          const tipDy = end.unit.y - start.unit.y;
          const flickDirection = direction === "left" ? tipDx < 0 : tipDx > 0;
          const flick =
            (Math.abs(angularDelta) * 180) / Math.PI + 1e-6 >= minRotationDegrees &&
            Math.abs(tipDx) > Math.abs(tipDy) &&
            flickDirection;
          return translation || flick;
        });
      });
    },
  };
}

type SwipeImage = { center: Vector2; length: number; heading: number; unit: Vector2 };

// Locates the palm and wrist-to-knuckle heading used to measure sweeps and flicks.
function measureSwipeImage(hand: TrackedHand, aspect: number): SwipeImage | null {
  if (hand.associationAmbiguous) return null;
  const image = hand.landmarks;
  if (
    image.length !== 21 ||
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    !image.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
  )
    return null;
  const wrist = image[0];
  const knuckles = [5, 9, 13, 17];
  const knuckleX = knuckles.reduce((sum, index) => sum + image[index].x, 0) / knuckles.length;
  const knuckleY = knuckles.reduce((sum, index) => sum + image[index].y, 0) / knuckles.length;
  const vector = new Vector2((wrist.x - knuckleX) * aspect, wrist.y - knuckleY);
  const magnitude = vector.length();
  const palm = measurePalmSize(hand, aspect);
  if (!palm) return null;
  const measurable = magnitude >= Math.max(1e-6, palm * 0.2);
  return {
    center: new Vector2((1 - (wrist.x + knuckleX) / 2) * aspect, (wrist.y + knuckleY) / 2),
    length: palm,
    heading: measurable ? Math.atan2(vector.y, vector.x) : NaN,
    unit: measurable ? vector.multiplyScalar(1 / magnitude) : new Vector2(),
  };
}

// Combines palm orientation with the visible pinky position and hand size for book motions.
type KnuckleRow = { across: Vector3; anchor: Vector2; width: number };
// Angle, distance and timing tolerances for opening and closing an imaginary book.
export const BOOK_GESTURE_TUNING = {
  maxPinkyDistancePalmWidths: 4,
  closedDegrees: 40,
  openDegrees: 60,
  departureDegrees: 3,
  movementMs: 2500,
  uncertaintyMs: 400,
} as const;
type BookEndpoint = "closed" | "open";
type BookPairState = {
  key: string;
  lastTime: number;
  armed: BookEndpoint | null;
  armAngle: number;
  departure: { from: BookEndpoint; since: number } | null;
};

// Measures the pinky-to-index direction and the pinky anchor used as the book's shared spine.
function measureKnuckleRow(hand: TrackedHand, aspect: number): KnuckleRow | null {
  const image = hand.landmarks;
  const world = hand.worldLandmarks;
  if (image.length !== 21 || world.length !== 21 || !Number.isFinite(aspect) || aspect <= 0)
    return null;
  for (const index of [5, 17]) {
    const p = world[index];
    if (![p.x, p.y, p.z, image[index].x, image[index].y].every(Number.isFinite)) return null;
  }
  const across = new Vector3(
    world[5].x - world[17].x,
    world[5].y - world[17].y,
    world[5].z - world[17].z,
  );
  if (across.length() < 1e-6) return null;
  across.normalize();
  const imageDistance = (i: number, j: number) =>
    Math.hypot((image[i].x - image[j].x) * aspect, image[i].y - image[j].y);
  const projectedWidth = imageDistance(5, 17);
  // Use the delivered palm size when the knuckle row appears narrow in the image.
  const width = Math.max(projectedWidth, (hand.imageScale ?? 0) * 0.75);
  if (!Number.isFinite(width) || width < 1e-5) return null;
  return {
    across,
    anchor: new Vector2(image[17].x * aspect, image[17].y),
    width,
  };
}

// Returns the cover angle when the two pinky anchors are close enough to share a spine.
function pairAngle(first: KnuckleRow, second: KnuckleRow): number | null {
  const angle =
    (Math.acos(Math.max(-1, Math.min(1, first.across.dot(second.across)))) * 180) / Math.PI;
  const proximity = first.anchor.distanceTo(second.anchor);
  return proximity <=
    ((first.width + second.width) / 2) * BOOK_GESTURE_TUNING.maxPinkyDistancePalmWidths
    ? Math.round(angle * 1e6) / 1e6
    : null;
}

// Arms a starting pose and completes its opposite endpoint within the movement window.
function updateBookPair(
  state: BookPairState | null,
  key: string,
  time: number,
  angle: number,
): { state: BookPairState; event: BookEndpoint | null } {
  if (!state || state.key !== key || time <= state.lastTime) {
    state = {
      key,
      lastTime: time,
      armed:
        angle <= BOOK_GESTURE_TUNING.closedDegrees
          ? "closed"
          : angle >= BOOK_GESTURE_TUNING.openDegrees
            ? "open"
            : null,
      armAngle: angle,
      departure: null,
    };
    return { state, event: null };
  }
  const previousTime = state.lastTime;
  state.lastTime = time;
  // Finish, expire or reverse an active transition while retaining its armed starting angle.
  if (state.departure) {
    const { from, since } = state.departure;
    if (time - since > BOOK_GESTURE_TUNING.movementMs) {
      state.departure = null;
      state.armed =
        angle <= BOOK_GESTURE_TUNING.closedDegrees
          ? "closed"
          : angle >= BOOK_GESTURE_TUNING.openDegrees
            ? "open"
            : null;
      state.armAngle = angle;
      return { state, event: null };
    }
    if (
      from === "closed"
        ? angle >= BOOK_GESTURE_TUNING.openDegrees
        : angle <= BOOK_GESTURE_TUNING.closedDegrees
    ) {
      const event = from === "closed" ? "open" : "closed";
      state.departure = null;
      state.armed = event;
      state.armAngle = angle;
      return { state, event };
    }
    const returned = from === "closed" ? angle < state.armAngle - 10 : angle > state.armAngle + 10;
    if (returned) {
      state.departure = null;
      state.armed =
        angle <= BOOK_GESTURE_TUNING.closedDegrees
          ? "closed"
          : angle >= BOOK_GESTURE_TUNING.openDegrees
            ? "open"
            : null;
      state.armAngle = angle;
    }
    return { state, event: null };
  }
  // Wait for an observed endpoint before interpreting movement between the hands.
  if (state.armed === null) {
    state.armed =
      angle <= BOOK_GESTURE_TUNING.closedDegrees
        ? "closed"
        : angle >= BOOK_GESTURE_TUNING.openDegrees
          ? "open"
          : null;
    state.armAngle = angle;
    return { state, event: null };
  }
  // Begin timing at departure, allowing the starting pose to be held indefinitely.
  const from = state.armed;
  const progress = from === "closed" ? angle - state.armAngle : state.armAngle - angle;
  if (progress >= BOOK_GESTURE_TUNING.departureDegrees) {
    state.departure = { from, since: previousTime };
    if (
      (from === "closed"
        ? angle >= BOOK_GESTURE_TUNING.openDegrees
        : angle <= BOOK_GESTURE_TUNING.closedDegrees) &&
      time - previousTime <= BOOK_GESTURE_TUNING.movementMs
    ) {
      const event = from === "closed" ? "open" : "closed";
      state.departure = null;
      state.armed = event;
      state.armAngle = angle;
      return { state, event };
    }
  } else if (progress < -5) state.armAngle = angle;
  return { state, event: null };
}

// Recognizes opening and closing from the changing angle between two nearby palms.
export function createBookGestures(
  openAction: string,
  closeAction: string,
): { open: Gesture; close: Gesture } {
  let state: BookPairState | null = null;
  let missingSince: number | null = null;
  let cachedFrame: HandFrame | undefined;
  let cachedEvent: { event: BookEndpoint; hands: readonly TrackedHand[] } | null = null;
  // Keep incomplete book motion through a short interruption in usable pair observations.
  const miss = (time: number) => {
    missingSince ??= state?.lastTime ?? time;
    if (time - missingSince > BOOK_GESTURE_TUNING.uncertaintyMs) state = null;
    return null;
  };
  // Measure each frame once so opening and closing share the same pair and transition state.
  const observe = (history: readonly HandFrame[]) => {
    const current = history.at(-1);
    if (!current) return null;
    if (cachedFrame === current) return cachedEvent;
    cachedFrame = current;
    cachedEvent = null;
    const pair = current.hands.filter((hand) => !hand.associationAmbiguous);
    if (pair.length !== 2) return miss(current.time);
    if (missingSince !== null && current.time - missingSince > BOOK_GESTURE_TUNING.uncertaintyMs)
      state = null;
    const [first, second] = pair;
    const a = measureKnuckleRow(first, current.imageAspectRatio ?? 1);
    const b = measureKnuckleRow(second, current.imageAspectRatio ?? 1);
    if (!a || !b) return miss(current.time);
    const angle = pairAngle(a, b);
    if (angle === null) return miss(current.time);
    missingSince = null;
    const key = [first.id, second.id].sort().join("|");
    const result = updateBookPair(state, key, current.time, angle);
    state = result.state;
    if (result.event) cachedEvent = { event: result.event, hands: pair };
    return cachedEvent;
  };
  // Expose both actions through the gesture dispatcher's shared motion-ownership contract.
  const gesture = (endpoint: BookEndpoint, action: string): Gesture => ({
    action,
    consumesHands: true,
    pendingHands: () => (state?.departure ? state.key.split("|") : []),
    detectHands(history) {
      const result = observe(history);
      return result?.event === endpoint ? result.hands : [];
    },
  });
  return { open: gesture("open", openAction), close: gesture("closed", closeAction) };
}
