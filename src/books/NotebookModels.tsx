// Displays static hand poses, shape arrangements and unlabeled holographic line sculptures.
import { useEffect, useMemo } from 'react';
import type { ReactElement } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Box3, DoubleSide, Group, Mesh, MeshBasicMaterial, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { PageProps } from '../components/Book';
import { poseNotebookHand } from './notebookHandPose';
import type { SculpturePose } from './notebookHandPose';

type XYZ = [number, number, number];

// Shares the notebook model color and the book's existing page-turn fade envelope.
function useHologram({ opacity }: PageProps): MeshBasicMaterial {
  const material = useMemo(() => new MeshBasicMaterial({ color: '#38baff', transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: DoubleSide }), []);
  useFrame(() => { material.setValues({ opacity: opacity.current * 0.67, visible: opacity.current > 0.001 }); });
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

// Fits posed clones above their page; paired index fingertips meet at the center.
export function HandSculpture(props: PageProps & { pose: SculpturePose }): ReactElement {
  const { scene } = useLoader(GLTFLoader, `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`);
  const material = useHologram(props);
  const sculpture = useMemo(() => {
    const group = new Group();
    const first = poseNotebookHand(scene, props.pose);
    if (props.pose === 'touch') {
      for (const [hand, sign] of [[first, -1], [poseNotebookHand(scene, 'touch'), 1]] as const) {
        const placement = new Group();
        placement.rotation.z = sign * Math.PI / 2;
        placement.scale.x = sign === 1 ? -1 : 1;
        placement.add(hand.model);
        placement.updateMatrixWorld(true);
        const tip = hand.indexTip.clone().applyMatrix4(placement.matrix);
        placement.position.copy(tip).negate();
        group.add(placement);
      }
      group.rotation.z = Math.PI;
      group.rotateOnWorldAxis(new Vector3(1, 0, 0), Math.PI);
    } else {
      group.add(first.model);
      // Raise the fingers along the page normal so the hand stands above the sheet.
      group.rotation.set(Math.PI / 2, 0, 0);
      if (props.pose === 'ok') group.rotateOnWorldAxis(new Vector3(0, 0, 1), Math.PI / 6);
    }
    group.traverse(object => {
      if (object instanceof Mesh) {
        object.material = material;
        object.raycast = () => {};
        if (object instanceof SkinnedMesh) { object.frustumCulled = false; object.skeleton.update(); }
      }
    });
    group.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(group, true);
    const dimensions = bounds.getSize(new Vector3());
    const scale = Math.min(0.78 / dimensions.x, 0.9 / dimensions.y, (props.pose === 'touch' ? 0.45 : 0.9) / dimensions.z);
    return { group, scale, offset: bounds.getCenter(new Vector3()).negate(), depth: dimensions.z * scale };
  }, [scene, props.pose, material]);
  useEffect(() => () => {
    const skeletons = new Set<SkinnedMesh['skeleton']>();
    sculpture.group.traverse(object => { if (object instanceof SkinnedMesh) skeletons.add(object.skeleton); });
    skeletons.forEach(skeleton => skeleton.dispose());
  }, [sculpture]);
  return <group position={[0, 0.09, sculpture.depth / 2 + 0.09]} scale={sculpture.scale}>
    <group position={sculpture.offset}><primitive object={sculpture.group} dispose={null} /></group>
  </group>;
}

// Composes simple solids into six distinct arrangements in page-local space.
export function ShapeArrangement(props: PageProps & { kind: number }): ReactElement {
  const material = useHologram(props);
  const cube = (position: XYZ, size: number, rotation: XYZ = [0, 0, 0]): ReactElement => <mesh position={position} rotation={rotation} material={material}><boxGeometry args={[size, size, size]} /></mesh>;
  const ring = (position: XYZ, radius: number, rotation: XYZ = [0, 0, 0]): ReactElement => <mesh position={position} rotation={rotation} material={material}><torusGeometry args={[radius, 0.018, 12, 64]} /></mesh>;
  return <group position={[0, 0.08, 0.43]} rotation={[0.25, -0.25, 0.12]} name={`shape-arrangement:${props.kind}`}>
    {props.kind === 0 && <>{cube([0, -0.25, 0], 0.3, [0.1, 0.2, 0])}{cube([0.04, 0.02, 0.03], 0.24, [0, 0.55, 0.1])}{cube([-0.04, 0.25, 0.06], 0.18, [0.2, -0.2, 0.15])}</>}
    {props.kind === 1 && <>{ring([0, 0, 0], 0.34)}{ring([0, 0, 0], 0.25, [0.7, 0.3, 0])}{ring([0, 0, 0], 0.15, [1.3, -0.3, 0])}</>}
    {props.kind === 2 && <><mesh material={material}><sphereGeometry args={[0.17, 28, 20]} /></mesh>{Array.from({ length: 12 }, (_, i) => {
      const axis = Math.floor(i / 4), a = i % 2 ? 0.29 : -0.29, b = i % 4 < 2 ? -0.29 : 0.29;
      const position: XYZ = axis === 0 ? [0, a, b] : axis === 1 ? [a, 0, b] : [a, b, 0];
      return <mesh key={i} position={position} material={material}><boxGeometry args={axis === 0 ? [0.6, 0.015, 0.015] : axis === 1 ? [0.015, 0.6, 0.015] : [0.015, 0.015, 0.6]} /></mesh>;
    })}</>}
    {props.kind === 3 && <>{[-1, 0, 1].map((n, i) => <mesh key={n} position={[n * 0.22, i === 1 ? 0.1 : -0.12, n * 0.06]} rotation={[0.2, 0, n * -0.3]} material={material}><coneGeometry args={[0.12, i === 1 ? 0.58 : 0.38, 3 + i * 8]} /></mesh>)}</>}
    {props.kind === 4 && <>{Array.from({ length: 9 }, (_, i) => {
      const angle = Math.PI * i / 8;
      return <group key={i}>{cube([Math.cos(angle) * 0.34, Math.sin(angle) * 0.42 - 0.2, Math.sin(angle * 2) * 0.08], 0.12, [0.2, angle, angle / 2])}</group>;
    })}</>}
    {props.kind === 5 && <><mesh material={material}><sphereGeometry args={[0.21, 28, 20]} /></mesh>{ring([0, 0, 0], 0.34, [0.9, 0.3, 0])}{ring([0, 0, 0], 0.3, [-0.8, -0.4, 0])}</>}
  </group>;
}

// Draws a round line segment without depending on platform-specific WebGL line widths.
function Stroke({ from, to, material, radius = 0.006 }: { from: XYZ; to: XYZ; material: MeshBasicMaterial; radius?: number }): ReactElement {
  const start = new Vector3(...from), end = new Vector3(...to);
  const direction = end.clone().sub(start);
  const center = start.clone().add(end).multiplyScalar(0.5);
  const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.clone().normalize());
  return <mesh position={center} quaternion={rotation} material={material}><cylinderGeometry args={[radius, radius, direction.length(), 8]} /></mesh>;
}

// Presents exactly three strokes for y=x, orbital loops, or a folded wire surface.
export function MathSculpture(props: PageProps & { kind: number }): ReactElement {
  const material = useHologram(props);
  const surfacePoint = (x: number, y: number): XYZ => [x * 0.13, y * 0.13, Math.abs(x) * 0.075 + Math.sin(y * 1.1) * 0.07];
  return <group position={props.kind === 0 ? [-0.32, 0.05, 0.08] : [0, 0.05, 0.4]} rotation={props.kind === 0 ? [Math.PI / 2, 0, 0] : [0.3, -0.4, 0.15]} name={`math-sculpture:${props.kind}`}>
    {props.kind === 0 && <>
      <Stroke material={material} from={[0, 0, 0]} to={[0.64, 0, 0]} />
      <Stroke material={material} from={[0, 0, 0]} to={[0, 0.64, 0]} />
      <Stroke material={material} radius={0.009} from={[0, 0, 0]} to={[0.6, 0.6, 0]} />
    </>}
    {props.kind === 1 && <>{[0, 1, 2].map(i => <mesh key={i} rotation={[i * Math.PI / 3, i * 0.65, i * 0.3]} material={material}><torusGeometry args={[0.35, 0.007, 8, 80]} /></mesh>)}<mesh material={material}><octahedronGeometry args={[0.08]} /></mesh></>}
    {props.kind === 2 && <>{Array.from({ length: 7 }, (_, i) => i - 3).flatMap(x => Array.from({ length: 7 }, (_, j) => j - 3).flatMap(y => [
      ...(x < 3 ? [<Stroke key={`x${x},${y}`} material={material} radius={0.003} from={surfacePoint(x, y)} to={surfacePoint(x + 1, y)} />] : []),
      ...(y < 3 ? [<Stroke key={`y${x},${y}`} material={material} radius={0.003} from={surfacePoint(x, y)} to={surfacePoint(x, y + 1)} />] : []),
    ]))}</>}
  </group>;
}
