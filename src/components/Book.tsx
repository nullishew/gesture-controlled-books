/* oxlint-disable react/only-export-components */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactElement, ReactNode, RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { BoxGeometry, Color, DoubleSide, EdgesGeometry, Group, MathUtils, Vector3 } from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import './Book.css';

export const PAGE_WIDTH = 1;
export const PAGE_HEIGHT = 297 / 210;
export const SHEET_THICKNESS = 0.0002;
export const COVER_THICKNESS = 0.012;
// 0.15 inches (3.81 mm) of cover beyond the A4 fore-edge, top and bottom.
export const COVER_MARGIN = 3.81 / 210;
export const COVER_WIDTH = PAGE_WIDTH + COVER_MARGIN;
export const COVER_HEIGHT = PAGE_HEIGHT + COVER_MARGIN * 2;
export const BOARD_CLEARANCE = 0.0005;
const TURN_SECONDS = 1.05;
const COVER_SECONDS = 1.25;

export type BookMotion = { position: number; target: number; sheets: number[] };

export function createBookMotion(count: number): BookMotion {
  return { position: 0, target: 0, sheets: Array(count).fill(0) };
}

function clamp(value: number, low = 0, high = 1) {
  return Math.max(low, Math.min(high, value));
}

function smooth(value: number) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

export function requestTurn(motion: BookMotion, direction: number): void {
  motion.target = clamp(motion.target + direction, -1, motion.sheets.length + 1);
}

function advanceBook(motion: BookMotion, delta: number): void {
  const count = motion.sheets.length;
  const step = (value: number, target: number, distance: number): number => value < target
    ? Math.min(target, value + distance) : Math.max(target, value - distance);
  if (motion.position < 0) {
    motion.position = step(motion.position, motion.target < 0 ? -1 : 0, delta / COVER_SECONDS);
  } else if (motion.position > count) {
    motion.position = step(motion.position, motion.target > count ? count + 1 : count, delta / COVER_SECONDS);
  } else {
    let settled = true;
    motion.position = 0;
    for (let index = 0; index < count; index++) {
      const target = index < motion.target ? 1 : 0;
      motion.sheets[index] = step(motion.sheets[index], target, delta / TURN_SECONDS);
      motion.position += motion.sheets[index];
      if (motion.sheets[index] !== target) settled = false;
    }
    if (settled && (motion.target < 0 || motion.target > count)) {
      motion.position = step(motion.position, motion.target, delta / COVER_SECONDS);
    }
  }
}

export function bookPose(position: number, count: number) {
  const openness = smooth(position + 1) * smooth(count + 1 - position);
  const side = position > count ? 1 : 0;
  return {
    openness,
    side,
    frontAngle: side * Math.PI * (1 - openness) + Math.PI * openness,
    backAngle: side * Math.PI * (1 - openness),
  };
}

export function bindingAxis(count: number): number { return count * SHEET_THICKNESS / 2; }
function panelLayer(index: number, count: number): number {
  return (count - index - 0.5) * SHEET_THICKNESS - bindingAxis(count);
}
function sheetProgress(motion: BookMotion, index: number): number {
  return smooth(motion.sheets[index] ?? 0);
}

export type PageProps = { opacity: RefObject<number> };
export type PageContent = ComponentType<PageProps>;

// Keeps the HTML lined up with the book's camera and hinges.
function BookHTML(): null {
  const { gl, size } = useThree();
  const renderer = useMemo(() => new CSS3DRenderer(), []);
  useLayoutEffect(() => { renderer.setSize(size.width, size.height); }, [renderer, size]);
  useEffect(() => {
    Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    gl.domElement.parentElement?.appendChild(renderer.domElement);
    return () => renderer.domElement.remove();
  }, [renderer, gl]);
  useFrame(({ scene, camera }) => renderer.render(scene, camera));
  return null;
}

export function PageHTML({ children, opacity }: PageProps & { children: ReactNode }): ReactElement {
  const object = useMemo(() => {
    const element = document.createElement('div');
    element.className = 'book-page';
    return new CSS3DObject(element);
  }, []);
  const objectRef = useRef(object);
  useLayoutEffect(() => {
    const container = document.createElement('div');
    object.element.appendChild(container);
    const root = createRoot(container);
    root.render(children);
    return () => { container.remove(); queueMicrotask(() => root.unmount()); };
  }, [object, children]);
  useFrame(() => { objectRef.current.element.style.opacity = String(opacity.current); }, -0.5);
  return <primitive object={object} position={[0, 0, 0.003]} scale={1 / 768} />;
}

type BookPageProps = {
  Content?: PageContent;
  width?: number;
  height?: number;
  position: [number, number, number];
  back?: boolean;
  cover?: boolean;
  sample: () => { gap: number; progress: number };
  onClick: (event: ThreeEvent<MouseEvent>) => void;
};

function BookPage({ Content, width = 1, height = PAGE_HEIGHT, position, back = false, cover = false,
  sample, onClick }: BookPageProps): ReactElement {
  const root = useRef<Group>(null);
  const content = useRef<Group>(null);
  const opacity = useRef(0);
  const scratch = useMemo(() => ({ normal: new Vector3(), point: new Vector3() }), []);
  const uniforms = useMemo(() => ({ paper: { value: new Color('#24649d') }, height: { value: height } }), [height]);
  const outline = useMemo(() => new Float32Array([
    -width / 2, -height / 2, 0.00005, width / 2, -height / 2, 0.00005,
    width / 2, -height / 2, 0.00005, width / 2, height / 2, 0.00005,
    width / 2, height / 2, 0.00005, -width / 2, height / 2, 0.00005,
    -width / 2, height / 2, 0.00005, -width / 2, -height / 2, 0.00005,
  ]), [width, height]);
  useFrame(({ camera }) => {
    if (!root.current || !content.current) return;
    root.current.updateWorldMatrix(true, false);
    scratch.normal.set(0, 0, 1).transformDirection(root.current.matrixWorld);
    scratch.point.setFromMatrixPosition(root.current.matrixWorld).sub(camera.position).normalize();
    const { gap, progress } = sample();
    const exposure = MathUtils.smoothstep(-scratch.normal.dot(scratch.point), 0.015, 0.13)
      * MathUtils.smoothstep(gap, 0.00001, 0.025);
    opacity.current = exposure * (1 - MathUtils.smoothstep(Math.sin(progress * Math.PI), 0, 0.5));
    content.current.visible = exposure > 0.001;
  }, -1);
  return <group ref={root} position={position} rotation={[0, back ? Math.PI : 0, 0]}>
    <mesh renderOrder={-100} onClick={onClick}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial colorWrite={false} depthWrite side={DoubleSide} />
    </mesh>
    <group ref={content} visible={false}>
    {!cover && <mesh position={[0, 0, 0.0002]} raycast={() => {}}>
      <planeGeometry args={[width, height]} />
      <shaderMaterial uniforms={uniforms} transparent depthWrite={false} toneMapped={false}
        vertexShader={`varying vec2 pageUv;
          void main() { pageUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
        fragmentShader={`varying vec2 pageUv; uniform vec3 paper; uniform float height;
          void main() {
            float rows = pageUv.y * height * 145.0;
            float raster = 1.0 - smoothstep(0.12, 0.12 + fwidth(rows), abs(fract(rows) - 0.5));
            gl_FragColor = vec4(paper, 0.48 + raster * 0.06);
            #include <colorspace_fragment>
          }`} />
    </mesh>}
    <lineSegments raycast={() => {}}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[outline, 3]} /></bufferGeometry>
      <lineBasicMaterial color="#82b6ff" transparent opacity={cover ? 0.8 : 0.4} depthWrite={false} toneMapped={false} />
    </lineSegments>
    {Content && <Content opacity={opacity} />}
    </group>
  </group>;
}

export type Workbook = {
  sheets: readonly { front?: PageContent; back?: PageContent }[];
  cover: { Front: PageContent; InsideFront?: PageContent; InsideBack?: PageContent; Back?: PageContent };
  motion: BookMotion;
};

function CoverEdges({ z }: { z: number }): ReactElement {
  const geometry = useMemo(() => {
    const box = new BoxGeometry(COVER_WIDTH, COVER_HEIGHT, COVER_THICKNESS);
    const edges = new EdgesGeometry(box);
    box.dispose();
    return edges;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <group position={[COVER_WIDTH / 2, 0, z]}>
    <mesh raycast={() => {}}>
      <boxGeometry args={[COVER_WIDTH, COVER_HEIGHT, COVER_THICKNESS]} />
      <meshBasicMaterial attach="material-0" color="#1c4771" toneMapped={false} />
      <meshBasicMaterial attach="material-1" color="#1c4771" toneMapped={false} />
      <meshBasicMaterial attach="material-2" color="#1c4771" toneMapped={false} />
      <meshBasicMaterial attach="material-3" color="#1c4771" toneMapped={false} />
      <meshBasicMaterial attach="material-4" color="#102c4b" toneMapped={false} />
      <meshBasicMaterial attach="material-5" color="#102c4b" toneMapped={false} />
    </mesh>
    <lineSegments geometry={geometry} raycast={() => {}}>
      <lineBasicMaterial color="#82b6ff" transparent opacity={0.65} depthWrite={false} toneMapped={false} />
    </lineSegments>
  </group>;
}

function BookSheet({ sheet, index, book, turn }: {
  sheet: Workbook['sheets'][number]; index: number; book: Workbook; turn: (event: ThreeEvent<MouseEvent>) => void;
}): ReactElement {
  const hinge = useRef<Group>(null);
  const count = book.sheets.length;
  useFrame(() => {
    hinge.current?.rotation.set(0, -Math.PI * sheetProgress(book.motion, index), 0);
  }, -2);
  function sample(front: boolean): { gap: number; progress: number } {
    const progress = sheetProgress(book.motion, index);
    const pose = bookPose(book.motion.position, count);
    const before = index === 0 ? pose.frontAngle / Math.PI : sheetProgress(book.motion, index - 1);
    const after = index === count - 1 ? pose.backAngle / Math.PI : sheetProgress(book.motion, index + 1);
    return { gap: Math.PI * (front ? before - progress : progress - after), progress };
  }
  const layer = panelLayer(index, count);
  return <group ref={hinge} position={[0, 0, bindingAxis(count)]} name={`sheet:${index}`}>
    <BookPage Content={sheet.front}
      position={[PAGE_WIDTH / 2, 0, layer + SHEET_THICKNESS / 2]} sample={() => sample(true)} onClick={turn} />
    <BookPage Content={sheet.back} back
      position={[PAGE_WIDTH / 2, 0, layer - SHEET_THICKNESS / 2]} sample={() => sample(false)} onClick={turn} />
  </group>;
}

function Book({ book }: { book: Workbook }): ReactElement {
  const root = useRef<Group>(null);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReducedMotion(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const frontCover = useRef<Group>(null);
  const backCover = useRef<Group>(null);
  const count = book.sheets.length;
  const axis = bindingAxis(count);
  const outer = axis + BOARD_CLEARANCE + COVER_THICKNESS / 2;
  useFrame((_, delta) => {
    advanceBook(book.motion, Math.min(delta, 0.05) * (reducedMotion ? 3 : 1));
    const pose = bookPose(book.motion.position, count);
    frontCover.current?.rotation.set(0, -pose.frontAngle, 0);
    backCover.current?.rotation.set(0, -pose.backAngle, 0);
    if (root.current) root.current.position.x = -0.105 * (1 - pose.openness) * (pose.side ? -1 : 1);
  }, -3);
  function turn(event: ThreeEvent<MouseEvent>): void {
    event.stopPropagation();
    const point = root.current?.worldToLocal(event.point.clone());
    if (point) requestTurn(book.motion, point.x < 0 ? -1 : 1);
  }
  function coverSample(front: boolean, inside: boolean): { gap: number; progress: number } {
    const pose = bookPose(book.motion.position, count);
    const angle = front ? pose.frontAngle : pose.backAngle;
    const edge = front ? sheetProgress(book.motion, 0) * Math.PI : sheetProgress(book.motion, count - 1) * Math.PI;
    return { gap: inside ? (front ? angle - edge : edge - angle) : Math.PI,
      progress: angle / Math.PI };
  }
  const coverProps = { width: COVER_WIDTH, height: COVER_HEIGHT, cover: true, onClick: turn };
  return <group ref={root} position={[0, 0.095, 0.11]} scale={0.210} name="holographic-workbook">
    <BookHTML />
    <group ref={backCover} position={[0, 0, axis]} name="back-cover">
      <CoverEdges z={-outer} />
      <BookPage {...coverProps} Content={book.cover.InsideBack} position={[COVER_WIDTH / 2, 0, -outer + COVER_THICKNESS / 2]}
        sample={() => coverSample(false, true)} />
      <BookPage {...coverProps} Content={book.cover.Back} position={[COVER_WIDTH / 2, 0, -outer - COVER_THICKNESS / 2]} back
        sample={() => coverSample(false, false)} />
    </group>
    <mesh position={[0, 0, axis]} raycast={() => {}}>
      <boxGeometry args={[0.009, COVER_HEIGHT, outer * 2 + COVER_THICKNESS]} />
      <meshBasicMaterial color="#2871ab" toneMapped={false} />
    </mesh>
    {book.sheets.map((sheet, index) => <BookSheet key={index} sheet={sheet} index={index} book={book} turn={turn} />)}
    <group ref={frontCover} position={[0, 0, axis]} name="front-cover">
      <CoverEdges z={outer} />
      <BookPage {...coverProps} Content={book.cover.Front} position={[COVER_WIDTH / 2, 0, outer + COVER_THICKNESS / 2]}
        sample={() => coverSample(true, false)} />
      <BookPage {...coverProps} Content={book.cover.InsideFront} position={[COVER_WIDTH / 2, 0, outer - COVER_THICKNESS / 2]} back
        sample={() => coverSample(true, true)} />
    </group>
  </group>;
}

export default memo(Book);
