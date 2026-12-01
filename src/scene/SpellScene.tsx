import { Suspense, useRef } from "react";
import type { ReactElement } from "react";
import { useFrame } from '@react-three/fiber';
import { MathUtils } from 'three';
import type { Group } from 'three';
import type { BookView } from '../bookInteraction';
import type { TrackedHand } from "../hooks/useHandTracking";
import HandModel from "../components/handModel";
import Book from "../components/Book";
import type { Workbook } from "../components/Book";

export type BookSlot = { book: Workbook | null };

type XYZ = [number, number, number];

const bookPosition: XYZ = [0, 1.07, 0.48];
const bookRotation: XYZ = [-0.28, 0, 0];

type SpellSceneProps = { hands: TrackedHand[]; slot: BookSlot; view: BookView };

export default function SpellScene({ hands, slot, view }: SpellSceneProps): ReactElement {
  const bookGroup = useRef<Group>(null);
  useFrame(({ camera }, delta) => {
    if (bookGroup.current) {
      const angle = MathUtils.damp(bookGroup.current.rotation.x, view.tilt, 18, delta);
      bookGroup.current.rotation.x = Math.abs(angle - view.tilt) < 0.0001 ? view.tilt : angle;
    }
    view.update(camera, bookGroup.current);
  }, -4);
  return (
    <>
      <color attach="background" args={["#080c17"]} />
      <ambientLight intensity={1.2} />
      <directionalLight position={[-1, 3, 2]} intensity={2.4} castShadow
        shadow-mapSize={[2048, 2048]} shadow-camera-left={-2} shadow-camera-right={2}
        shadow-camera-top={2} shadow-camera-bottom={-2} shadow-camera-near={0.1}
        shadow-camera-far={6} shadow-normalBias={0.001} shadow-bias={-0.0001} shadow-radius={4} />
      <Suspense fallback={null}>
        {slot.book && (
          <group ref={bookGroup} position={bookPosition} rotation={bookRotation}>
            <group position={[0, -0.095, -0.11]}><Book book={slot.book} /></group>
          </group>
        )}
        {hands.map((hand) => (
          <HandModel key={hand.id} landmarks={hand.landmarks} worldLandmarks={hand.worldLandmarks} handedness={hand.handedness} />
        ))}
      </Suspense>
    </>
  );
}
