import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

type HandSkeletonLandmarks = {
  landmarks: NormalizedLandmark[];
};

export default function HandSkeleton({ landmarks }: HandSkeletonLandmarks) {
  return (
    <group>
      {landmarks.map((point, index) => (
        <mesh
          key={index}
          position={[
            (0.5 - point.x) * 4,
            (0.5 - point.y) * 2.25,
            0,
          ]}
        >
          <sphereGeometry args={[0.025, 8, 8]} />
          <meshBasicMaterial color="#55ffbb" />
        </mesh>
      ))}
    </group>
  );
}