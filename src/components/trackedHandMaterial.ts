import { AlwaysStencilFunc, BackSide, KeepStencilOp, MeshBasicMaterial, MeshStandardMaterial, NotEqualStencilFunc, ReplaceStencilOp, Vector2 } from "three";

const referenceFill = "#08152c";
const referenceOutline = "#298fdf";

// Makes the hand see-through and keeps it visible over the book.
export function createTrackedHandMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color: referenceFill,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: AlwaysStencilFunc,
    stencilZPass: ReplaceStencilOp,
  });
}

// Adds a thin outline around the hand.
export function createTrackedHandOutline(): MeshStandardMaterial {
  const resolution = new Vector2(1, 1);
  const material = new MeshStandardMaterial({
    color: referenceOutline,
    side: BackSide, transparent: true, opacity: 0.75, toneMapped: false,
    depthTest: false, depthWrite: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: NotEqualStencilFunc,
    stencilFail: KeepStencilOp, stencilZFail: KeepStencilOp, stencilZPass: KeepStencilOp,
  });
  material.userData.resolution = resolution;
  material.onBeforeCompile = shader => {
    shader.uniforms.outlineResolution = { value: resolution };
    shader.vertexShader = 'uniform vec2 outlineResolution;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec2 direction = -transformedNormal.xy;
      float magnitude = length(direction);
      if (magnitude > 0.0001) {
        gl_Position.xy += direction / magnitude * gl_Position.w * 2.0 / outlineResolution;
      }
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = diffuseColor.rgb;
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => 'tracked-hand-outline-v6';
  return material;
}
