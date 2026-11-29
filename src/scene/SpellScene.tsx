import { Suspense } from "react";
import HandSkeleton from "../components/handSkeleton";
import type { Landmark } from "@mediapipe/tasks-vision";
import HandModel from "../components/handModel";



type SpellSceneProps = {
  worldLandmarks: Landmark[];
  handedness: "Left" | "Right" | null;
};

export default function SpellScene({ worldLandmarks, handedness }: SpellSceneProps) {
  return (
    <>
      <color attach="background" args={["#111827"]} />
      <HandSkeleton worldLandmarks={worldLandmarks} />

      <ambientLight intensity={1.5} />
      <directionalLight position={[1, 2, 3]} intensity={2} />

      <Suspense fallback={null}>
        <HandModel worldLandmarks={worldLandmarks} handedness={handedness} />
      </Suspense>
    </>
  );
}
