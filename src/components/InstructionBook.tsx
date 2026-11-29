import { Suspense, useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Box3, CanvasTexture, Group, MeshBasicMaterial, MathUtils, SRGBColorSpace, Vector3 } from "three";
import type { Material, Mesh, SkinnedMesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import {
  PAGE_WIDTH, PAGE_HEIGHT, SHEET_THICKNESS, COVER_WIDTH, COVER_HEIGHT, COVER_THICKNESS, BOARD_CLEARANCE,
  createBookMotion, advanceBook, requestTurn, bookPose, bindingAxis, panelLayer, sheetProgress, spineSize,
} from "./bookGeometry";
import type { BookMotion } from "./bookGeometry";
import { bookTheme, bookControlStyle } from "./bookTheme";
import "./InstructionBook.css";

export type Page = Record<string, never>;

const handAsset = `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`;
useLoader.preload(GLTFLoader, handAsset);

function pageTexture(number: number, front: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = Math.round(768 * PAGE_HEIGHT / PAGE_WIDTH);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot create page-number textures.");
  context.fillStyle = bookTheme.page.color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = bookTheme.number.color;
  context.textAlign = "left";
  context.font = '300 52px "Segoe UI", Roboto, sans-serif';
  context.fillText(number === 1 ? "Hand / spatial study" : number === 2 ? "Workshop notes" : "Working notes", 54, number === 1 ? 740 : 90);
  context.font = '300 40px "Segoe UI", Roboto, sans-serif';
  const lines = number === 1
    ? ["Reference hand model.", "Palm, joints and proportions."]
    : number === 2
      ? ["Observe the form before defining an interaction.", "Record dimensions, movement and constraints.", "", "Material: virtual hand", "Study: articulation and spatial alignment"]
      : ["Use this space for observations and sketches.", "Compare the model with your working geometry."];
  let y = number === 1 ? 850 : 170;
  for (const line of lines) {
    let row = "";
    for (const word of line.split(" ")) {
      const next = row ? `${row} ${word}` : word;
      if (context.measureText(next).width > 660 && row) {
        context.fillText(row, 54, y);
        y += 54;
        row = word;
      } else row = next;
    }
    context.fillText(row, 54, y);
    y += 54;
  }
  context.font = bookTheme.number.font;
  context.textAlign = front ? "right" : "left";
  context.fillText(String(number), front ? 714 : 54, 1026);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function coverTexture(titled = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round(canvas.width * COVER_HEIGHT / COVER_WIDTH);
  const context = canvas.getContext("2d")!;
  const { width, height } = canvas;
  context.fillStyle = bookTheme.cover.color;
  context.fillRect(0, 0, width, height);
  // A quiet, regular grid with stronger divisions every five cells.
  const cell = width / 25;
  for (let i = 0; i <= Math.ceil(height / cell); i++) {
    context.strokeStyle = i % 5 === 0 ? "#70a9d5" : "#417dad";
    context.lineWidth = i % 5 === 0 ? 2 : 1.6;
    context.beginPath();
    context.moveTo(0, i * cell); context.lineTo(width, i * cell);
    if (i <= 25) { context.moveTo(i * cell, 0); context.lineTo(i * cell, height); }
    context.stroke();
  }
  if (titled) {
    context.fillStyle = bookTheme.cover.color;
    context.fillRect(68, 142, width - 136, 272);
    context.fillStyle = "#ecf7ff";
    context.font = '300 92px "Segoe UI", Roboto, sans-serif';
    context.fillText("Spatial", 98, 252);
    context.fillText("Workbook", 98, 362);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function HandPreview({ motion, count }: { motion: RefObject<BookMotion>; count: number }) {
  const { scene } = useLoader(GLTFLoader, handAsset);
  const root = useRef<Group>(null);
  const opacity = useRef(0);
  const model = useMemo(() => {
    const copy = new Group();
    copy.add(clone(scene));
    copy.rotation.x = -Math.PI / 2;
    copy.updateMatrixWorld(true);
    const materials: { material: Material; opacity: number }[] = [];
    copy.traverse((object) => {
      if ("isSkinnedMesh" in object) (object as SkinnedMesh).skeleton.update();
      if (!("isMesh" in object)) return;
      const mesh = object as Mesh;
      const ownMaterial = (source: Material) => {
        const material = source.clone();
        materials.push({ material, opacity: source.opacity });
        material.transparent = true;
        material.opacity = 0;
        return material;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(ownMaterial) : ownMaterial(mesh.material);
    });
    const bounds = new Box3().setFromObject(copy, true);
    const size = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    const scale = 0.7 / Math.max(size.x, size.y, size.z);
    return { copy, scale, offset: center.negate(), materials };
  }, [scene]);
  useEffect(() => () => model.materials.forEach(({ material }) => material.dispose()), [model]);
  useFrame((_, delta) => {
    const cover = bookPose(motion.current.position, count).frontAngle / Math.PI;
    const page = sheetProgress(motion.current, 0);
    const exposure = MathUtils.smoothstep(cover, 0.25, 0.8)
      * (1 - MathUtils.smoothstep(page, 0, 0.6));
    opacity.current = MathUtils.damp(opacity.current, exposure, 14, delta);
    model.materials.forEach(({ material, opacity: original }) => {
      material.opacity = original * opacity.current;
      material.depthWrite = opacity.current > 0.98;
    });
    if (root.current) root.current.visible = opacity.current > 0.001;
  });
  return <group ref={root} visible={false} position={[0.52, 0.08, 0.36]} scale={model.scale}>
    <group position={model.offset}><primitive object={model.copy} dispose={null} /></group>
  </group>;
}

type SheetProps = {
  index: number;
  count: number;
  open: boolean;
  motion: RefObject<BookMotion>;
  book: RefObject<Group | null>;
  edgeMaterial: MeshBasicMaterial;
};

function Sheet({ index, count, open, motion, book, edgeMaterial }: SheetProps) {
  const hinge = useRef<Group>(null);
  const front = useMemo(() => pageTexture(index * 2 + 1, true), [index]);
  const back = useMemo(() => pageTexture(index * 2 + 2, false), [index]);
  const materials = useMemo(() => [
    edgeMaterial, edgeMaterial, edgeMaterial, edgeMaterial,
    new MeshBasicMaterial({ map: front, toneMapped: false }),
    new MeshBasicMaterial({ map: back, toneMapped: false }),
  ], [edgeMaterial, front, back]);

  useEffect(() => () => {
    front.dispose(); back.dispose(); materials[4].dispose(); materials[5].dispose();
  }, [front, back, materials]);

  useFrame(() => {
    hinge.current?.rotation.set(0, -Math.PI * sheetProgress(motion.current, index), 0);
  });

  return (
    <group ref={hinge} position={[0, 0, bindingAxis(count)]}>
      <mesh position={[PAGE_WIDTH / 2, 0, panelLayer(index, count)]} material={materials}
        onClick={(event) => {
          event.stopPropagation();
          const point = book.current?.worldToLocal(event.point.clone());
          if (open && point) requestTurn(motion.current, point.x < 0 ? -1 : 1, count);
        }}>
        <boxGeometry args={[PAGE_WIDTH, PAGE_HEIGHT, SHEET_THICKNESS]} />
      </mesh>
    </group>
  );
}

type ModelProps = { pages: readonly Page[]; open: boolean; onClosed: () => void };

function BookModel({ pages, open, onClosed }: ModelProps) {
  const root = useRef<Group>(null);
  const frontCover = useRef<Group>(null);
  const backCover = useRef<Group>(null);
  const motion = useRef(createBookMotion(pages.length));
  const { viewport, camera, size } = useThree();
  const frame = viewport.getCurrentViewport(camera, new Vector3(0, 0, 0.5), size);
  const scale = Math.min(frame.width / 2.6, frame.height / 1.85) * 0.9;
  const axis = bindingAxis(pages.length);
  const spine = spineSize(pages.length);
  const outer = axis + BOARD_CLEARANCE + COVER_THICKNESS / 2;
  const grid = useMemo(() => coverTexture(true), []);
  const innerGrid = useMemo(() => coverTexture(), []);
  const shell = useMemo(() => new MeshBasicMaterial({ map: grid, toneMapped: false }), [grid]);
  const edge = useMemo(() => new MeshBasicMaterial(bookTheme.edge), []);
  const lining = useMemo(() => new MeshBasicMaterial({ map: innerGrid, toneMapped: false }), [innerGrid]);
  const hingeMaterial = useMemo(() => new MeshBasicMaterial(bookTheme.spine), []);
  const paperEdge = useMemo(() => new MeshBasicMaterial(bookTheme.pageEdge), []);
  const frontMaterials = useMemo(() => [edge, edge, edge, edge, shell, lining], [edge, shell, lining]);
  const backMaterials = useMemo(() => [edge, edge, edge, edge, lining, shell], [edge, shell, lining]);

  useEffect(() => () => {
    shell.dispose(); edge.dispose(); lining.dispose(); hingeMaterial.dispose(); paperEdge.dispose(); grid.dispose(); innerGrid.dispose();
  }, [shell, edge, lining, hingeMaterial, paperEdge, grid, innerGrid]);

  useFrame((state, delta) => {
    const closed = advanceBook(motion.current, open, pages.length, Math.min(delta, 0.05));
    const pose = bookPose(motion.current.position, pages.length);
    frontCover.current?.rotation.set(0, -pose.frontAngle, 0);
    backCover.current?.rotation.set(0, -pose.backAngle, 0);
    if (closed) onClosed();
    if (!motion.current.dismissed) state.invalidate();
  }, -1);

  return (
    <group ref={root} position={[0, 0.02, 0.5]} rotation={[-0.7, 0, 0]} scale={scale}>
      <group ref={backCover} position={[0, 0, axis]}>
        <mesh material={backMaterials} position={[COVER_WIDTH / 2, 0, -outer]}
          onClick={(event) => { event.stopPropagation(); if (open) requestTurn(motion.current, 1, pages.length); }}>
          <boxGeometry args={[COVER_WIDTH, COVER_HEIGHT, COVER_THICKNESS]} />
        </mesh>
      </group>
      <group position={[0, 0, axis]}>
        <mesh material={hingeMaterial}>
          <boxGeometry args={[spine.width, COVER_HEIGHT, spine.depth]} />
        </mesh>
      </group>
      {pages.map((_, index) => (
        <Sheet key={index} index={index} count={pages.length} open={open} motion={motion} book={root} edgeMaterial={paperEdge} />
      ))}
      <Suspense fallback={null}><HandPreview motion={motion} count={pages.length} /></Suspense>
      <group ref={frontCover} position={[0, 0, axis]}>
        <mesh material={frontMaterials} position={[COVER_WIDTH / 2, 0, outer]}
          onClick={(event) => { event.stopPropagation(); if (open) requestTurn(motion.current, -1, pages.length); }}>
          <boxGeometry args={[COVER_WIDTH, COVER_HEIGHT, COVER_THICKNESS]} />
        </mesh>
      </group>
    </group>
  );
}

// Rendered inside the application's existing Canvas and scene.
export function BookOverlay({ pages, open, onClosed }: ModelProps) {
  const { viewport, camera, size } = useThree();
  const frame = viewport.getCurrentViewport(camera, new Vector3(0, 0, 0.35), size);
  return <>
    <mesh position={[0, 0, 0.35]} renderOrder={-1} onClick={(event) => event.stopPropagation()}>
      <planeGeometry args={[frame.width, frame.height]} />
      <meshBasicMaterial color="#000000" transparent opacity={0.62} depthWrite={false} />
    </mesh>
    <BookModel pages={pages} open={open} onClosed={onClosed} />
  </>;
}

type Props = { open: boolean; visible: boolean; onOpen: () => void; onClose: () => void };

export default function InstructionBook({ open, visible, onOpen, onClose }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const wasVisible = useRef(false);
  useEffect(() => {
    if (visible || wasVisible.current) button.current?.focus();
    wasVisible.current = visible;
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [visible, onClose]);
  return <button ref={button} className="book-cue" style={bookControlStyle}
    onClick={visible ? onClose : onOpen} disabled={visible && !open} aria-expanded={visible}>
    {visible ? "Close book" : "Open book"}
  </button>;
}
