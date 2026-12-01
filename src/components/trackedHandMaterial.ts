// Defines the tracked hand fill and outline.
import { AlwaysStencilFunc, BackSide, KeepStencilOp, MeshBasicMaterial, MeshStandardMaterial, NotEqualStencilFunc, ReplaceStencilOp, Vector2 } from "three";

const referenceFill = "#08152c";
const referenceOutline = "#298fdf";

// Creates a translucent fill above scene depth and marks its silhouette with stencil value 1.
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

// Draws expanded back faces only outside the fill's stencil mask. handModel clears the mask per hand.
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
  // Expand by one drawing-buffer pixel so the outline keeps its width at different viewing distances.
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
    // Keep the outline color independent of workspace lighting.
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = diffuseColor.rgb;
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => 'tracked-hand-outline-v6';
  return material;
}
