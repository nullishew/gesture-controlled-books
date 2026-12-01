// Animates the hand model from tracked hand and finger positions.
import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import type { TrackedHand } from "../hooks/useHandTracking";
import { HandPlanePose } from "../handPlanePose";
import { Bone, Group, Matrix4, Mesh, Quaternion, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { createTrackedHandMaterial, createTrackedHandOutline } from "./trackedHandMaterial";

type Handedness = "Left" | "Right";
type Props = {
  handId: string;
  handsRef: RefObject<TrackedHand[]>;
};

// The GLB is a right-hand rig. Opposite hands are posed in that rig's space, then reflected for display.
const MODEL_HAND: Handedness = "Right";
// Anchors both wrists to the camera-facing plane through the reading area.
const HAND_PLANE_ORIGIN = new Vector3(0, 0.985, 0.35);
let nextHandRenderOrder = 100;

// Maps this GLB's numbered bones to MediaPipe joints, in thumb-to-little-finger order.
// The thumb starts at wrist 0 and skips joint 1. The other chains include a wrist-to-knuckle segment.
// Joint diagram: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models
const FINGER_CHAINS = [
  { bones: [1, 2, 3], landmarks: [0, 2, 3, 4] },
  { bones: [4, 5, 6, 7], landmarks: [0, 5, 6, 7, 8] },
  { bones: [8, 9, 10, 11], landmarks: [0, 9, 10, 11, 12] },
  { bones: [12, 13, 14, 15], landmarks: [0, 13, 14, 15, 16] },
  { bones: [16, 17, 18, 19], landmarks: [0, 17, 18, 19, 20] },
];

// Matches the numbered bone names stored in rigged_lowpoly_hand.glb.
function boneName(index: number) {
  return `Bone${String(index).padStart(3, "0")}_Armature`;
}

// Finds the palm orientation from the wrist and knuckles.
function palmOrientation(wrist: Vector3, indexBase: Vector3, littleBase: Vector3) {
  const forward = indexBase.clone().add(littleBase).multiplyScalar(0.5).sub(wrist);
  if (forward.lengthSq() < 1e-10) return null;
  forward.normalize();
  const across = indexBase.clone().sub(littleBase);
  across.addScaledVector(forward, -across.dot(forward));
  if (across.lengthSq() <= indexBase.distanceToSquared(littleBase) * 0.0625) return null;
  across.normalize();
  // Form an orthogonal palm basis for orienting the entire model.
  const normal = across.clone().cross(forward).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, forward, normal));
}

// Prepares a hand model for animation.
function createRig(source: Group) {
  // Give each tracked hand its own skeleton, materials and consecutive fill/outline draw orders.
  const model = clone(source);
  const material = createTrackedHandMaterial();
  const outlineMaterial = createTrackedHandOutline();
  const renderOrder = nextHandRenderOrder;
  nextHandRenderOrder += 2;
  const meshes: Mesh[] = [];
  model.traverse((object) => {
    if (object instanceof Mesh) {
      meshes.push(object);
      object.material = material;
      object.renderOrder = renderOrder;
      object.raycast = () => {};
      object.onBeforeRender = (renderer) => renderer.clearStencil();
    }
  });
  // Draw an expanded copy after the fill. The fill's stencil mask keeps the outline outside the silhouette.
  for (const mesh of meshes) {
    const outline = mesh.clone(false);
    outline.material = outlineMaterial;
    outline.renderOrder = renderOrder + 1;
    outline.raycast = () => {};
    outline.onBeforeRender = (renderer) =>
      renderer.getDrawingBufferSize(outlineMaterial.userData.resolution);
    mesh.parent?.add(outline);
  }
  model.updateMatrixWorld(true);
  // Resolve the model's named joints and reject incompatible asset hierarchies.
  function bone(name: string) {
    const object = model.getObjectByName(name);
    if (!(object instanceof Bone)) throw new Error(`Missing hand bone: ${name}`);
    return object;
  }
  // These are asset-specific palm anchors. Bone004 supplies the wrist reference used by this rig.
  const wrist = bone("Bone004_Armature").getWorldPosition(new Vector3());
  const indexBase = bone("Bone005_Armature").getWorldPosition(new Vector3());
  const littleBase = bone("Bone017_Armature").getWorldPosition(new Vector3());
  const restPalm = palmOrientation(wrist, indexBase, littleBase);
  if (!restPalm) throw new Error("Cannot determine the model's rest palm orientation.");

  // Save each segment's resting direction so tracked directions can rotate it without losing its rest pose.
  // Terminal bones have no child to measure, so their local +Y axis supplies the direction.
  const segments = FINGER_CHAINS.flatMap(({ bones, landmarks }) =>
    bones.map((id, index) => {
      const joint = bone(boneName(id));
      const next = index + 1 < bones.length ? bone(boneName(bones[index + 1])) : null;
      if (next && next.parent !== joint) {
        throw new Error(`Unexpected hand hierarchy after ${joint.name}.`);
      }
      const restRotation = joint.quaternion.clone();
      const axis = next ? next.position.clone() : new Vector3(0, 1, 0);
      return {
        bone: joint,
        from: landmarks[index],
        to: landmarks[index + 1],
        restRotation,
        restDirection: axis.applyQuaternion(restRotation).normalize(),
      };
    }),
  );
  // Retain the asset's wrist offset and palm dimensions for whole-model placement and sizing.
  return {
    model,
    material,
    outlineMaterial,
    wristOffset: wrist.clone().negate(),
    restWristOffset: wrist.clone().negate(),
    modelScale: model.scale.clone(),
    palmLengths: [5, 9, 13, 17].map((i) =>
      bone(boneName(i)).getWorldPosition(new Vector3()).distanceTo(wrist),
    ),
    inverseRestPalm: restPalm.invert(),
    segments,
    direction: new Vector3(),
    adjustment: new Quaternion(),
    parentInverse: new Matrix4(),
  };
}

type Rig = ReturnType<typeof createRig>;
type HandPose = { points: readonly Vector3[]; displayX: number };

// Orients and uniformly sizes the rig, then rotates its joints toward the tracked finger directions.
function applyPose(rig: Rig, pose: HandPose, display: Group, hand: Group) {
  const points = pose.points;
  const orientation = palmOrientation(points[0], points[5], points[17]);

  // Align the whole palm first, then solve the fingers relative to that placement.
  display.scale.set(pose.displayX, 1, 1);
  hand.position.copy(points[0]);
  if (orientation) hand.quaternion.copy(orientation).multiply(rig.inverseRestPalm);
  // Match the median wrist-to-knuckle size and move the scaled asset wrist back to the tracking origin.
  const ratios = [5, 9, 13, 17]
    .map((i, n) => points[0].distanceTo(points[i]) / rig.palmLengths[n])
    .sort((a, b) => a - b);
  const scale = Math.max(1e-5, (ratios[1] + ratios[2]) / 2);
  rig.model.scale.copy(rig.modelScale).multiplyScalar(scale);
  rig.wristOffset.copy(rig.restWristOffset).multiplyScalar(scale);
  if (rig.model.parent) rig.model.parent.position.copy(rig.wristOffset);
  display.updateWorldMatrix(true, true);

  // Convert tracked segment directions into each bone parent's space before applying the rotation.
  for (const segment of rig.segments) {
    const parent = segment.bone.parent;
    if (!parent) continue;
    rig.direction.subVectors(points[segment.to], points[segment.from]);
    if (rig.direction.lengthSq() < 1e-10) continue;
    parent.updateWorldMatrix(true, false);

    rig.parentInverse.copy(parent.matrixWorld).invert().multiply(display.matrixWorld);
    rig.direction.transformDirection(rig.parentInverse);
    rig.adjustment.setFromUnitVectors(segment.restDirection, rig.direction);
    segment.bone.quaternion.copy(rig.adjustment).multiply(segment.restRotation);
  }
  hand.updateWorldMatrix(true, true);
  return true;
}

// Loads and displays a tracked hand.
export default function HandModel({ handId, handsRef }: Props) {
  const { scene } = useLoader(
    GLTFLoader,
    `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`,
  );
  const rig = useMemo(() => createRig(scene), [scene]);
  const materialRef = useRef(rig.material);
  const outlineMaterialRef = useRef(rig.outlineMaterial);
  const displayRef = useRef<Group>(null);
  const handRef = useRef<Group>(null);
  const fitter = useRef(new HandPlanePose());
  const latestPose = useRef<HandPose | null>(null);
  const previousSample = useRef<TrackedHand["worldLandmarks"] | null>(null);
  const previousSampleTime = useRef<number | undefined>(undefined);
  const root = useRef(new Vector3());
  // Releases the hand model resources.
  useEffect(
    () => () => {
      rig.material.dispose();
      rig.outlineMaterial.dispose();
      const skeletons = new Set<SkinnedMesh["skeleton"]>();
      rig.model.traverse((object) => {
        if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
      });
      skeletons.forEach((skeleton) => skeleton.dispose());
    },
    [rig],
  );

  // Update the model pose when a camera observation arrives and fade it when observations become stale.
  useFrame((state) => {
    const display = displayRef.current;
    const hand = handRef.current;
    if (!display || !hand) return;
    const sample = handsRef.current.find((item) => item.id === handId);
    if (!sample) {
      display.visible = false;
      return;
    }
    const { landmarks: image, worldLandmarks: world, handedness: side } = sample;
    const now = performance.now();
    const age = now - (sample.receivedAt ?? now);
    const changed =
      previousSample.current !== world || previousSampleTime.current !== sample?.sampleTime;
    let poseChanged = false;
    if (changed) {
      // Convert the plane-anchored joints into the right-hand asset's local coordinates.
      previousSample.current = world;
      previousSampleTime.current = sample?.sampleTime;
      const fitted = fitter.current.update(
        image,
        world,
        state.camera,
        HAND_PLANE_ORIGIN,
        sample?.sampleTime ?? now,
        sample?.discontinuity,
      );
      if (fitted) {
        const canonicalX = side === MODEL_HAND ? 1 : -1;
        root.current.copy(fitted[0]);
        latestPose.current = {
          points: fitted.map(
            (p) =>
              new Vector3((p.x - fitted[0].x) * canonicalX, p.y - fitted[0].y, p.z - fitted[0].z),
          ),
          displayX: canonicalX,
        };
        poseChanged = true;
      }
    }
    // Keep recently observed hands visible through short gaps, then fade them out.
    const pose = latestPose.current;
    display.visible = !!pose && age < 250;
    if (!pose || !display.visible) return;
    const fade = Math.max(0, Math.min(1, (250 - age) / 130));
    materialRef.current.opacity = 0.45 * fade;
    outlineMaterialRef.current.opacity = 0.75 * fade;
    // Place the local hand pose in the scene using the current camera orientation.
    display.quaternion.copy(state.camera.quaternion);
    display.position.copy(root.current).applyMatrix4(state.camera.matrixWorld);
    display.scale.set(pose.displayX, 1, 1);
    if (poseChanged) applyPose(rig, pose, display, hand);
  });

  return (
    <group ref={displayRef} name={`tracked-hand:${handId}`}>
      <group ref={handRef}>
        <group position={rig.wristOffset}>
          <primitive object={rig.model} dispose={null} />
        </group>
      </group>
    </group>
  );
}
