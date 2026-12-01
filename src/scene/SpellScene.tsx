import { createRef, Suspense, useEffect, useMemo } from "react";
import type { ReactElement } from "react";
import { useFrame } from '@react-three/fiber';
import { CanvasTexture, ExtrudeGeometry, MathUtils, Shape, SRGBColorSpace, VideoTexture } from 'three';
import type { Group, Mesh, MeshBasicMaterial } from 'three';
import type { BookTarget, BookView } from '../bookInteraction';
import type { TrackedHand } from "../hooks/useHandTracking";
import HandModel from "../components/handModel";
import Book from "../components/Book";
import { BookHTML, COVER_HEIGHT, COVER_WIDTH } from '../components/Book';
import type { Workbook } from "../components/Book";

export type BookSlot = { book: Workbook | null };
export type LibraryBook = { book: Workbook; home: number };

type XYZ = [number, number, number];

const bookPosition: XYZ = [0, 0.97, 0.18];
const bookRotation: XYZ = [-0.28, 0, 0];
const libraryCenters = [-0.47, -0.235, 0.235, 0.47];
const libraryHeight = 1.31;
const libraryScale = 0.78;
const railTop = libraryHeight - COVER_HEIGHT * 0.21 * libraryScale / 2;

function FurnitureBlock({ size, position, color = '#9da3aa' }: { size: XYZ; position: XYZ; color?: string }): ReactElement {
  const [width, height, depth] = size;
  const geometry = useMemo(() => {
    const radius = Math.min(0.002, width / 3, height / 3);
    const shape = new Shape().moveTo(-width / 2 + radius, -height / 2)
      .lineTo(width / 2 - radius, -height / 2).quadraticCurveTo(width / 2, -height / 2, width / 2, -height / 2 + radius)
      .lineTo(width / 2, height / 2 - radius).quadraticCurveTo(width / 2, height / 2, width / 2 - radius, height / 2)
      .lineTo(-width / 2 + radius, height / 2).quadraticCurveTo(-width / 2, height / 2, -width / 2, height / 2 - radius)
      .lineTo(-width / 2, -height / 2 + radius).quadraticCurveTo(-width / 2, -height / 2, -width / 2 + radius, -height / 2);
    return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 }).center();
  }, [width, height, depth]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={position} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={1} />
    </mesh>;
}

function BookDock(): ReactElement {
  return <group name="book-dock">
    <FurnitureBlock size={[1.20, 0.026, 0.22]} position={[0, railTop - 0.013, -0.58]} />
    <FurnitureBlock size={[1.20, 0.014, 0.012]} position={[0, railTop + 0.007, -0.476]} color="#747d87" />
  </group>;
}

function CameraMonitor({ video }: { video: HTMLVideoElement | null }): ReactElement {
  const idle = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 288;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#101923';
    context.fillRect(0, 0, 512, 288);
    context.strokeStyle = '#496783';
    context.lineWidth = 2;
    context.strokeRect(226, 92, 46, 32);
    context.beginPath();
    context.moveTo(272, 101);
    context.lineTo(289, 93);
    context.lineTo(289, 123);
    context.lineTo(272, 115);
    context.stroke();
    context.fillStyle = '#b3c9df';
    context.font = '24px Roboto';
    context.textAlign = 'center';
    context.fillText('Camera off', 256, 171);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, []);
  const live = useMemo(() => {
    if (!video) return null;
    const texture = new VideoTexture(video);
    texture.colorSpace = SRGBColorSpace;
    texture.repeat.x = -1;
    texture.offset.x = 1;
    return texture;
  }, [video]);
  useEffect(() => () => idle.dispose(), [idle]);
  useEffect(() => () => live?.dispose(), [live]);
  const aspect = video?.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
  const width = Math.min(0.232, 0.1305 * aspect);
  const height = Math.min(0.1305, 0.232 / aspect);
  return <group name="camera-monitor" position={[0, railTop + 0.111, -0.55]}>
    <FurnitureBlock size={[0.264, 0.168, 0.028]} position={[0, 0, 0]} color="#737e8a" />
    <mesh position={[0, 0.003, 0.0145]} raycast={() => {}}>
      <planeGeometry args={[0.24, 0.138]} />
      <meshBasicMaterial color="#050a10" toneMapped={false} />
    </mesh>
    <mesh name="camera-screen" position={[0, 0.003, 0.015]} raycast={() => {}}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial map={live ?? idle} toneMapped={false} />
    </mesh>
    <mesh position={[0.111, -0.075, 0.0145]} raycast={() => {}}>
      <circleGeometry args={[0.002, 12]} />
      <meshBasicMaterial color={video ? '#6cbfff' : '#475260'} toneMapped={false} />
    </mesh>
    <FurnitureBlock size={[0.027, 0.027, 0.025]} position={[0, -0.0975, -0.003]} color="#737e8a" />
    <FurnitureBlock size={[0.12, 0.006, 0.08]} position={[0, -0.108, 0.004]} color="#737e8a" />
  </group>;
}

// World-space grids keep the board and work plane readable as one coordinate space.
function WorkspaceGrid({ horizontal = false }: { horizontal?: boolean }): ReactElement {
  const lines = useMemo(() => {
    const minor: number[] = [];
    const major: number[] = [];
    const segment = (target: number[], x1: number, v1: number, x2: number, v2: number): void => {
      if (horizontal) target.push(x1, 0.6803, v1, x2, 0.6803, v2);
      else target.push(x1, v1, -0.697, x2, v2, -0.697);
    };
    const min = horizontal ? -0.7 : 0.68;
    const max = horizontal ? 1.1 : 3.2;
    for (let i = -85; i <= 85; i++) {
      const x = i * 0.035;
      segment(i % 5 === 0 ? major : minor, x, min, x, max);
    }
    for (let i = Math.ceil(min / 0.035); i <= Math.floor(max / 0.035); i++) {
      const v = i * 0.035;
      segment(i % 5 === 0 ? major : minor, -3, v, 3, v);
    }
    return [new Float32Array(minor), new Float32Array(major)];
  }, [horizontal]);
  return <group name={horizontal ? 'work-plane-grid' : 'backboard-grid'}>
    {lines.map((positions, index) => <lineSegments key={index} raycast={() => {}}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
      <lineBasicMaterial color={index ? '#3b4c60' : '#243242'} transparent
        opacity={index ? 0.3 : 0.18} depthWrite={false} toneMapped={false} />
    </lineSegments>)}
  </group>;
}

function Workspace(): ReactElement {
  return <group name="workspace">
    <mesh name="backboard" position={[0, 1.7, -0.71]} receiveShadow>
      <boxGeometry args={[6, 3, 0.02]} />
      <meshStandardMaterial color="#b7bcc2" roughness={1} />
    </mesh>
    <WorkspaceGrid />
    <mesh name="work-surface" position={[0, 0.665, 0.2]} receiveShadow>
      <boxGeometry args={[6, 0.03, 1.8]} />
      <meshStandardMaterial color="#a6adb5" roughness={1} />
    </mesh>
    <WorkspaceGrid horizontal />
  </group>;
}

type SpellSceneProps = { hands: TrackedHand[]; slot: BookSlot; view: BookView; library: LibraryBook[]; video: HTMLVideoElement | null };

export default function SpellScene({ hands, slot, view, library, video }: SpellSceneProps): ReactElement {
  const groups = useMemo(() => library.map(() => createRef<Group>()), [library]);
  const highlights = useMemo(() => library.map(() => createRef<Mesh>()), [library]);
  const reducedMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), []);
  const initial = useMemo(() => library.map(entry => ({
    position: (entry.book === slot.book ? bookPosition : [libraryCenters[entry.home], libraryHeight, -0.56]) as XYZ,
    rotation: entry.book === slot.book ? bookRotation : [0, 0, 0] as XYZ,
    scale: entry.book === slot.book ? 1 : libraryScale,
  })), [library, slot]);
  useFrame(({ camera }, delta) => {
    const speed = reducedMotion.matches ? Infinity : 12;
    const targets: BookTarget[] = [];
    for (let index = 0; index < library.length; index++) {
      const entry = library[index];
      const group = groups[index].current;
      if (!group) continue;
      const reading = entry.book === slot.book;
      const highlighted = !reading && (view.selecting === entry.book || view.hovered === entry.book);
      const destination = reading ? bookPosition : [libraryCenters[entry.home], libraryHeight + (view.selecting === entry.book ? 0.025 : 0), -0.56];
      for (const [axis, value] of destination.entries()) {
        const key = (['x', 'y', 'z'] as const)[axis];
        const next = MathUtils.damp(group.position[key], value, speed, delta);
        group.position.setComponent(axis, Math.abs(next - value) < 0.0001 ? value : next);
      }
      const scale = MathUtils.damp(group.scale.x, reading ? 1 : libraryScale, speed, delta);
      group.scale.setScalar(scale);
      const angle = MathUtils.damp(group.rotation.x, reading ? view.tilt : 0, speed, delta);
      group.rotation.set(Math.abs(angle - (reading ? view.tilt : 0)) < 0.0001 ? (reading ? view.tilt : 0) : angle, 0, 0);
      const highlight = highlights[index].current;
      if (highlight) {
        highlight.scale.setScalar(highlighted ? 1 : 0);
        (highlight.material as MeshBasicMaterial).setValues({ opacity: view.selecting === entry.book ? 0.7 : 0.32 });
      }
      targets.push({ book: entry.book, group, reading });
      if (reading) view.update(camera, group);
    }
    view.setTargets(targets);
  }, -4);
  return (
    <>
      <ambientLight intensity={0.12} />
      <directionalLight position={[-1.5, 4, 3]} intensity={0.12} castShadow
        shadow-mapSize={[1024, 1024]} shadow-radius={5} shadow-camera-left={-2} shadow-camera-right={2}
        shadow-camera-top={2} shadow-camera-bottom={-2} shadow-camera-near={0.1}
        shadow-camera-far={6} shadow-normalBias={0.001} shadow-bias={-0.0001} />
      <Suspense fallback={null}>
        <BookHTML />
        <Workspace />
        <BookDock />
        <CameraMonitor video={video} />
        <pointLight name="shelf-light" color="#4aabff" position={[0, 1.31, -0.40]}
          intensity={0.10} distance={1.3} decay={2} />
        {library.map((entry, index) => (
          <group key={index} ref={groups[index]} position={initial[index].position} rotation={initial[index].rotation} scale={initial[index].scale} name={`library-book:${index}`}>
            {entry.book === slot.book && <pointLight name="reading-book-light" color="#4aabff"
              position={[0, 0, 0.12]} intensity={0.35} distance={2} decay={2} />}
            <mesh ref={highlights[index]} position={[0, 0, -0.008]} scale={0} raycast={() => {}}>
              <planeGeometry args={[COVER_WIDTH * 0.21 + 0.012, COVER_HEIGHT * 0.21 + 0.012]} />
              <meshBasicMaterial color="#9cbcff" transparent opacity={0.32} depthWrite={false} toneMapped={false} />
            </mesh>
            <group position={[0, -0.095, -0.11]}>
              <Book book={entry.book} interactive={entry.book === slot.book && !view.tilting} />
            </group>
          </group>
        ))}
        {hands.map((hand) => (
          <HandModel key={hand.id} landmarks={hand.landmarks} worldLandmarks={hand.worldLandmarks} handedness={hand.handedness} />
        ))}
      </Suspense>
    </>
  );
}
