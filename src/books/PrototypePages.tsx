import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Box3, Group, Mesh, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { PageHTML } from '../components/Book';
import type { PageProps } from '../components/Book';

const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';

// The study model uses solid shading; transparency is only for page-turn fading.
function Hand({ opacity, size, position = [0, 0.12] }: PageProps & { size: number; position?: [number, number] }): ReactElement {
  const { scene } = useLoader(GLTFLoader, `${import.meta.env.BASE_URL}models/rigged_lowpoly_hand.glb`);
  const model = useMemo(() => {
    const copy = new Group();
    copy.add(clone(scene));
    // Show the palm and its thickness together in the reading pose.
    copy.rotation.set(-1.05, 0.4, -0.2);
    copy.updateMatrixWorld(true);
    const materials: MeshStandardMaterial[] = [];
    copy.traverse(object => {
      if (object instanceof SkinnedMesh) object.skeleton.update();
      if (!(object instanceof Mesh)) return;
      object.castShadow = true;
      const ownMaterial = (): MeshStandardMaterial => {
        const material = new MeshStandardMaterial({ color: '#237fc7', emissive: '#237fc7', emissiveIntensity: 0.7,
          roughness: 1, metalness: 0, transparent: true });
        materials.push(material);
        return material;
      };
      object.material = Array.isArray(object.material) ? object.material.map(ownMaterial) : ownMaterial();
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
    modelRef.current.copy.visible = opacity.current > 0.001;
    for (const material of modelRef.current.materials) {
      material.setValues({ opacity: opacity.current, depthWrite: opacity.current > 0.99 });
    }
  });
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

export function FrontCover({ opacity, title = 'Lorem ipsum' }: PageProps & { title?: string }): ReactElement {
  return <PageHTML opacity={opacity}><div className="cover-content"><h1>{title}</h1><p>{lorem}</p></div></PageHTML>;
}

export function TextPage({ opacity }: PageProps): ReactElement {
  return <PageHTML opacity={opacity}><p>{lorem}</p><p>{lorem}</p></PageHTML>;
}

export function ModelPage({ opacity }: PageProps): ReactElement {
  return <>
    <Suspense fallback={null}><Hand opacity={opacity} size={0.45} /></Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">{lorem}</p></PageHTML>
  </>;
}

export function ModelsPage({ opacity }: PageProps): ReactElement {
  return <>
    <Suspense fallback={null}>
      <Hand opacity={opacity} size={0.4} position={[-0.17, 0.34]} />
      <Hand opacity={opacity} size={0.35} position={[0.18, -0.04]} />
    </Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p></PageHTML>
  </>;
}
