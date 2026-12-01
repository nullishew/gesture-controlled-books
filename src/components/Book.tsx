/* oxlint-disable react/only-export-components */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactElement, ReactNode, RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Color, DoubleSide, ExtrudeGeometry, Group, MathUtils, Matrix4, MeshBasicMaterial, Shape, ShapeGeometry, Vector2, Vector3 } from 'three';
import type { Camera } from 'three';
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

export type BookMotion = {
  position: number; target: number; sheets: number[];
  open: boolean; spread: number; coverTime: number;
};

export function createBookMotion(count: number): BookMotion {
  return { position: 0, target: 0, sheets: Array(count).fill(0), open: true, spread: 0, coverTime: -Infinity };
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

export function setBookOpen(motion: BookMotion, open: boolean, time = performance.now()): void {
  if (motion.open === open) return;
  if (!open) motion.spread = clamp(motion.target, 0, motion.sheets.length);
  motion.open = open;
  motion.coverTime = time;
  motion.target = open ? motion.spread : -1;
}

export function canPage(motion: BookMotion, time = performance.now()): boolean {
  return motion.open && time - motion.coverTime > 180
    && bookPose(motion.position, motion.sheets.length).openness > 0.95;
}

export function requestPage(motion: BookMotion, direction: number, time = performance.now()): void {
  if (canPage(motion, time)) motion.target = clamp(motion.target + direction, 0, motion.sheets.length);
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
const cssScale = new Matrix4().makeScale(1000, 1000, 1000);

function BookHTML(): null {
  const { gl, size, camera } = useThree();
  const renderer = useMemo(() => new CSS3DRenderer(), []);
  const cssCamera = useMemo<Camera>(() => camera.clone(), [camera]);
  useLayoutEffect(() => { renderer.setSize(size.width, size.height); }, [renderer, size]);
  useEffect(() => {
    Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    gl.domElement.parentElement?.appendChild(renderer.domElement);
    return () => renderer.domElement.remove();
  }, [renderer, gl]);
  useFrame(({ scene, camera }) => {
    // Use pixel-sized CSS transforms without moving the WebGL scene.
    cssCamera.copy(camera, false);
    cssCamera.position.multiplyScalar(1000);
    renderer.render(scene, cssCamera);
  });
  return null;
}

export function PageHTML({ children, opacity }: PageProps & { children: ReactNode }): ReactElement {
  const object = useMemo(() => {
    const element = document.createElement('div');
    element.className = 'book-page';
    const object = new CSS3DObject(element);
    const matrix = new Matrix4();
    object.onBeforeRender = () => { matrix.copy(object.matrixWorld); object.matrixWorld.premultiply(cssScale); };
    object.onAfterRender = () => { object.matrixWorld.copy(matrix); };
    return object;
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

function panelShape(width: number, height: number, radius: number): Shape {
  const x = width / 2;
  const y = height / 2;
  return new Shape().moveTo(-x + radius, -y)
    .lineTo(x - radius, -y).quadraticCurveTo(x, -y, x, -y + radius)
    .lineTo(x, y - radius).quadraticCurveTo(x, y, x - radius, y)
    .lineTo(-x + radius, y).quadraticCurveTo(-x, y, -x, y - radius)
    .lineTo(-x, -y + radius).quadraticCurveTo(-x, -y, -x + radius, -y);
}

// Keeps the field translucent and puts the light in a soft gradient around its edges.
function panelMaterial(width: number, height: number, radius: number, opacity = 0.5): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, toneMapped: false });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      panelHalf: { value: new Vector2(width / 2, height / 2) }, panelRadius: { value: radius },
      panelBlue: { value: new Color('#21445b') }, panelViolet: { value: new Color('#353c56') },
      panelEdge: { value: new Color('#7eaccb') },
    });
    shader.vertexShader = 'varying vec2 panelPosition;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npanelPosition = position.xy;');
    shader.fragmentShader = 'varying vec2 panelPosition; uniform vec2 panelHalf; uniform float panelRadius;\nuniform vec3 panelBlue, panelViolet, panelEdge;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float tint = smoothstep(-0.65, 0.65, panelPosition.x + panelPosition.y * 0.45);
      vec2 corner = abs(panelPosition) - panelHalf + panelRadius;
      float edge = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - panelRadius;
      float halo = 1.0 - smoothstep(0.0, 0.055, abs(edge));
      float rim = 1.0 - smoothstep(0.0, 0.0025 + fwidth(edge), abs(edge));
      vec3 edgeColor = mix(panelEdge, panelViolet * 1.8, tint * 0.45);
      diffuseColor.rgb *= mix(mix(panelBlue, panelViolet, tint), edgeColor, halo * 0.35 + rim * 0.35);
      diffuseColor.a *= 0.65 + halo * 0.35;
      diffuseColor.a = mix(diffuseColor.a, 0.55, rim * 0.6);
    `);
  };
  material.customProgramCacheKey = () => 'workbook-field-v2';
  return material;
}

function BookPage({ Content, width = 1, height = PAGE_HEIGHT, position, back = false, cover = false,
  sample, onClick }: BookPageProps): ReactElement {
  const root = useRef<Group>(null);
  const content = useRef<Group>(null);
  const opacity = useRef(0);
  const scratch = useMemo(() => ({ normal: new Vector3(), point: new Vector3() }), []);
  const geometry = useMemo(() => new ShapeGeometry(panelShape(width, height, (cover ? 9 : 6) / 210), 8),
    [width, height, cover]);
  const material = useMemo(() => cover ? undefined : panelMaterial(width, height, 6 / 210), [width, height, cover]);
  useEffect(() => () => { geometry.dispose(); material?.dispose(); }, [geometry, material]);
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
    <mesh geometry={geometry} renderOrder={-100} onClick={onClick}>
      <meshBasicMaterial colorWrite={false} depthWrite={!cover} side={DoubleSide} />
    </mesh>
    <group ref={content} visible={false}>
    {!cover && <>
      <mesh geometry={geometry} material={material} position={[0, 0, 0.0002]} raycast={() => {}} />
      <mesh geometry={geometry} position={[0, 0, 0.0004]} receiveShadow raycast={() => {}}>
        <shadowMaterial color="#07121c" opacity={0.22} depthWrite={false} />
      </mesh>
    </>}
    {Content && <Content opacity={opacity} />}
    </group>
  </group>;
}

export type Workbook = {
  sheets: readonly { front?: PageContent; back?: PageContent }[];
  cover: { Front: PageContent; InsideFront?: PageContent; InsideBack?: PageContent; Back?: PageContent };
  motion: BookMotion;
};

function CoverBoard({ z }: { z: number }): ReactElement {
  const geometry = useMemo(() => {
    const bevel = 0.4 / 210;
    const board = new ExtrudeGeometry(panelShape(COVER_WIDTH, COVER_HEIGHT, 9 / 210), {
      depth: COVER_THICKNESS - 2 * bevel, bevelEnabled: true,
      bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8, steps: 1,
    });
    // Keep the bevel inside the existing cover bounds and hinge clearance.
    board.computeBoundingBox();
    const size = board.boundingBox!.getSize(new Vector3());
    board.scale(COVER_WIDTH / size.x, COVER_HEIGHT / size.y, COVER_THICKNESS / size.z);
    return board.center();
  }, []);
  const material = useMemo(() => {
    const face = panelMaterial(COVER_WIDTH, COVER_HEIGHT, 9 / 210, 0.24);
    face.depthWrite = true;
    return face;
  }, []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  return <group position={[COVER_WIDTH / 2, 0, z]}>
    <mesh geometry={geometry} raycast={() => {}}>
      <primitive object={material} attach="material-0" />
      <meshBasicMaterial attach="material-1" color="#597d9c" transparent opacity={0.35} toneMapped={false} />
    </mesh>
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
    if (point) requestPage(book.motion, point.x < 0 ? -1 : 1);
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
      <CoverBoard z={-outer} />
      <BookPage {...coverProps} Content={book.cover.InsideBack} position={[COVER_WIDTH / 2, 0, -outer + COVER_THICKNESS / 2]}
        sample={() => coverSample(false, true)} />
      <BookPage {...coverProps} Content={book.cover.Back} position={[COVER_WIDTH / 2, 0, -outer - COVER_THICKNESS / 2]} back
        sample={() => coverSample(false, false)} />
    </group>
    <mesh position={[0, 0, axis]} raycast={() => {}}>
      <boxGeometry args={[0.009, COVER_HEIGHT, outer * 2 + COVER_THICKNESS]} />
      <meshBasicMaterial color="#597d9c" transparent opacity={0.45} toneMapped={false} />
    </mesh>
    {book.sheets.map((sheet, index) => <BookSheet key={index} sheet={sheet} index={index} book={book} turn={turn} />)}
    <group ref={frontCover} position={[0, 0, axis]} name="front-cover">
      <CoverBoard z={outer} />
      <BookPage {...coverProps} Content={book.cover.Front} position={[COVER_WIDTH / 2, 0, outer + COVER_THICKNESS / 2]}
        sample={() => coverSample(true, false)} />
      <BookPage {...coverProps} Content={book.cover.InsideFront} position={[COVER_WIDTH / 2, 0, outer - COVER_THICKNESS / 2]} back
        sample={() => coverSample(true, true)} />
    </group>
  </group>;
}

export default memo(Book);
