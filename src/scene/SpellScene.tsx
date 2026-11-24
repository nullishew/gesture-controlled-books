import HandSkeleton from "../components/handSkeleton";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

type SpellSceneProps = {
  landmarks: NormalizedLandmark[];
};


export default function SpellScene({ landmarks }: SpellSceneProps) {
  return (
    <>
      <color attach="background" args={['#111827']} />
      <HandSkeleton landmarks={landmarks}/>
    </>
  );
}
