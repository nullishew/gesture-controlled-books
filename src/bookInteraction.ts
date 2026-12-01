import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { Camera, Group } from 'three';
import type { TrackedHand } from './hooks/useHandTracking';
import { measurePalm } from './gestures';
import { bindingAxis, PAGE_HEIGHT, PAGE_WIDTH } from './components/Book';

export class BookView {
  camera: Camera | null = null;
  group: Group | null = null;
  tilt = -0.28;
  private grip: { id: string; y: number; angle: number; direction: number } | null = null;
  private pinched = new Map<string, boolean>();
  private blockedUntil = -Infinity;

  get tilting(): boolean { return this.grip !== null; }

  resetTilt(): void {
    this.tilt = -0.28;
    this.grip = null;
  }

  updateTilt(hands: readonly TrackedHand[], time: number): boolean {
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
      const wasPinched = this.pinched.get(hand.id) ?? false;
      const pinched = wasPinched ? ratio < 0.4 : ratio <= 0.25;
      this.pinched.set(hand.id, pinched);
      if (this.grip?.id === hand.id) {
        if (!pinched) this.grip = null;
        else this.tilt = Math.max(-0.95, Math.min(-0.15,
          this.grip.angle + (palm.center.y - this.grip.y) * 3 * this.grip.direction));
        this.blockedUntil = time + 220;
      } else if (pinched && !wasPinched && !this.grip && time >= this.blockedUntil) {
        const thumb = hand.landmarks[4];
        const tip = hand.landmarks[finger];
        const root = this.group?.getObjectByName('holographic-workbook');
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
