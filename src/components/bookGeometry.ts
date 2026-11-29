import { Matrix4, Quaternion, Vector3 } from "three";

export const PAGE_WIDTH = 1;
export const PAGE_HEIGHT = 297 / 210;
export const SHEET_THICKNESS = 0.0002;
export const COVER_THICKNESS = 0.012;
// 0.3 inches (7.62 mm) of cover beyond the A4 fore-edge, top and bottom.
export const COVER_MARGIN = 7.62 / 210;
export const COVER_WIDTH = PAGE_WIDTH + COVER_MARGIN;
export const COVER_HEIGHT = PAGE_HEIGHT + COVER_MARGIN * 2;
export const BOARD_CLEARANCE = 0.0005;
const TURN_SECONDS = 1.05;
const COVER_SECONDS = 1.25;

export type BookMotion = {
  position: number;
  target: number;
  sheets: number[];
  delay: number;
  entered: boolean;
  dismissing: boolean;
  dismissed: boolean;
};

export function createBookMotion(count = 0): BookMotion {
  return { position: -1, target: -1, sheets: Array(count).fill(0), delay: 0.65, entered: false, dismissing: false, dismissed: false };
}

function clamp(value: number, low = 0, high = 1) {
  return Math.max(low, Math.min(high, value));
}

function smooth(value: number) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

export function requestTurn(motion: BookMotion, direction: number, count: number) {
  if (!motion.entered || motion.dismissing) return;
  if (motion.position === -1 && motion.target === -1) motion.target = 0;
  else if (motion.position === count + 1 && motion.target === count + 1) motion.target = count;
  else motion.target = clamp(motion.target + direction, -1, count + 1);
}

export function advanceBook(motion: BookMotion, open: boolean, count: number, delta: number) {
  if (!motion.sheets || motion.sheets.length !== count) {
    motion.sheets = Array.from({ length: count }, (_, index) => clamp(motion.position - index));
  }
  if (open && motion.dismissing) {
    if (motion.dismissed) Object.assign(motion, createBookMotion(count));
    else {
      motion.dismissing = false;
      motion.target = clamp(Math.round(motion.position), 0, count);
    }
  }
  if (!open && !motion.dismissing) {
    motion.dismissing = true;
    motion.target = motion.position <= count / 2 ? -1 : count + 1;
  }
  if (open && !motion.entered) {
    motion.delay -= delta;
    if (motion.delay > 0) return false;
    motion.entered = true;
    motion.target = 0;
  }
  const step = (value: number, target: number, distance: number) => value < target
    ? Math.min(target, value + distance) : Math.max(target, value - distance);
  if (motion.position < 0) {
    motion.position = step(motion.position, motion.target < 0 ? -1 : 0, delta / COVER_SECONDS);
  } else if (motion.position > count) {
    motion.position = step(motion.position, motion.target > count ? count + 1 : count, delta / COVER_SECONDS);
  } else {
    const duration = motion.dismissing ? 0.12 : TURN_SECONDS;
    let settled = true;
    motion.position = 0;
    for (let index = 0; index < count; index++) {
      const target = index < motion.target ? 1 : 0;
      motion.sheets[index] = step(motion.sheets[index], target, delta / duration);
      motion.position += motion.sheets[index];
      if (motion.sheets[index] !== target) settled = false;
    }
    if (settled && (motion.target < 0 || motion.target > count)) {
      motion.position = step(motion.position, motion.target, delta / COVER_SECONDS);
    }
  }
  if (motion.dismissing && motion.position === motion.target && !motion.dismissed) {
    motion.dismissed = true;
    return true;
  }
  return false;
}

export function bookPose(position: number, count: number) {
  const openness = smooth(position + 1) * smooth(count + 1 - position);
  const side = position > count ? 1 : 0;
  return {
    openness,
    side,
    frontAngle: side * Math.PI * (1 - openness) + Math.PI * openness,
    backAngle: side * Math.PI * (1 - openness),
  };
}

export function bindingDepth(count: number) {
  return count * SHEET_THICKNESS;
}

export function bindingAxis(count: number) {
  return bindingDepth(count) / 2;
}

export function panelLayer(index: number, count: number) {
  return (count - index - 0.5) * SHEET_THICKNESS - bindingAxis(count);
}

export function spineSize(count: number) {
  const depth = bindingDepth(count);
  return { width: 0.003, depth: Math.max(0.001, depth + 2 * BOARD_CLEARANCE - 0.001) };
}

export function sheetProgress(position: number | BookMotion, index: number) {
  return smooth(typeof position === "number" ? position - index : position.sheets[index] ?? 0);
}

// Book-local coordinates of the actual rigid panel, rotated about the fixed hinge.
export function sheetProfile(index: number, count: number, progress: number) {
  const angle = Math.PI * progress;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const layer = panelLayer(index, count);
  return [0, PAGE_WIDTH].map((u) => ({
    x: u * cosine - layer * sine,
    z: bindingAxis(count) + u * sine + layer * cosine,
    nx: -sine,
    nz: cosine,
  }));
}

export type PageFace = "front" | "back";

// u runs from binding to fore-edge; v runs from bottom to top on either face.
// The returned frame is book-local. Apply the book's world transform when needed.
export function pageSurfaceFrame(
  profile: ReturnType<typeof sheetProfile>,
  u = 0.5,
  v = 0.5,
  face: PageFace = "front",
  clearance = 0.001,
) {
  const sign = face === "front" ? 1 : -1;
  const fraction = clamp(u);
  const a = profile[0], b = profile[1];
  const half = SHEET_THICKNESS / 2 * sign;
  const ax = a.x + a.nx * half, az = a.z + a.nz * half;
  const bx = b.x + b.nx * half, bz = b.z + b.nz * half;
  const tangent = new Vector3(bx - ax, 0, bz - az).normalize();
  const up = new Vector3(0, 1, 0);
  const normal = new Vector3().crossVectors(tangent, up).multiplyScalar(sign);
  const position = new Vector3(
    ax + (bx - ax) * fraction,
    (clamp(v) - 0.5) * PAGE_HEIGHT,
    az + (bz - az) * fraction,
  ).addScaledVector(normal, clearance);
  const rotation = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(tangent.multiplyScalar(sign), up, normal),
  );
  return { position, rotation, normal };
}
