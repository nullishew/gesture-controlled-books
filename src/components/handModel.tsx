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

// Native handedness of the GLB; calibrate once against a known hand.
const MODEL_HAND: Handedness = "Right";
const MIRROR_DISPLAY = false;
const HAND_PLANE_ORIGIN = new Vector3(0, 0.985, 0.35);
let nextHandRenderOrder = 100;

const FINGER_CHAINS = [
  // This rig has no separate thumb CMC pivot (landmark 1).
  // Its first thumb bone spans the wrist to thumb MCP instead.
  { bones: [1, 2, 3], landmarks: [0, 2, 3, 4] },
  { bones: [4, 5, 6, 7], landmarks: [0, 5, 6, 7, 8] },
  { bones: [8, 9, 10, 11], landmarks: [0, 9, 10, 11, 12] },
  { bones: [12, 13, 14, 15], landmarks: [0, 13, 14, 15, 16] },
  { bones: [16, 17, 18, 19], landmarks: [0, 17, 18, 19, 20] },
];

function boneName(index: number) {
  return `Bone${String(index).padStart(3, "0")}_Armature`;
}

function prepareHandPose(world: readonly Point[], handedness: Handedness | null) {
  if (
    !handedness ||
    world.length !== 21 ||
    !world.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))
  )
    return null;

  // Solve both anatomical hands in the model's native handedness.
  const opposite = handedness !== MODEL_HAND;
  const canonicalX = opposite ? -1 : 1;
  // const canonicalX = 1;

  return {
    points: world.map((p) => new Vector3(-p.x * canonicalX, -p.y, p.z)),
    // Restore the input's handedness, then mirror the displayed result once.
    displayX: canonicalX * (MIRROR_DISPLAY ? -1 : 1),
    // displayX: canonicalX,

  };
}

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

function createRig(source: Group) {
  // Each instance owns its bones; the cached GLB remains in its original pose.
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
  for (const mesh of meshes) {
    // Share the posed skeleton so the silhouette follows every finger bend.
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
  const wrist = bone("Bone004_Armature").getWorldPosition(new Vector3());
  const indexBase = bone("Bone005_Armature").getWorldPosition(new Vector3());
  const littleBase = bone("Bone017_Armature").getWorldPosition(new Vector3());
  const restPalm = palmOrientation(wrist, indexBase, littleBase);
  if (!restPalm) throw new Error("Cannot determine the model's rest palm orientation.");

  const segments = FINGER_CHAINS.flatMap(({ bones, landmarks }) =>
    bones.map((id, index) => {
      const joint = bone(boneName(id));
      const next = index + 1 < bones.length ? bone(boneName(bones[index + 1])) : null;
      if (next && next.parent !== joint) {
        throw new Error(`Unexpected hand hierarchy after ${joint.name}.`);
      }
      const restRotation = joint.quaternion.clone();
      // GLB terminal bones have no child/tail node. This Blender rig uses
      // local +Y along each bone, as confirmed by its nonterminal joints.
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

function applyPose(rig: Rig, pose: PreparedPose, display: Group, hand: Group) {
  const points = pose.points;
  const orientation = palmOrientation(points[0], points[5], points[17]);
  if (!orientation) return false;

  display.scale.set(pose.displayX, 1, 1);
  hand.position.copy(points[0]);
  hand.quaternion.copy(orientation).multiply(rig.inverseRestPalm);
  display.updateWorldMatrix(true, true);

  // Chains are ordered from palm to fingertip. Each child must use its
  // parent's newly posed transform, not the parent's previous-frame pose.
  for (const segment of rig.segments) {
    const parent = segment.bone.parent;
    if (!parent) continue;
    rig.direction.subVectors(points[segment.to], points[segment.from]);
    if (rig.direction.lengthSq() < 1e-10) continue;
    parent.updateWorldMatrix(true, false);

    // Full matrices preserve the solving frame across display reflections.
    rig.parentInverse.copy(parent.matrixWorld).invert().multiply(display.matrixWorld);
    rig.direction.transformDirection(rig.parentInverse);
    rig.adjustment.setFromUnitVectors(segment.restDirection, rig.direction);
    segment.bone.quaternion.copy(rig.adjustment).multiply(segment.restRotation);
  }
  hand.updateWorldMatrix(true, true);
  return true;
}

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

  useEffect(() => () => {
    rig.material.dispose();
    rig.outlineMaterial.dispose();
    const skeletons = new Set<SkinnedMesh['skeleton']>();
    rig.model.traverse((object) => {
      if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
    });
    skeletons.forEach(skeleton => skeleton.dispose());
  }, [rig]);

  useFrame((state) => {
    const display = displayRef.current;
    const hand = handRef.current;
    if (!display || !hand) return;
    const wrist = landmarks[0];
    const pose = wrist && Number.isFinite(wrist.x) && Number.isFinite(wrist.y)
      ? prepareHandPose(worldLandmarks, handedness)
      : null;
    if (pose) {
      // Keep the existing wrist control in the new camera's workspace.
      placement.current.pointer.set(1 - 2 * wrist.x, 1 - 2 * wrist.y);
      placement.current.ray.setFromCamera(placement.current.pointer, state.camera);
      placement.current.plane.setFromNormalAndCoplanarPoint(
        state.camera.getWorldDirection(placement.current.normal), HAND_PLANE_ORIGIN,
      );
      if (!placement.current.ray.ray.intersectPlane(placement.current.plane, placement.current.anchor)) return;
      display.quaternion.copy(state.camera.quaternion);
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
