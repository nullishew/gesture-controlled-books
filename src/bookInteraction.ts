// Handles book selection, reading tilt and swipe targeting.
import { Plane, Raycaster, Vector2, Vector3 } from "three";
import type { Camera, Group } from "three";
import type { TrackedHand } from "./hooks/useHandTracking";

import { PinchTracker } from "./pinch";
import { bindingAxis, bookPose, COVER_HEIGHT, COVER_WIDTH } from "./components/Book";
import type { Workbook } from "./components/Book";

// Pairs each workbook with its current scene transform for hit testing, including books still moving.
export type BookTarget = { book: Workbook; group: Group; reading: boolean };

// Tracks the current book view and hand interaction.
export class BookView {
  camera: Camera | null = null;
  group: Group | null = null;
  tilt = -0.28;
  targets: BookTarget[] = [];
  hovered: Workbook | null = null;
  onSelect?: (book: Workbook, time: number) => void;
  // Captures the hand height and book angle used to measure tilt throughout a held pinch.
  private grip: { id: string; y: number; angle: number } | null = null;
  shelfBoundary = 0.3;
  // Retains each hand's pinch state and chosen book action until contact ends.
  private contacts = new Map<
    string,
    {
      tracker: PinchTracker;
      lastSeen: number;
      finger: number | null;
      action: "shelf" | "tilt" | null;
      uncertain: boolean;
    }
  >();
  private lastUpdate = -Infinity;

  get tilting(): boolean {
    return this.grip !== null;
  }

  // Refreshes the moving book targets from the scene animation loop.
  setTargets(targets: BookTarget[]): void {
    this.targets = targets;
  }
  // Separates shelf selection from reading gestures using the shelf's projected lower edge.
  setShelfBoundary(y: number): void {
    this.shelfBoundary = y;
  }

  // Restores the default reading angle and releases any captured tilt.
  resetTilt(): void {
    this.tilt = -0.28;
    this.grip = null;
  }

  // Returns the ray distance to a book's rectangular footprint, or Infinity for a miss.
  private hit(x: number, y: number, target: BookTarget): number {
    if (!this.camera) return Infinity;
    const root = target.group.getObjectByName("workbook");
    if (!root) return Infinity;
    root.updateWorldMatrix(true, false);
    // Intersect the binding plane, then test bounds in book space so placement, tilt and scale are included.
    plane
      .set(new Vector3(0, 0, 1), -bindingAxis(target.book.sheets.length))
      .applyMatrix4(root.matrixWorld);
    ray.setFromCamera(new Vector2(1 - 2 * x, 1 - 2 * y), this.camera);
    if (!ray.ray.intersectPlane(plane, point)) return Infinity;
    const distance = point.distanceTo(ray.ray.origin);
    root.worldToLocal(point);
    const pose = bookPose(target.book.motion.position, target.book.sheets.length);
    const min = -COVER_WIDTH * pose.openness;
    const max = COVER_WIDTH;
    return point.x >= min && point.x <= max && Math.abs(point.y) <= COVER_HEIGHT / 2
      ? distance
      : Infinity;
  }

  // Selects shelf books and updates pinch-driven tilt, returning the hands captured by those interactions.
  updateTilt(hands: readonly TrackedHand[], time: number, aspect = 1): readonly string[] {
    this.hovered = null;
    const consumed = new Set<string>();
    if (time <= this.lastUpdate) {
      this.contacts.clear();
      this.grip = null;
    }
    this.lastUpdate = time;
    // Freeze missing contacts briefly, then release their book interaction when tracking expires.
    for (const [id, contact] of this.contacts) {
      if (hands.some((hand) => hand.id === id)) continue;
      const result = contact.tracker.miss(time);
      contact.uncertain = true;
      if (!result.pinched) {
        contact.action = null;
        if (this.grip?.id === id) this.grip = null;
      } else if (contact.action) consumed.add(id);
      if (time - contact.lastSeen > 1500) this.contacts.delete(id);
    }
    // Maintain a separate pinch cycle and selected action for each physical hand.
    for (const hand of hands) {
      let contact = this.contacts.get(hand.id);
      if (!contact) {
        contact = {
          tracker: new PinchTracker(),
          lastSeen: time,
          finger: null,
          action: null,
          uncertain: false,
        };
        if (hand.requiresRelease) contact.tracker.requireRelease();
        this.contacts.set(hand.id, contact);
      }
      contact.lastSeen = time;
      const result = contact.tracker.update(hand, time, aspect);
      if (!result.valid) {
        contact.uncertain = true;
        if (!result.pinched) {
          contact.action = null;
          if (this.grip?.id === hand.id) this.grip = null;
        } else if (contact.action) consumed.add(hand.id);
        continue;
      }
      // Find the closest shelf book under the thumb/contact midpoint for hover and fresh selection.
      const wasCaptured = contact.action !== null;
      const fingerChanged = contact.finger !== result.finger;
      contact.finger = result.finger;
      const center = imagePalmCenter(hand);
      let nearest: BookTarget | null = null;
      let depth = Infinity;
      if (result.y < this.shelfBoundary && result.finger !== null)
        for (const target of this.targets) {
          if (target.reading) continue;
          const hit = this.hit(result.x, result.y, target);
          if (hit < depth) {
            nearest = target;
            depth = hit;
          }
        }
      if (nearest) this.hovered = nearest.book;
      // Continue the captured tilt, rebasing its starting height after contact changes or recovery.
      if (this.grip?.id === hand.id) {
        if (!result.pinched) this.grip = null;
        else if (center) {
          if (fingerChanged || hand.reacquired || contact.uncertain) {
            this.grip.y = center.y;
            this.grip.angle = this.tilt;
          }
          // Moving upward in the image raises the book edge nearest the reader.
          this.tilt = Math.max(
            -Math.PI / 2,
            Math.min(-0.15, this.grip.angle + (center.y - this.grip.y) * 3),
          );
        }
      } else if (result.started && contact.action === null) {
        // Choose tilt or shelf selection at pinch start and retain that choice until release.
        if (result.y > this.shelfBoundary && center && this.group && !this.grip) {
          contact.action = "tilt";
          this.grip = { id: hand.id, y: center.y, angle: this.tilt };
        } else if (nearest) {
          contact.action = "shelf";
          this.onSelect?.(nearest.book, time);
        }
      }
      // Reserve the final release sample as well, preventing the completed capture from becoming a swipe.
      if (contact.action || (wasCaptured && result.released)) consumed.add(hand.id);
      if (!result.pinched) contact.action = null;
      contact.uncertain = false;
    }
    return [...consumed];
  }

  // Connects interaction to the scene camera and reading book.
  update(camera: Camera, group: Group | null): void {
    this.camera = camera;
    this.group = group;
  }
}

// Reuse scratch objects for the synchronous hit tests and swipe-side checks.
const ray = new Raycaster();
const plane = new Plane();
const point = new Vector3();

// Allows page turns that start below the shelf on the appropriate side of the book's projected spine.
export function correctBookSide(
  view: BookView,
  count: number,
  hand: TrackedHand,
  next: boolean,
): boolean {
  const camera = view.camera;
  const root = view.group?.getObjectByName("workbook");
  const center = imagePalmCenter(hand);
  if (!camera || !root || !center || center.y <= view.shelfBoundary) return false;
  root.updateWorldMatrix(true, false);
  point.set(0, 0, bindingAxis(count));
  root.localToWorld(point).project(camera);
  const spine = (point.x + 1) / 2;
  const x = 1 - center.x;
  return next ? x > spine : x < spine;
}

// Averages usable knuckle positions to locate the palm for tilt and swipe eligibility.
function imagePalmCenter(hand: TrackedHand): { x: number; y: number } | null {
  const points = [5, 9, 13, 17]
    .map((i) => hand.landmarks[i])
    .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (points.length < 2) return null;
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}
