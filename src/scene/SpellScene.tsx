import { Suspense } from "react";
import type { ReactElement } from "react";
import type { TrackedHand } from "../hooks/useHandTracking";
import HandModel from "../components/handModel";
import Book from "../components/Book";
import type { Workbook } from "../components/Book";

export type BookSlot = { book: Workbook | null };

type XYZ = [number, number, number];

// Fixed reading pose, also the future fallback when no steady hand is available.
const defaultBookPosition: XYZ = [0, 0.985, 0.350];
const defaultBookRotation: XYZ = [-0.280, 0, 0];

type SpellSceneProps = { hands: TrackedHand[]; slot: BookSlot };

export default function SpellScene({ hands, slot }: SpellSceneProps): ReactElement {
  return (
    <>
      <color attach="background" args={["#111827"]} />
      <ambientLight intensity={1.5} />
      <directionalLight position={[1, 2, 3]} intensity={2} />
      <Suspense fallback={null}>
        {slot.book && (
          <group position={defaultBookPosition} rotation={defaultBookRotation}>
            <Book book={slot.book} />
          </group>
        )}
        {hands.map((hand) => (
          <HandModel key={hand.id} landmarks={hand.landmarks} worldLandmarks={hand.worldLandmarks} handedness={hand.handedness} />
        ))}
      </Suspense>
    </>
  );
}
