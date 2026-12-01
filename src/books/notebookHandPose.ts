// Poses independent copies of the notebook hand asset in palm coordinates.
import { Bone, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export type SculpturePose = 'ok' | 'peace' | 'middle' | 'touch';
const chains = [[1, 2, 3], [5, 6, 7], [9, 10, 11], [13, 14, 15], [17, 18, 19]];

// Aligns the palm to XY, with positive Z pointing into the curled fingers.
export function poseNotebookHand(source: Group, pose: SculpturePose): { model: Group; indexTip: Vector3 } {
  const asset = clone(source);
  const bone = (id: number): Bone => {
    const joint = asset.getObjectByName(`Bone${String(id).padStart(3, '0')}_Armature`);
    if (!(joint instanceof Bone)) throw new Error(`Missing notebook hand bone ${id}`);
    return joint;
  };
  asset.updateMatrixWorld(true);
  const point = (id: number): Vector3 => bone(id).getWorldPosition(new Vector3());
  const wrist = point(4);
  const forward = point(5).add(point(17)).multiplyScalar(0.5).sub(wrist).normalize();
  const across = point(5).sub(point(17));
  across.addScaledVector(forward, -across.dot(forward)).normalize();
  const normal = across.clone().cross(forward).normalize();
  const model = new Group();
  model.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(across, forward, normal)).invert();
  const offset = new Group();
  offset.position.copy(wrist).negate();
  offset.add(asset);
  model.add(offset);
  model.updateMatrixWorld(true);

  // Each direction rotates a bone in its parent's space and retains the asset's existing twist.
  function direct(id: number, next: number | undefined, direction: Vector3): void {
    const joint = bone(id);
    const localAxis = next ? bone(next).position.clone().normalize() : new Vector3(0, 1, 0);
    const target = direction.clone().transformDirection(new Matrix4().copy(joint.parent!.matrixWorld).invert());
    const current = localAxis.applyQuaternion(joint.quaternion);
    joint.quaternion.premultiply(new Quaternion().setFromUnitVectors(current, target));
    model.updateMatrixWorld(true);
  }
  // Finger curls are measured from the palm's forward direction toward positive Z.
  for (let finger = 1; finger < chains.length; finger++) {
    const extended = pose === 'ok' ? finger !== 1 : pose === 'peace' ? finger <= 2 : pose === 'middle' ? finger === 2 : finger === 1;
    const bends = extended ? [0.03, 0.06, 0.1] : pose === 'ok' ? [0.65, 1.65, 2.65] : [1.35, 2.65, 3.05];
    const spread = pose === 'peace' ? (finger === 1 ? 0.23 : finger === 2 ? -0.16 : 0) : pose === 'ok' ? [0, 0, 0.02, -0.09, -0.22][finger] : 0;
    chains[finger].forEach((id, index) => direct(id, chains[finger][index + 1], new Vector3(spread, Math.cos(bends[index]), Math.sin(bends[index])).normalize()));
  }
  // Tuck the thumb across the curled fingers, or open it toward the index for the OK ring.
  const thumbDirections = pose === 'ok' ? [[0.8, 0.5, 0.2], [0, 0.8, 0.6], [-0.5, 0.7, 0.5]] : [[0.75, 0.5, 0.3], [-0.5, 0.4, 0.7], [-0.9, 0.1, 0.4]];
  chains[0].forEach((id, index) => direct(id, chains[0][index + 1], new Vector3(...thumbDirections[index]).normalize()));

  // Terminal bone axes continue into the mesh's fingertips beyond the final named joint.
  function tip(id: number): Vector3 {
    const joint = bone(id);
    return joint.localToWorld(new Vector3(0, joint.position.length() * 0.72, 0));
  }
  if (pose === 'ok') {
    const target = tip(7);
    // Solve only the thumb chain so its tip meets the already-curled index tip.
    for (let iteration = 0; iteration < 24; iteration++) {
      for (const id of [3, 2, 1]) {
        const joint = bone(id);
        const inverse = new Matrix4().copy(joint.parent!.matrixWorld).invert();
        const origin = joint.position;
        const from = tip(3).applyMatrix4(inverse).sub(origin).normalize();
        const to = target.clone().applyMatrix4(inverse).sub(origin).normalize();
        joint.quaternion.premultiply(new Quaternion().setFromUnitVectors(from, to));
        model.updateMatrixWorld(true);
      }
      if (tip(3).distanceTo(target) < 0.0002) break;
    }
  }
  return { model, indexTip: tip(7) };
}
