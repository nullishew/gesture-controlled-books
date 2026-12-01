// Provides sample workbook covers, text and model studies.
/* oxlint-disable react/only-export-components */
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Box3, Group, Mesh, MeshBasicMaterial, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createBookMotion, PageHTML } from '../components/Book';
import type { PageContent, PageProps, Workbook } from '../components/Book';

const introduction = 'A small collection of spatial studies. Turn the pages, compare the models and tilt the book to find another view.';

// Displays a hand study above the page.
function Hand({ opacity, size, position = [0, 0.12], rotation = [-1.05, 0.4, -0.2] }: PageProps & { size: number; position?: [number, number]; rotation?: [number, number, number] }): ReactElement {
  const [rx, ry, rz] = rotation;
  const { scene } = useLoader(GLTFLoader, `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`);
  // Prepares the study model and its appearance.
  const model = useMemo(() => {
    const copy = new Group();
    copy.add(clone(scene));
    copy.rotation.set(rx, ry, rz);
    copy.updateMatrixWorld(true);
    const materials: MeshBasicMaterial[] = [];
    copy.traverse(object => {
      if (object instanceof SkinnedMesh) object.skeleton.update();
      if (!(object instanceof Mesh)) return;
      object.castShadow = false;
      const ownMaterial = (): MeshBasicMaterial => {
        const material = new MeshBasicMaterial({ color: '#38baff',
          transparent: true, depthWrite: false, toneMapped: false });
        materials.push(material);
        return material;
      };
      object.material = Array.isArray(object.material) ? object.material.map(ownMaterial) : ownMaterial();
      object.raycast = () => {};
    });
    // Measure after rotation so the silhouette fits the requested size and sits above the page.
    const bounds = new Box3().setFromObject(copy, true);
    const dimensions = bounds.getSize(new Vector3());
    const scale = size / Math.max(...dimensions.toArray());
    return { copy, materials, scale, offset: bounds.getCenter(new Vector3()).negate(), depth: dimensions.z * scale };
  }, [scene, size, rx, ry, rz]);
  const modelRef = useRef(model);
  useLayoutEffect(() => { modelRef.current = model; }, [model]);
  // Fades the model with its page.
  useFrame(() => {
    modelRef.current.copy.visible = opacity.current > 0.001;
    for (const material of modelRef.current.materials) {
      material.setValues({ opacity: opacity.current * 0.67 });
    }
  });
  // Releases the study model resources.
  useEffect(() => () => {
    model.materials.forEach(material => material.dispose());
    model.copy.traverse(object => { if (object instanceof SkinnedMesh) object.skeleton.dispose(); });
  }, [model]);
  return <group position={[...position, 0]}>
    <group position={[0, 0, model.depth / 2 + size * 0.16]} scale={model.scale}>
      <group position={model.offset}><primitive object={model.copy} dispose={null} /></group>
    </group>
  </group>;
}

// Displays the sample cover.
export function FrontCover({ opacity, title = 'Spatial Workbook' }: PageProps & { title?: string }): ReactElement {
  return <PageHTML opacity={opacity}><div className="cover-content"><h1>{title}</h1><p>{introduction}</p></div></PageHTML>;
}

// Displays a sample text page.
export function TextPage({ opacity }: PageProps): ReactElement {
  return <PageHTML opacity={opacity}><h1>Look from another angle</h1><p>Pinch the reading book and move your hand up or down to adjust the view.</p><p>Swipe from the right side to move forward. Swipe from the left side to revisit a study.</p></PageHTML>;
}

// Displays one hand study and a caption.
export function ModelPage({ opacity }: PageProps): ReactElement {
  return <>
    <Suspense fallback={null}><Hand opacity={opacity} size={0.45} /></Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">{introduction}</p></PageHTML>
  </>;
}

// Displays two hand studies and a caption.
export function ModelsPage({ opacity }: PageProps): ReactElement {
  return <>
    <Suspense fallback={null}>
      <Hand opacity={opacity} size={0.4} position={[-0.17, 0.34]} />
      <Hand opacity={opacity} size={0.35} position={[0.18, -0.04]} />
    </Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">Compare the two silhouettes. Which details become clearer when you tilt the page?</p></PageHTML>
  </>;
}

// Displays simple solids above a study page.
function Solids({ opacity, kind, pair = false }: PageProps & { kind: number; pair?: boolean }): ReactElement {
  const material = useMemo(() => new MeshBasicMaterial({ color: '#38baff',
    transparent: true, depthWrite: false, toneMapped: false }), []);
  useFrame(() => material.setValues({ opacity: opacity.current * 0.67 }));
  useEffect(() => () => material.dispose(), [material]);
  const shape = (index: number): ReactElement => <mesh rotation={[0.35, 0.5, 0.15]}>
    {index % 4 === 0 ? <sphereGeometry args={[0.2, 32, 24]} />
      : index % 4 === 1 ? <boxGeometry args={[0.32, 0.32, 0.32]} />
      : index % 4 === 2 ? <coneGeometry args={[0.2, 0.4, 32]} />
      : <torusGeometry args={[0.15, 0.055, 16, 40]} />}
    <primitive object={material} attach="material" />
  </mesh>;
  return <group position={[0, 0.16, 0.27]}>
    {pair ? <>
      <group position={[-0.23, 0, 0]} scale={0.75}>{shape(kind)}</group>
      <group position={[0.23, 0, 0]} scale={0.75}>{shape(kind + 1)}</group>
    </> : shape(kind)}
  </group>;
}

// Creates distinct placeholder workbooks for paging and model inspection.
export function createPlaceholderBooks(): Workbook[] {
  const notes = [
    ['Point and line', 'A point marks a place. A line connects places and gives the eye a direction to follow.', 'Trace a line across the page. Imagine extending it beyond the edge.'],
    ['Plane and surface', 'A plane spreads in two directions. Its outline changes as the viewing angle changes.', 'Tilt the book and watch a rectangle become narrow, then wide again.'],
    ['Form and volume', 'A solid occupies space. Its silhouette shows only part of its shape.', 'Compare the visible outline with the volume you imagine behind it.'],
    ['Light and shadow', 'A change in shading helps reveal a surface that its outline cannot describe.', 'Find a face turned toward the light, then a face turned away.'],
    ['Axis and rotation', 'An axis gives a rotation its direction. The same form can present many different profiles.', 'Turn to an earlier study and compare it from a different tilt.'],
    ['Scale and distance', 'A small nearby object can occupy the same view as a larger object farther away.', 'Watch the shelf books grow as they approach the reading position.'],
  ];
  // Capture each page's index in a component that the book can mount as page content.
  const textPage = (index: number): PageContent => function NotesPage(props): ReactElement {
    const [title, description, prompt] = notes[index % notes.length];
    return <PageHTML {...props}><p className="page-number">FIELD NOTES / {String(index + 1).padStart(2, '0')}</p>
      <h1>{title}</h1><p>{description}</p><p>{prompt}</p>
      <p>Study {Math.floor(index / notes.length) + 1}. Pause here, change the viewing angle and compare what you notice with the previous page.</p>
    </PageHTML>;
  };
  const handPage = (index: number): PageContent => function HandPage(props): ReactElement {
    const views: [string, [number, number, number]][] = [
      ['Palm', [-1.05, 0.4, -0.2]], ['Back of the hand', [1.1, -0.4, 0.2]],
      ['Thumb side', [-0.8, 1.5, 0]], ['Little-finger side', [-0.8, -1.3, 0]],
      ['Fingertips', [0.2, 0.3, 0]], ['Wrist', [2.2, 0.3, 0]],
      ['Diagonal view', [-0.6, 0.8, 0.7]], ['Opposite diagonal', [-0.6, -0.8, -0.7]],
    ];
    const [label, rotation] = views[index % views.length];
    return <><Suspense fallback={null}><Hand {...props} size={0.52} rotation={rotation} /></Suspense>
      <PageHTML {...props}><p className="page-number">HAND STUDIES / {index + 1}</p>
        <p className="model-caption">{label}. Compare the palm, finger spacing and silhouette from this direction.</p></PageHTML></>;
  };
  const solidPage = (index: number, pair = false): PageContent => function SolidPage(props): ReactElement {
    const names = ['Sphere', 'Cube', 'Cone', 'Ring'];
    return <><Solids {...props} kind={index % 4} pair={pair} />
      <PageHTML {...props}><p className="page-number">{pair ? 'SHAPE PAIRS' : 'SOLID FORMS'} / {index + 1}</p>
        <p className="model-caption">{names[index % 4]}{pair ? ` and ${names[(index + 1) % 4]}` : ''}. Compare curved surfaces, flat faces and the spaces around them.</p></PageHTML></>;
  };
  // List faces in reading order. Each pair becomes the front and back of one physical sheet below.
  const definitions: { title: string; pages: PageContent[] }[] = [
    { title: 'Spatial Workbook', pages: [ModelPage, TextPage, ModelsPage, ModelPage] },
    { title: 'Field Notes', pages: Array.from({ length: 24 }, (_, index) => textPage(index)) },
    { title: 'Hand Studies', pages: Array.from({ length: 8 }, (_, index) => handPage(index)) },
    { title: 'Solid Forms', pages: Array.from({ length: 6 }, (_, index) => solidPage(index)) },
    { title: 'Shape Pairs', pages: Array.from({ length: 4 }, (_, index) => solidPage(index, true)) },
  ];
  return definitions.map(({ title, pages }) => {
    const sheets = Array.from({ length: pages.length / 2 }, (_, index) => ({ front: pages[index * 2], back: pages[index * 2 + 1] }));
    const Front = (props: PageProps): ReactElement => <FrontCover {...props} title={title} />;
    return { sheets, motion: createBookMotion(sheets.length), cover: { Front } };
  });
}
