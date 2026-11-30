import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Box3, Group, Mesh, SkinnedMesh, Vector3 } from 'three';
import type { Material } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { PageHTML } from '../components/Book';
import type { PageProps } from '../components/Book';

const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';

// Uses the hand's original materials and fades it with the page.
function Hand({ opacity, size, position = [0, 0.12] }: PageProps & { size: number; position?: [number, number] }): ReactElement {
  const { scene } = useLoader(GLTFLoader, `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`);
  const model = useMemo(() => {
    const copy = new Group();
    copy.add(clone(scene));
    copy.rotation.set(-Math.PI / 2, 0, -0.16);
    copy.updateMatrixWorld(true);
    const materials: { material: Material; opacity: number }[] = [];
    copy.traverse(object => {
      if (object instanceof SkinnedMesh) object.skeleton.update();
      if (!(object instanceof Mesh)) return;
      const ownMaterial = (source: Material): Material => {
        const material = source.clone();
        material.transparent = true;
        materials.push({ material, opacity: source.opacity });
        return material;
      };
      object.material = Array.isArray(object.material) ? object.material.map(ownMaterial) : ownMaterial(object.material);
      object.raycast = () => {};
    });
    const bounds = new Box3().setFromObject(copy, true);
    const dimensions = bounds.getSize(new Vector3());
    const scale = size / Math.max(...dimensions.toArray());
    return { copy, materials, scale, offset: bounds.getCenter(new Vector3()).negate(), depth: dimensions.z * scale };
  }, [scene, size]);
  const modelRef = useRef(model);
  useLayoutEffect(() => { modelRef.current = model; }, [model]);
  useFrame(() => {
    for (const item of modelRef.current.materials) {
      item.material.setValues({ opacity: item.opacity * opacity.current, depthWrite: opacity.current > 0.99 });
    }
  });
  useEffect(() => () => {
    model.materials.forEach(item => item.material.dispose());
    model.copy.traverse(object => { if (object instanceof SkinnedMesh) object.skeleton.dispose(); });
  }, [model]);
  return <group position={[...position, model.depth / 2 + 0.005]}>
    <group scale={model.scale}><group position={model.offset}><primitive object={model.copy} dispose={null} /></group></group>
  </group>;
}

export function FrontCover({ opacity }: PageProps): ReactElement {
  return <PageHTML opacity={opacity}><h1>Lorem ipsum</h1><p>{lorem}</p></PageHTML>;
}

export function TextPage({ opacity }: PageProps): ReactElement {
  return <PageHTML opacity={opacity}><p>{lorem}</p><p>{lorem}</p></PageHTML>;
}

export function ModelPage({ opacity }: PageProps): ReactElement {
  return <>
    <Suspense fallback={null}><Hand opacity={opacity} size={0.6} /></Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">{lorem}</p></PageHTML>
  </>;
}

export function ModelsPage({ opacity }: PageProps): ReactElement {
  return <>
    <Suspense fallback={null}>
      <Hand opacity={opacity} size={0.4} position={[-0.17, 0.3]} />
      <Hand opacity={opacity} size={0.35} position={[0.18, -0.12]} />
    </Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p></PageHTML>
  </>;
}
