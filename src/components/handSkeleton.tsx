// Displays tracked hand joints and connections for inspection.
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Landmark } from "@mediapipe/tasks-vision";
import { BufferGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4 } from "three";

type Props = { worldLandmarks: Landmark[] };
// MediaPipe's 21 joints form five finger chains and a palm loop. These pairs index that joint array.
// Joint diagram: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models
const CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [17, 0],
];

// Prepares the joint and connection display.
export default function HandSkeleton({ worldLandmarks }: Props) {
  const groupRef = useRef<Group>(null);
  const jointsRef = useRef<InstancedMesh>(null);
  const linesRef = useRef<BufferGeometry>(null);
  const positions = useMemo(() => new Float32Array(CONNECTIONS.length * 6), []);
  const matrix = useMemo(() => new Matrix4(), []);
  const previous = useRef<Props["worldLandmarks"] | null>(null);

  // Updates the display from tracked joint positions.
  useFrame(() => {
    const group = groupRef.current;
    const joints = jointsRef.current;
    const geometry = linesRef.current;
    if (!group || !joints || !geometry) return;
    if (previous.current === worldLandmarks) return;
    previous.current = worldLandmarks;
    const valid =
      worldLandmarks.length === 21 &&
      worldLandmarks.every(
        (point) => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z),
      );
    group.visible = valid;
    if (!valid) return;
    // Update all sphere transforms and line endpoints together, then mark both GPU buffers dirty.
    worldLandmarks.forEach((point, index) => {
      matrix.makeTranslation(-point.x, -point.y, point.z);
      joints.setMatrixAt(index, matrix);
    });
    joints.instanceMatrix.needsUpdate = true;
    const attribute = geometry.getAttribute("position");
    CONNECTIONS.forEach(([a, b], index) => {
      const start = worldLandmarks[a];
      const end = worldLandmarks[b];
      attribute.setXYZ(index * 2, -start.x, -start.y, -start.z);
      attribute.setXYZ(index * 2 + 1, -end.x, -end.y, -end.z);
    });
    attribute.needsUpdate = true;
  });

  // Draws the joints and their connections.
  return (
    <group ref={groupRef} visible={false}>
      <instancedMesh ref={jointsRef} args={[undefined, undefined, 21]} frustumCulled={false}>
        <sphereGeometry args={[0.0025, 12, 8]} />
        <meshBasicMaterial color="#55ffbb" toneMapped={false} />
      </instancedMesh>
      <lineSegments frustumCulled={false}>
        <bufferGeometry ref={linesRef}>
          <bufferAttribute
            attach="attributes-position"
            args={[positions, 3]}
            usage={DynamicDrawUsage}
          />
        </bufferGeometry>
        <lineBasicMaterial color="white" toneMapped={false} />
      </lineSegments>
    </group>
  );
}
