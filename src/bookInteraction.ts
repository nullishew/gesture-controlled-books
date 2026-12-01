import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { Camera, Group } from 'three';
import type { TrackedHand } from './hooks/useHandTracking';
import { measurePalm } from './gestures';
import { bindingAxis, bookPose, COVER_HEIGHT, COVER_WIDTH, PAGE_HEIGHT, PAGE_WIDTH } from './components/Book';
import type { Workbook } from './components/Book';

export type BookTarget = { book: Workbook; group: Group; reading: boolean };

export class BookView {
  camera: Camera | null = null;
  group: Group | null = null;
  tilt = -0.28;
  targets: BookTarget[] = [];
  hovered: Workbook | null = null;
  onSelect?: (book: Workbook, time: number) => void;
  private grip: { id: string; y: number; angle: number; direction: number; target: BookTarget; cancelled: boolean } | null = null;
  private pinched = new Map<string, boolean>();
  private blockedUntil = -Infinity;

  get tilting(): boolean { return this.grip !== null; }
  get selecting(): Workbook | null {
    return this.grip && !this.grip.target.reading && !this.grip.cancelled ? this.grip.target.book : null;
  }

  setTargets(targets: BookTarget[]): void { this.targets = targets; }

  resetTilt(): void {
    this.tilt = -0.28;
    this.grip = null;
  }

  private hit(x: number, y: number, target: BookTarget, margin = 1): number {
    if (!this.camera) return Infinity;
    const root = target.group.getObjectByName('holographic-workbook');
    if (!root) return Infinity;
    root.updateWorldMatrix(true, false);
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
      const world = hand.worldLandmarks;
      const distance = (a: number, b: number): number => Math.hypot(
        world[a].x - world[b].x, world[a].y - world[b].y, world[a].z - world[b].z);
      const length = distance(0, 9);
      if (length < 1e-6) continue;
      const fingers = [8, 12, 16, 20];
      const finger = fingers.reduce((a, b) => distance(4, a) <= distance(4, b) ? a : b);
      const ratio = distance(4, finger) / length;
      const thumb = hand.landmarks[4];
      const tip = hand.landmarks[finger];
      const x = (thumb.x + tip.x) / 2;
      const y = (thumb.y + tip.y) / 2;
      let nearest: BookTarget | null = null;
      let depth = Infinity;
      for (const target of this.targets) {
        const hit = this.hit(x, y, target);
        if (hit < depth) { nearest = target; depth = hit; }
      }
      if (!this.grip && nearest) this.hovered = nearest.book;
      const wasPinched = this.pinched.get(hand.id) ?? false;
      const pinched = wasPinched ? ratio < 0.4 : ratio <= 0.25;
      this.pinched.set(hand.id, pinched);
      if (this.grip?.id === hand.id) {
        const grip = this.grip;
        if (!grip.target.reading && !Number.isFinite(this.hit(x, y, grip.target, 1.2))) grip.cancelled = true;
        if (!pinched) {
          this.grip = null;
          if (!grip.target.reading && !grip.cancelled) this.onSelect?.(grip.target.book, time);
        } else if (grip.target.reading) this.tilt = Math.max(-0.95, Math.min(-0.15,
          this.grip.angle + (palm.center.y - this.grip.y) * 3 * this.grip.direction));
        this.blockedUntil = time + 220;
      } else if (pinched && !wasPinched && !this.grip && nearest && time >= this.blockedUntil) {
        const root = this.group?.getObjectByName('holographic-workbook');
        let direction = 1;
        if (this.camera && root) {
          root.updateWorldMatrix(true, false);
          plane.set(new Vector3(0, 0, 1), 0).applyMatrix4(root.matrixWorld);
          ray.setFromCamera(new Vector2(1 - thumb.x - tip.x, 1 - thumb.y - tip.y), this.camera);
          if (ray.ray.intersectPlane(plane, point)) direction = root.worldToLocal(point).y < -1e-6 ? -1 : 1;
        }
        this.grip = { id: hand.id, y: palm.center.y, angle: this.tilt, direction, target: nearest, cancelled: false };
        this.blockedUntil = time + 220;
      }
    }
    if (this.grip) this.blockedUntil = time + 220;
    return this.tilting || time < this.blockedUntil;
  }

  update(camera: Camera, group: Group | null): void {
    this.camera = camera;
    this.group = group;
  }
}

const ray = new Raycaster();
const plane = new Plane();
const point = new Vector3();

export function correctBookSide(view: BookView, count: number, hand: TrackedHand, next: boolean): boolean {
  const camera = view.camera;
  const root = view.group?.getObjectByName('holographic-workbook');
  const palm = measurePalm(hand, 1);
  if (!camera || !root || !palm) return false;
  root.updateWorldMatrix(true, false);
  plane.set(new Vector3(0, 0, 1), -bindingAxis(count)).applyMatrix4(root.matrixWorld);
  ray.setFromCamera(new Vector2(palm.center.x * 2 - 1, palm.center.y * 2 + 1), camera);
  if (!ray.ray.intersectPlane(plane, point)) return false;
  root.worldToLocal(point);
  const side = next ? 1 : -1;
  return point.x * side > 1e-8 && point.x * side <= PAGE_WIDTH * 1.35
    && Math.abs(point.y) <= PAGE_HEIGHT * 0.6;
}
