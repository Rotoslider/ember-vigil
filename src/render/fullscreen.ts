/** Full-screen triangle pass helpers for the post chain (GLSL ES 3.0 raw shaders). */
import * as THREE from 'three';

const TRI = new THREE.BufferGeometry();
TRI.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
TRI.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);

const CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export const FS_VERTEX = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

export const FS_HEADER = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
layout( location = 0 ) out highp vec4 outColor;
`;

export type Uniforms = Record<string, THREE.IUniform>;

export interface PassOptions {
  blending?: THREE.Blending;
  blendSrc?: THREE.BlendingSrcFactor;
  blendDst?: THREE.BlendingDstFactor;
  depthWrite?: boolean;
  colorWrite?: boolean;
  defines?: Record<string, string | number>;
}

/** One fragment shader drawn over a whole render target. */
export class FullscreenPass {
  readonly material: THREE.RawShaderMaterial;
  readonly uniforms: Uniforms;
  private mesh: THREE.Mesh;

  constructor(fragment: string, uniforms: Uniforms, opts: PassOptions = {}) {
    this.uniforms = uniforms;
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FS_VERTEX,
      fragmentShader: FS_HEADER + fragment,
      uniforms,
      defines: opts.defines ?? {},
      depthTest: opts.depthWrite === true,
      depthWrite: opts.depthWrite === true,
      depthFunc: THREE.AlwaysDepth,
      blending: opts.blending ?? THREE.NoBlending,
      toneMapped: false,
    });
    if (opts.blending === THREE.CustomBlending) {
      this.material.blendSrc = opts.blendSrc ?? THREE.OneFactor;
      this.material.blendDst = opts.blendDst ?? THREE.ZeroFactor;
    }
    if (opts.colorWrite === false) this.material.colorWrite = false;
    this.mesh = new THREE.Mesh(TRI, this.material);
    this.mesh.frustumCulled = false;
  }

  setDefine(name: string, value: string | number | undefined): void {
    const d = this.material.defines as Record<string, string | number>;
    if (value === undefined) {
      if (name in d) {
        delete d[name];
        this.material.needsUpdate = true;
      }
    } else if (d[name] !== value) {
      d[name] = value;
      this.material.needsUpdate = true;
    }
  }

  /** Draw into `target` (null = canvas). Does not clear. */
  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, CAM);
  }

  dispose(): void {
    this.material.dispose();
  }
}

export function makeTarget(
  w: number,
  h: number,
  opts: { type?: THREE.TextureDataType; format?: THREE.PixelFormat; filter?: THREE.MagnificationTextureFilter; depth?: boolean; samples?: number; name?: string } = {},
): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: opts.type ?? THREE.HalfFloatType,
    format: opts.format ?? THREE.RGBAFormat,
    minFilter: opts.filter ?? THREE.LinearFilter,
    magFilter: opts.filter ?? THREE.LinearFilter,
    depthBuffer: opts.depth ?? false,
    stencilBuffer: false,
    samples: opts.samples ?? 0,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
  });
  rt.texture.name = opts.name ?? 'ev.rt';
  rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping;
  return rt;
}
