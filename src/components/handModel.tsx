// Animates the hand model from tracked hand and finger positions.
import type { Landmark, NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Bone, Group, Matrix4, Mesh, Plane, Quaternion, Raycaster, SkeletonHelper, SkinnedMesh, Vector2, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { createTrackedHandMaterial, createTrackedHandOutline } from "./trackedHandMaterial";

type Handedness = "Left" | "Right";
type Point = { x: number; y: number; z: number };
type Props = {
  landmarks: NormalizedLandmark[];
  worldLandmarks: Landmark[];
  handedness: Handedness | null;
};

// The GLB is a right-hand rig. Opposite hands are posed in that rig's space, then reflected for display.
const MODEL_HAND: Handedness = "Right";
const MIRROR_DISPLAY = false;
// A camera-facing plane through this scene position anchors the wrist, independently of inferred hand depth.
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

// Prepares tracked joint positions for the hand model.
function prepareHandPose(world: readonly Point[], handedness: Handedness | null) {
  if (
    !handedness ||
    world.length !== 21 ||
    !world.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))
  )
    return null;

  const opposite = handedness !== MODEL_HAND;
  const canonicalX = opposite ? -1 : 1;

  // Flip image-style X/Y axes into model space, keeping the reflection separate from bone rotations.
  return {
    points: world.map((p) => new Vector3(-p.x * canonicalX, -p.y, p.z)),
    displayX: canonicalX * (MIRROR_DISPLAY ? -1 : 1),

  };
}

// Finds the palm orientation from the wrist and knuckles.
function palmOrientation(wrist: Vector3, indexBase: Vector3, littleBase: Vector3) {
  const forward = indexBase.clone().add(littleBase).multiplyScalar(0.5).sub(wrist);
  if (forward.lengthSq() < 1e-10) return null;
  forward.normalize();
  const across = indexBase.clone().sub(littleBase);
  across.addScaledVector(forward, -across.dot(forward));
  if (across.lengthSq() < 1e-10) return null;
  across.normalize();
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
      object.onBeforeRender = renderer => renderer.clearStencil();
    }
  });
  // Draw an expanded copy after the fill. The fill's stencil mask keeps the outline outside the silhouette.
  for (const mesh of meshes) {
    const outline = mesh.clone(false);
    outline.material = outlineMaterial;
    outline.renderOrder = renderOrder + 1;
    outline.raycast = () => {};
    outline.onBeforeRender = renderer => renderer.getDrawingBufferSize(outlineMaterial.userData.resolution);
    mesh.parent?.add(outline);
  }
  model.updateMatrixWorld(true);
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
  return {
    model,
    material,
    outlineMaterial,
    wristOffset: wrist.negate(),
    inverseRestPalm: restPalm.invert(),
    segments,
    direction: new Vector3(),
    adjustment: new Quaternion(),
    parentInverse: new Matrix4(),
  };
}

type Rig = ReturnType<typeof createRig>;
type PreparedPose = NonNullable<ReturnType<typeof prepareHandPose>>;

// Applies the tracked palm and finger pose.
function applyPose(rig: Rig, pose: PreparedPose, display: Group, hand: Group) {
  const points = pose.points;
  const orientation = palmOrientation(points[0], points[5], points[17]);
  if (!orientation) return false;

  // Align the whole palm first, then solve the fingers relative to that placement.
  display.scale.set(pose.displayX, 1, 1);
  hand.position.copy(points[0]);
  hand.quaternion.copy(orientation).multiply(rig.inverseRestPalm);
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
export default function HandModel({ landmarks, worldLandmarks, handedness }: Props) {
  const { scene } = useLoader(
    GLTFLoader,
    `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`,
  );
  const threeScene = useThree((state) => state.scene);
  const rig = useMemo(() => createRig(scene), [scene]);
  const displayRef = useRef<Group>(null);
  const handRef = useRef<Group>(null);
  const helperRef = useRef<SkeletonHelper | null>(null);
  const placement = useRef({
    pointer: new Vector2(), ray: new Raycaster(), plane: new Plane(),
    normal: new Vector3(), anchor: new Vector3(), offset: new Vector3(),
  });

  // Prepares the hidden skeleton inspection view.
  useEffect(() => {
    const helper = new SkeletonHelper(rig.model);
    const materials = Array.isArray(helper.material) ? helper.material : [helper.material];
    materials.forEach((material) => {
      material.depthTest = false;
    });
    helper.renderOrder = 1000;
    helper.visible = false;
    helperRef.current = helper;
    threeScene.add(helper);
    return () => {
      threeScene.remove(helper);
      helper.dispose();
      helperRef.current = null;
    };
  }, [rig, threeScene]);

  // Releases the hand model resources.
  useEffect(() => () => {
    rig.material.dispose();
    rig.outlineMaterial.dispose();
    const skeletons = new Set<SkinnedMesh['skeleton']>();
    rig.model.traverse((object) => {
      if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
    });
    skeletons.forEach(skeleton => skeleton.dispose());
  }, [rig]);

  // Places and poses the hand from the latest tracking sample.
  useFrame((state) => {
    const display = displayRef.current;
    const hand = handRef.current;
    if (!display || !hand) return;
    const wrist = landmarks[0];
    const pose = wrist && Number.isFinite(wrist.x) && Number.isFinite(wrist.y)
      ? prepareHandPose(worldLandmarks, handedness)
      : null;
    if (pose) {
      // Cast the mirrored image wrist onto the placement plane through the actual scene camera.
      placement.current.pointer.set(1 - 2 * wrist.x, 1 - 2 * wrist.y);
      placement.current.ray.setFromCamera(placement.current.pointer, state.camera);
      placement.current.plane.setFromNormalAndCoplanarPoint(
        state.camera.getWorldDirection(placement.current.normal), HAND_PLANE_ORIGIN,
      );
      if (!placement.current.ray.ray.intersectPlane(placement.current.plane, placement.current.anchor)) return;
      display.quaternion.copy(state.camera.quaternion);
      // Subtract the posed wrist offset so the wrist itself stays on the ray hit as the palm rotates.
      placement.current.offset.copy(pose.points[0]);
      placement.current.offset.x *= pose.displayX;
      placement.current.offset.applyQuaternion(display.quaternion);
      display.position.copy(placement.current.anchor).sub(placement.current.offset);
    }
    const visible = pose !== null && applyPose(rig, pose, display, hand);
    hand.visible = visible;
  });

  return (
    <group ref={displayRef}>
      <group ref={handRef} visible={false}>
        <group position={rig.wristOffset}>
          <primitive object={rig.model} dispose={null} />
        </group>
      </group>
    </group>
  );
}
