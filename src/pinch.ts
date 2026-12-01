// Recognizes thumb-to-fingertip contacts and keeps each pinch active until release or tracking loss.
export type PinchPoint = { x: number; y: number; z: number };
export type PinchHand = {
  landmarks: readonly PinchPoint[];
  worldLandmarks: readonly PinchPoint[];
  associationAmbiguous?: boolean;
};
// Reports contact state and the thumb/fingertip midpoint in normalized camera coordinates.
export type PinchResult = {
  pinched: boolean;
  started: boolean;
  released: boolean;
  finger: number | null;
  x: number;
  y: number;
  valid: boolean;
};

// MediaPipe fingertip indices for thumb contacts with the index, middle, ring and little fingers.
const FINGERS = [8, 12, 16, 20] as const;
const EMPTY: PinchResult = {
  pinched: false,
  started: false,
  released: false,
  finger: null,
  x: 0,
  y: 0,
  valid: false,
};
// Validate observed points and measure gaps in 3D or aspect-corrected image coordinates.
const imageFinite = (point: PinchPoint | undefined) =>
  !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
const distance3 = (a: PinchPoint, b: PinchPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const distance2 = (a: PinchPoint, b: PinchPoint, aspect: number) =>
  Math.hypot((a.x - b.x) * aspect, a.y - b.y);

// Tracks one hand's open-to-contact transitions for book selection and tilt capture.
export class PinchTracker {
  private active: number | null = null;
  private armed = false;
  private needsRelease = false;
  private missSince: number | null = null;
  private lastTime = -Infinity;
  private openImageGap: Partial<Record<number, number>> = {};

  // Sets the contact-loss grace and camera-stall limit in milliseconds.
  constructor(
    private readonly missHoldMs = 120,
    private readonly maxSourceGapMs = 250,
  ) {}

  // Recognize one observed hand, preserving contact through brief gaps and fingertip changes.
  update(hand: PinchHand, time: number, aspect = 1): PinchResult {
    // Restart a reversed clock and require a fresh release after a stalled camera stream.
    if (!Number.isFinite(time)) return this.miss(this.lastTime);
    if (time <= this.lastTime) this.reset();
    const sourceGap = time - this.lastTime;
    if (Number.isFinite(this.lastTime) && sourceGap > this.maxSourceGapMs) this.requireRelease();
    this.lastTime = time;

    if (hand?.associationAmbiguous) return this.miss(time);

    const image = hand?.landmarks,
      world = hand?.worldLandmarks;
    const usable =
      Number.isFinite(aspect) &&
      aspect > 0 &&
      image?.length === 21 &&
      world?.length === 21 &&
      image.every(imageFinite) &&
      world.every(
        (point) =>
          Number.isFinite(point?.x) && Number.isFinite(point?.y) && Number.isFinite(point?.z),
      );
    if (!usable) return this.miss(time);

    // Cancel a contact when usable observations have been missing beyond its grace period.
    if (this.active !== null && this.missSince !== null && time - this.missSince > this.missHoldMs)
      this.requireRelease();

    // Compare fingertip gaps relative to palm size so the thresholds work at different camera distances.
    const palmScale = distance3(world[0], world[9]);
    if (!(palmScale > 0)) return this.miss(time);
    this.missSince = null;
    const imageScale = Math.max(
      distance2(image[0], image[9], aspect),
      distance2(image[5], image[17], aspect),
      1e-9,
    );
    const ratios = new Map<number, number>();
    const projected = new Map<number, number>();
    for (const finger of FINGERS) {
      ratios.set(finger, distance3(world[4], world[finger]) / palmScale);
      projected.set(finger, distance2(image[4], image[finger], aspect) / imageScale);
    }
    // Point through the held contact, or through the nearest fingertip while hovering.
    const nearest = FINGERS.reduce(
      (best, finger) => (ratios.get(finger)! < ratios.get(best)! ? finger : best),
      FINGERS[0],
    );
    const point = (finger: number) => ({
      x: (image[4].x + image[finger].x) / 2,
      y: (image[4].y + image[finger].y) / 2,
    });
    const pointer = point(this.active ?? nearest);
    const allOpen = FINGERS.every((finger) => ratios.get(finger)! > 0.4);
    // Remember the open finger gaps so later local closure can establish a fresh pinch.
    const observeOpen = () => {
      for (const finger of FINGERS) {
        if (ratios.get(finger)! > 0.4) this.openImageGap[finger] = projected.get(finger)!;
      }
      this.armed = true;
      this.needsRelease = false;
    };

    if (this.needsRelease) {
      if (allOpen) observeOpen();
      return { ...EMPTY, finger: nearest, ...pointer, valid: true };
    }

    // Use the wider release threshold to keep a held contact stable as measurements fluctuate.
    if (this.active !== null) {
      const activeRatio = ratios.get(this.active)!;
      if (activeRatio <= 0.4) {
        return {
          pinched: true,
          started: false,
          released: false,
          finger: this.active,
          ...point(this.active),
          valid: true,
        };
      }
      // A contact can move between fingertips without producing another pinch edge.
      const handover = FINGERS.find(
        (finger) => finger !== this.active && ratios.get(finger)! <= 0.4,
      );
      if (handover !== undefined) {
        this.active = handover;
        return {
          pinched: true,
          started: false,
          released: false,
          finger: handover,
          ...point(handover),
          valid: true,
        };
      }
      this.active = null;
      this.armed = false;
      this.needsRelease = !allOpen;
      if (allOpen) observeOpen();
      return { ...EMPTY, released: true, finger: nearest, ...pointer, valid: true };
    }

    if (allOpen) observeOpen();
    if (!this.armed) return { ...EMPTY, finger: nearest, ...pointer, valid: true };

    // Start when fingertip contact follows observed local closure in the camera image.
    const contact = FINGERS.find(
      (finger) =>
        ratios.get(finger)! < 0.25 &&
        (this.openImageGap[finger] ?? Infinity) > projected.get(finger)!,
    );
    if (contact === undefined) {
      return { ...EMPTY, finger: nearest, ...pointer, valid: true };
    }
    this.active = contact;
    this.armed = false;
    return {
      pinched: true,
      started: true,
      released: false,
      finger: contact,
      ...point(contact),
      valid: true,
    };
  }

  // Freeze a held pinch briefly during uncertain tracking, then cancel it and require release.
  miss(time: number): PinchResult {
    if (this.missSince === null) this.missSince = time;
    this.lastTime = time;
    if (this.active !== null && time - this.missSince <= this.missHoldMs) {
      return {
        pinched: true,
        started: false,
        released: false,
        finger: this.active,
        x: 0,
        y: 0,
        valid: false,
      };
    }
    if (this.active !== null) this.requireRelease();
    this.armed = false;
    return { ...EMPTY };
  }

  // Prevent held contact after a tracking interruption from starting another book action.
  requireRelease(): void {
    this.active = null;
    this.armed = false;
    this.needsRelease = true;
    this.missSince = null;
    this.openImageGap = {};
  }
  // Clear the contact history when a new sample clock begins.
  reset(): void {
    this.active = null;
    this.armed = false;
    this.needsRelease = false;
    this.missSince = null;
    this.lastTime = -Infinity;
    this.openImageGap = {};
  }
}
