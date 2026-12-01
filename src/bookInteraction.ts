// Handles book selection, reading tilt and swipe targeting.
import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { Camera, Group } from 'three';
import type { TrackedHand } from './hooks/useHandTracking';
import { measurePalm } from './gestures';
import { bindingAxis, bookPose, COVER_HEIGHT, COVER_WIDTH, PAGE_HEIGHT, PAGE_WIDTH } from './components/Book';
import type { Workbook } from './components/Book';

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
  // A grip keeps one hand's starting height and tilt until release. Pinch edges are tracked per hand.
  private grip: { id: string; y: number; angle: number; direction: number } | null = null;
  private pinched = new Map<string, boolean>();
  private blockedUntil = -Infinity;

  get tilting(): boolean { return this.grip !== null; }

  // Refreshes the moving book targets from the scene animation loop.
  setTargets(targets: BookTarget[]): void { this.targets = targets; }

  // Restores the default reading angle and releases any captured tilt.
  resetTilt(): void {
    this.tilt = -0.28;
    this.grip = null;
  }

  // Returns the ray distance to a book's rectangular footprint, or Infinity for a miss.
  private hit(x: number, y: number, target: BookTarget, margin = 1): number {
    if (!this.camera) return Infinity;
    const root = target.group.getObjectByName('workbook');
    if (!root) return Infinity;
    root.updateWorldMatrix(true, false);
    // Intersect the binding plane, then test bounds in book space so placement, tilt and scale are included.
    plane.set(new Vector3(0, 0, 1), -bindingAxis(target.book.sheets.length)).applyMatrix4(root.matrixWorld);
    ray.setFromCamera(new Vector2(1 - 2 * x, 1 - 2 * y), this.camera);
    if (!ray.ray.intersectPlane(plane, point)) return Infinity;
    const distance = point.distanceTo(ray.ray.origin);
    root.worldToLocal(point);
    const pose = bookPose(target.book.motion.position, target.book.sheets.length);
    const min = -COVER_WIDTH * pose.openness;
    const max = COVER_WIDTH;
    const padding = COVER_WIDTH * (margin - 1) / 2;
    return point.x >= min - padding && point.x <= max + padding
      && Math.abs(point.y) <= COVER_HEIGHT * margin / 2 ? distance : Infinity;
  }

  // Selects on a new pinch or drags a captured reading tilt. Returns true while other gestures are blocked.
  updateTilt(hands: readonly TrackedHand[], time: number): boolean {
    this.hovered = null;
    const owner = this.grip?.id;
    if (owner && !hands.some(hand => hand.id === owner)) this.grip = null;
    for (const hand of hands) {
      const palm = measurePalm(hand, 1);
      if (!palm) {
        if (this.grip?.id === hand.id) this.grip = null;
        this.pinched.set(hand.id, true);
        continue;
      }
      // Measures the pinch and finds the book under it.
      const world = hand.worldLandmarks;
      const distance = (a: number, b: number): number => Math.hypot(
        world[a].x - world[b].x, world[a].y - world[b].y, world[a].z - world[b].z);
      // Wrist 0 to middle knuckle 9 supplies scale. Thumb tip 4 can pinch any fingertip (8/12/16/20).
      const length = distance(0, 9);
      if (length < 1e-6) continue;
      const fingers = [8, 12, 16, 20];
      const finger = fingers.reduce((a, b) => distance(4, a) <= distance(4, b) ? a : b);
      const ratio = distance(4, finger) / length;
      const thumb = hand.landmarks[4];
      const tip = hand.landmarks[finger];
      const x = (thumb.x + tip.x) / 2;
      const y = (thumb.y + tip.y) / 2;
      // Choose the nearest intersected book when their projected footprints overlap.
      let nearest: BookTarget | null = null;
      let depth = Infinity;
      for (const target of this.targets) {
        const hit = this.hit(x, y, target);
        if (hit < depth) { nearest = target; depth = hit; }
      }
      if (!this.grip && nearest) this.hovered = nearest.book;
      const wasPinched = this.pinched.get(hand.id) ?? false;
      // A wider release threshold prevents small distance changes from repeatedly starting a pinch.
      const pinched = wasPinched ? ratio < 0.4 : ratio <= 0.25;
      this.pinched.set(hand.id, pinched);
      // Updates or releases the captured book.
      if (this.grip?.id === hand.id) {
        if (!pinched) {
          this.grip = null;
        } else this.tilt = Math.max(-0.95, Math.min(-0.15,
          this.grip.angle + (palm.center.y - this.grip.y) * 3 * this.grip.direction));
        this.blockedUntil = time + 220;
      } else if (pinched && !wasPinched && !this.grip && nearest && time >= this.blockedUntil) {
        // Selects a shelf book as soon as the pinch begins.
        if (!nearest.reading) {
          this.blockedUntil = time + 220;
          this.onSelect?.(nearest.book, time);
          continue;
        }
        // Reverse the drag direction below the binding so either half can tilt the reading book naturally.
        const root = this.group?.getObjectByName('workbook');
        let direction = 1;
        if (this.camera && root) {
          root.updateWorldMatrix(true, false);
          plane.set(new Vector3(0, 0, 1), 0).applyMatrix4(root.matrixWorld);
          ray.setFromCamera(new Vector2(1 - thumb.x - tip.x, 1 - thumb.y - tip.y), this.camera);
          if (ray.ray.intersectPlane(plane, point)) direction = root.worldToLocal(point).y < -1e-6 ? -1 : 1;
        }
        this.grip = { id: hand.id, y: palm.center.y, angle: this.tilt, direction };
        this.blockedUntil = time + 220;
      }
    }
    if (this.grip) this.blockedUntil = time + 220;
    return this.tilting || time < this.blockedUntil;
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

// Checks whether a swipe starts on the appropriate page side.
export function correctBookSide(view: BookView, count: number, hand: TrackedHand, next: boolean): boolean {
  const camera = view.camera;
  const root = view.group?.getObjectByName('workbook');
  const palm = measurePalm(hand, 1);
  if (!camera || !root || !palm) return false;
  root.updateWorldMatrix(true, false);
  plane.set(new Vector3(0, 0, 1), -bindingAxis(count)).applyMatrix4(root.matrixWorld);
  // measurePalm already mirrors X and negates Y. Convert that center to camera coordinates once.
  ray.setFromCamera(new Vector2(palm.center.x * 2 - 1, palm.center.y * 2 + 1), camera);
  if (!ray.ray.intersectPlane(plane, point)) return false;
  root.worldToLocal(point);
  const side = next ? 1 : -1;
  return point.x * side > 1e-8 && point.x * side <= PAGE_WIDTH * 1.35
    && Math.abs(point.y) <= PAGE_HEIGHT * 0.6;
}
