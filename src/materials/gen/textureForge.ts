/**
 * Texture forge: generates tileable PBR texture sets on the GPU at startup (no image files).
 *
 * Each set is two RGBA8 textures:
 *   a = albedo.rgb (sRGB encoded) + height in alpha
 *   b = tangent normal.xy + roughness + cavity (1 = open, 0 = cavity)
 * rendered by a private WebGL2 context (so the library needs no renderer handle), read back and
 * wrapped in mip-mapped, anisotropic, repeating THREE.DataTextures. Sets are generated lazily
 * on first use and cached; `prewarmAll()` forces everything up front.
 */
import * as THREE from 'three';
import { NOISE_GLSL } from './noiseGlsl';
import { SURFACES_TECH, type SurfaceDef } from './surfacesTech';
import { GRUNGE_GLSL, SURFACES_NATURE } from './surfacesNature';

const SURFACES = { ...SURFACES_TECH, ...SURFACES_NATURE } satisfies Record<string, SurfaceDef>;

export type TextureSetId = keyof typeof SURFACES;
export const TEXTURE_SET_IDS = Object.keys(SURFACES) as TextureSetId[];

export interface TextureSet {
  id: TextureSetId;
  /** albedo (sRGB) + height (alpha). */
  a: THREE.DataTexture;
  /** normal.xy + roughness + cavity (linear). */
  b: THREE.DataTexture;
}

const VERT = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const fragHeader = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
struct S { vec3 col; float h; float rough; float cav; };
${NOISE_GLSL}`;

/** Pass 1 (one program per surface): evaluate the surface once per texel into float targets. */
const fragPbrMain = `
void main() {
  S s = surf(vUv);
  oA = vec4(s.col, s.h);
  oB = vec4(s.rough, s.cav, 0.0, 1.0);
}`;

const fragRawMain = `
void main() { oA = raw(vUv); oB = vec4(0.5, 1.0, 0.0, 1.0); }`;

/**
 * Pass 2 (one shared program): derive the normal from the float height field (central
 * differences with wrap-around, so it tiles), encode albedo to sRGB and pack to 8 bit.
 * Keeping the derivative out of pass 1 means each surface is compiled once, not five times
 * inlined — that is the difference between ~1.5 s and ~8 s of cold shader compilation.
 */
const FRAG_PACK = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
uniform sampler2D uA;
uniform sampler2D uB;
uniform float uRes;
uniform float uBump;
uniform int uRaw;
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hAt(ivec2 p) { int n = int(uRes); return texelFetch(uA, ivec2((p.x + n) % n, (p.y + n) % n), 0).a; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uA, p, 0);
  vec4 b = texelFetch(uB, p, 0);
  if (uRaw == 1) { oA = clamp(a, 0.0, 1.0); oB = vec4(0.5, 0.5, 0.5, 1.0); return; }
  // Sobel-weighted central differences: smoother than a plain 2-tap gradient
  float hx = (hAt(p + ivec2(1, 0)) - hAt(p - ivec2(1, 0))) * 2.0
    + hAt(p + ivec2(1, 1)) - hAt(p + ivec2(-1, 1)) + hAt(p + ivec2(1, -1)) - hAt(p + ivec2(-1, -1));
  float hy = (hAt(p + ivec2(0, 1)) - hAt(p - ivec2(0, 1))) * 2.0
    + hAt(p + ivec2(1, 1)) - hAt(p + ivec2(1, -1)) + hAt(p + ivec2(-1, 1)) - hAt(p + ivec2(-1, -1));
  vec3 n = normalize(vec3(-hx * 0.125 * uRes * uBump, -hy * 0.125 * uRes * uBump, 1.0));
  oA = vec4(toSrgb(a.rgb), clamp(a.a, 0.0, 1.0));
  oB = vec4(n.xy * 0.5 + 0.5, clamp(b.r, 0.0, 1.0), clamp(b.g, 0.0, 1.0));
}`;

function flatTexture(rgba: [number, number, number, number], srgb: boolean): THREE.DataTexture {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) data.set(rgba, i * 4);
  return wrap(data, 4, srgb);
}

function wrap(data: Uint8Array, size: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export class TextureForge {
  readonly size: number;
  private gl: WebGL2RenderingContext | null = null;
  private fboF: WebGLFramebuffer | null = null;
  private fbo8: WebGLFramebuffer | null = null;
  private texF: WebGLTexture[] = [];
  private vs: WebGLShader | null = null;
  private pack: WebGLProgram | null = null;
  private quad: WebGLBuffer | null = null;
  private failed = false;
  private sets = new Map<TextureSetId, TextureSet>();
  private grungeTex: THREE.DataTexture | null = null;
  /** Milliseconds spent generating so far (for diagnostics). */
  genMs = 0;

  constructor(size = 1024) {
    this.size = size;
  }

  private compile(gl: WebGL2RenderingContext, frag: string, label: string): WebGLProgram | null {
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, frag);
    gl.compileShader(fs);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, this.vs!);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(`[materials] texture generator "${label}" failed to compile:\n${gl.getShaderInfoLog(fs) ?? ''}\n${gl.getProgramInfoLog(prog) ?? ''}`);
      gl.deleteShader(fs);
      gl.deleteProgram(prog);
      return null;
    }
    gl.deleteShader(fs);
    return prog;
  }

  private init(): WebGL2RenderingContext | null {
    if (this.gl || this.failed) return this.gl;
    try {
      const canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(4, 4)
        : (document.createElement('canvas') as HTMLCanvasElement);
      const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: true, preserveDrawingBuffer: false }) as WebGL2RenderingContext | null;
      if (!gl) throw new Error('no webgl2');
      const N = this.size;
      // float targets keep the height field smooth enough to differentiate; fall back to 8 bit
      const floatOk = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
      const mkFbo = (internal: number): [WebGLFramebuffer, WebGLTexture[]] => {
        const fbo = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        const texs: WebGLTexture[] = [];
        for (let i = 0; i < 2; i++) {
          const tex = gl.createTexture()!;
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texStorage2D(gl.TEXTURE_2D, 1, internal, N, N);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, tex, 0);
          texs.push(tex);
        }
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo incomplete');
        return [fbo, texs];
      };
      const [fboF, texF] = mkFbo(floatOk ? gl.RGBA16F : gl.RGBA8);
      const [fbo8] = mkFbo(gl.RGBA8);
      const vs = gl.createShader(gl.VERTEX_SHADER)!;
      gl.shaderSource(vs, VERT);
      gl.compileShader(vs);
      this.vs = vs;
      const quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.viewport(0, 0, N, N);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      const pack = this.compile(gl, FRAG_PACK, 'pack');
      if (!pack) throw new Error('pack program failed');
      this.gl = gl;
      this.fboF = fboF;
      this.fbo8 = fbo8;
      this.texF = texF;
      this.pack = pack;
      this.quad = quad;
    } catch (err) {
      this.failed = true;
      this.gl = null;
      console.warn('[materials] texture forge unavailable, using flat fallback textures:', err);
    }
    return this.gl;
  }

  /** Run one generator; returns the two packed 8-bit images or null on failure. */
  private render(body: string, main: string, bump: number, raw: boolean, label: string): [Uint8Array, Uint8Array] | null {
    const gl = this.init();
    if (!gl || !this.pack) return null;
    const t0 = performance.now();
    const prog = this.compile(gl, `${fragHeader}\n${body}\n${main}`, label);
    if (!prog) return null;
    const N = this.size;
    // pass 1 → float targets
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboF);
    gl.useProgram(prog);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteProgram(prog);
    // pass 2 → packed 8-bit targets
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo8);
    gl.useProgram(this.pack);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texF[0]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texF[1]);
    gl.uniform1i(gl.getUniformLocation(this.pack, 'uA'), 0);
    gl.uniform1i(gl.getUniformLocation(this.pack, 'uB'), 1);
    gl.uniform1f(gl.getUniformLocation(this.pack, 'uRes'), N);
    gl.uniform1f(gl.getUniformLocation(this.pack, 'uBump'), bump);
    gl.uniform1i(gl.getUniformLocation(this.pack, 'uRaw'), raw ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const a = new Uint8Array(N * N * 4);
    const b = new Uint8Array(N * N * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, a);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, b);
    this.genMs += performance.now() - t0;
    return [a, b];
  }

  /** Get (generating on first use) a PBR texture set. */
  get(id: TextureSetId): TextureSet {
    let set = this.sets.get(id);
    if (set) return set;
    const def: SurfaceDef = SURFACES[id];
    const px = def ? this.render(def.glsl, fragPbrMain, def.bump, false, id) : null;
    if (px) {
      set = { id, a: wrap(px[0], this.size, true), b: wrap(px[1], this.size, false) };
    } else {
      set = { id, a: flatTexture([200, 200, 200, 128], true), b: flatTexture([128, 128, 128, 255], false) };
    }
    set.a.name = `ev_${id}_a`;
    set.b.name = `ev_${id}_b`;
    this.sets.set(id, set);
    return set;
  }

  /** Shared grunge masks: R chips, G scratches, B grime, A streaks (linear). */
  grunge(): THREE.DataTexture {
    if (!this.grungeTex) {
      const px = this.render(GRUNGE_GLSL, fragRawMain, 0, true, 'grunge');
      this.grungeTex = px ? wrap(px[0], this.size, false) : flatTexture([128, 0, 128, 0], false);
      this.grungeTex.name = 'ev_grunge';
    }
    return this.grungeTex;
  }

  /** Generate every set now (e.g. behind a loading screen). */
  prewarmAll(): void {
    this.grunge();
    for (const id of TEXTURE_SET_IDS) this.get(id);
  }

  dispose(): void {
    for (const s of this.sets.values()) {
      s.a.dispose();
      s.b.dispose();
    }
    this.sets.clear();
    this.grungeTex?.dispose();
    this.grungeTex = null;
    const gl = this.gl;
    if (gl) gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }
}
