// Positions and sizes the articulated hand model from webcam observations.
import { Vector3 } from "three";
import type { Camera } from "three";
import { OneEuroFilter } from "./oneEuro";

type Point = { x: number; y: number; z: number };
const PALM = [5, 9, 13, 17];

// Converts detected joints into a camera-space pose anchored to the hand interaction plane.
export class HandPlanePose {
  readonly points = Array.from({ length: 21 }, () => new Vector3());
  private shape = Array.from({ length: 21 }, () => new Vector3());
  private image = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  private filters = Array.from({ length: 42 }, () => new OneEuroFilter());
  private sizeFilter = new OneEuroFilter(6, 4);
  private anchor = new Vector3();
  private lastTime = -Infinity;
  private initialized = false;
  scale = 1;

  // Updates wrist placement, apparent size and finger pose from one timestamped camera sample.
  update(
    image: readonly Point[],
    world: readonly Point[],
    camera: Camera,
    plane: Vector3,
    time: number,
    discontinuity = false,
  ): readonly Vector3[] | null {
    if (
      image.length !== 21 ||
      ![0, ...PALM].every((i) => Number.isFinite(image[i]?.x) && Number.isFinite(image[i]?.y))
    )
      return null;
    // Restart smoothing when tracking resumes, then filter image positions in equal units on both axes.
    const reset =
      !this.initialized || discontinuity || time <= this.lastTime || time - this.lastTime > 250;
    const p = camera.projectionMatrix.elements;
    const aspect = Math.abs(p[5] / p[0]);
    for (let i = 0; i < 21; i++)
      if (Number.isFinite(image[i].x) && Number.isFinite(image[i].y)) {
        this.image[i].x = this.filters[i * 2].update(image[i].x * aspect, time, reset) / aspect;
        this.image[i].y = this.filters[i * 2 + 1].update(image[i].y, time, reset);
      }
    // Intersect the observed wrist's camera ray with the shared hand depth.
    this.anchor.copy(plane).applyMatrix4(camera.matrixWorldInverse);
    const z = this.anchor.z;
    if (!(z < -0.001)) return null;
    const x = ((1 - 2 * this.image[0].x) * -z) / p[0];
    const y = ((1 - 2 * this.image[0].y) * -z) / p[5];
    const validWorld =
      world.length === 21 && world.every((q) => [q.x, q.y, q.z].every(Number.isFinite));
    if (validWorld) {
      // Express the observed hand shape relative to its wrist in the scene's mirrored coordinates.
      for (let i = 0; i < 21; i++)
        this.shape[i].set(
          -(world[i].x - world[0].x),
          -(world[i].y - world[0].y),
          world[i].z - world[0].z,
        );
      // Fit one model size by comparing the four observed knuckles with their projected relative positions.
      let observed = 0,
        projected = 0,
        full = 0;
      for (const i of PALM) {
        const dx = ((1 - 2 * this.image[i].x) * -z) / p[0] - x;
        const dy = ((1 - 2 * this.image[i].y) * -z) / p[5] - y;
        observed += dx * this.shape[i].x + dy * this.shape[i].y;
        projected += this.shape[i].x ** 2 + this.shape[i].y ** 2;
        full += this.shape[i].lengthSq();
      }
      // Hold the previous size when an edge-on palm makes the scale calculation unreliable.
      if (projected > full * 0.04 && projected > 1e-10 && observed > 0) {
        this.scale = this.sizeFilter.update(observed / projected, time, reset);
      }
    } else if (!this.initialized) return null;
    // Place the current hand shape at the filtered wrist, retaining that shape through depth uncertainty.
    this.anchor.set(x, y, z);
    for (let i = 0; i < 21; i++)
      this.points[i].copy(this.shape[i]).multiplyScalar(this.scale).add(this.anchor);
    this.lastTime = time;
    this.initialized = true;
    return this.points;
  }
}
