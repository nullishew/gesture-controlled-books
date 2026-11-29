import { Suspense } from "react";
import HandSkeleton from "../components/handSkeleton";
import type { TrackedHand } from "../hooks/useHandTracking";
import HandModel from "../components/handModel";



type SpellSceneProps = {
  hands: TrackedHand[];
};

export default function SpellScene({ hands }: SpellSceneProps) {
  return (
    <>
      <color attach="background" args={["#111827"]} />
      {hands.map((hand) => (
        <HandSkeleton key={hand.id} worldLandmarks={hand.worldLandmarks} />
      ))}

      <ambientLight intensity={1.5} />
      <directionalLight position={[1, 2, 3]} intensity={2} />

      <Suspense fallback={null}>
        {hands.map((hand) => (
          <HandModel
            key={hand.id}
            landmarks={hand.landmarks}
            worldLandmarks={hand.worldLandmarks}
            handedness={hand.handedness}
          />
        ))}
      </Suspense>
    </>
  );
}
