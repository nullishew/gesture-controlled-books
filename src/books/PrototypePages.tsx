import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { Box3, Color, Group, Mesh, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { PageHTML } from '../components/Book';
import type { PageProps } from '../components/Book';

const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';

// Keeps the projection shaded inside and brighter along its silhouette.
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
        const material = new MeshStandardMaterial({ color: '#4c88a8', emissive: '#397ea7',
          emissiveIntensity: 0.05, roughness: 0.75, metalness: 0, transparent: true });
        material.onBeforeCompile = shader => {
          shader.uniforms.projectionRim = { value: new Color('#8bc9ed') };
          shader.fragmentShader = 'uniform vec3 projectionRim;\n' + shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
            outgoingLight = mix(outgoingLight, projectionRim, rim * 0.3);
            #include <opaque_fragment>
          `);
        };
        material.customProgramCacheKey = () => 'workbook-model-rim-v2';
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

export function FrontCover({ opacity }: PageProps): ReactElement {
  return <PageHTML opacity={opacity}><h1>Lorem ipsum</h1><p>{lorem}</p></PageHTML>;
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
