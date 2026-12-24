/**
 * HDR frame graph.
 *
 *   shadows + stage A (everything except FX/DISTORTION/DEBUG) → rtScene (MSAA, half-float, depth)
 *   depth copy (soft particles)  ·  GTAO + bilateral blur
 *   combine: scene × AO → rtHdr, scene depth → rtHdr depth
 *   stage B (FX + DEBUG layers) → rtHdr            (never touches shadows, AO or the depth copy)
 *   distortion layer → rtDistort (rg = uv offset)   ·  volumetric shafts  ·  DoF  ·  bloom pyramid
 *   composite (refraction, fringe, shafts, bloom, exposure, grade, tone map, vignettes) → sRGB
 *   SMAA / FXAA  →  present (upscale, CAS sharpen, grain, dither)
 */
import * as THREE from 'three';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { LAYERS, type PostFxApi } from '../core/engine';
import { clamp, clamp01, damp } from '../core/util';
import type { AtmoFrame, SkyLook } from './atmosphere';
import type { CascadedShadows } from './Csm';
import { FullscreenPass, makeTarget } from './fullscreen';
import { evGlobals, G, setGW } from './globals';
import type { QualityTier } from './quality';
import {
  BILATERAL_FRAG, BLOOM_DOWN_FRAG, BLOOM_PREFILTER_FRAG, BLOOM_UP_FRAG, COMBINE_FRAG, COMPOSITE_FRAG, DEPTH_COPY_FRAG,
  DEPTH_FILL_FRAG, DOF_FRAG, FINAL_FRAG, FXAA_FRAG, GTAO_FRAG, VOLUMETRIC_FRAG,
} from './shaders/post.glsl';

const MASK_SPECIAL = (1 << LAYERS.FX) | (1 << LAYERS.DISTORTION) | (1 << LAYERS.DEBUG) | (1 << LAYERS.SHADOW_ONLY);
const MASK_A = (0xffffffff & ~MASK_SPECIAL) | 0;
const MASK_B = ((1 << LAYERS.FX) | (1 << LAYERS.DEBUG)) | 0;
const MASK_D = (1 << LAYERS.DISTORTION) | 0;

export type TonemapMode = 'agx' | 'aces';
export type DebugView = 'none' | 'ao' | 'shafts' | 'bloom' | 'distortion';

export interface FrameInputs {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  dt: number;
  time: number;
  atmo: AtmoFrame;
  look: SkyLook;
  csm: CascadedShadows;
  /** View depth that should be in focus for the DoF pass. */
  focusDist: number;
  /** Any visible object on LAYERS.DISTORTION this frame. */
  hasDistortion: boolean;
}

export class PostPipeline implements PostFxApi {
  /** Internal (scaled) resolution. */
  width = 1;
  height = 1;
  /**
   * Part of the width and height the opaque scene is drawn at (the frame-rate governor). The targets keep their size and a
   * corner of them is used: making new ones takes a third of a second. The depth copy and the AO combine enlarge the
   * scene again; effects, interface marks and everything after them stay at full resolution.
   */
  sceneScale = 1;
  /** Draw calls of the scene stages (shadows + A + B + distortion) in the last frame. */
  sceneCalls = 0;
  sceneTriangles = 0;
  tonemap: TonemapMode = 'agx';
  debug: DebugView = 'none';
  /** GPU profiler hook: called with the name of the pass that starts now. */
  mark: (pass: string) => void = () => undefined;
  /** Art-direction constants (tweakable from dev pages). */
  readonly tune = {
    aoRadius: 1.7, aoPower: 1.55, aoStrength: 1.0,
    bloomThreshold: 1.0, bloomKnee: 0.65, bloomBase: 0.85,
    chroma: 0.0012, grain: 0.011, shaftDensity: 0.35, shaftAniso: 0.45, shaftMaxDist: 190,
    dofMaxRadius: 8,
  };

  private tier: QualityTier;
  private rtScene: THREE.WebGLRenderTarget;
  private rtHdr: THREE.WebGLRenderTarget;
  private rtDepthCopy: THREE.WebGLRenderTarget;
  private rtAO: THREE.WebGLRenderTarget;
  private rtAOb: THREE.WebGLRenderTarget;
  private rtVol: THREE.WebGLRenderTarget;
  private rtVolB: THREE.WebGLRenderTarget;
  private rtDistort: THREE.WebGLRenderTarget;
  private rtDof: THREE.WebGLRenderTarget;
  private rtLdrA: THREE.WebGLRenderTarget;
  private rtLdrB: THREE.WebGLRenderTarget;
  private bloomDown: THREE.WebGLRenderTarget[] = [];
  private bloomUp: THREE.WebGLRenderTarget[] = [];
  private black: THREE.DataTexture;

  private pDepthCopy: FullscreenPass;
  private pDepthFill: FullscreenPass;
  private pGtao: FullscreenPass;
  private pBlur: FullscreenPass;
  private pCombine: FullscreenPass;
  private pVol: FullscreenPass;
  private pBloomPre: FullscreenPass;
  private pBloomDown: FullscreenPass;
  private pBloomUp: FullscreenPass;
  private pDof: FullscreenPass;
  private pComposite: FullscreenPass;
  private pFxaa: FullscreenPass;
  private pFinal: FullscreenPass;
  private smaa: SMAAPass;
  private proj = new THREE.Vector4();
  private part = new THREE.Vector4(1, 1, 1, 1);
  private scaled = false;
  private distortCleared = false;

  // PostFx state
  private flashColor = new THREE.Color();
  private flashIntensity = 0;
  private flashDur = 0.35;
  private flashT = 1;
  private danger = 0;
  private dangerShown = 0;
  private powerLoss = 0;
  private powerLossShown = 0;
  private pulseV = 0;
  private bloomStrength = 1;
  private dofAmount = 0.22;
  private dofShown = 0.22;

  constructor(private renderer: THREE.WebGLRenderer, tier: QualityTier) {
    this.tier = tier;
    const depthTex = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    depthTex.name = 'ev.sceneDepth';
    this.rtScene = makeTarget(1, 1, { depth: true, samples: tier.msaa, name: 'ev.scene' });
    this.rtScene.depthTexture = depthTex;
    this.rtHdr = makeTarget(1, 1, { depth: true, name: 'ev.hdr' });
    this.rtDepthCopy = makeTarget(1, 1, { type: THREE.FloatType, format: THREE.RedFormat, filter: THREE.NearestFilter, name: 'ev.depthCopy' });
    this.rtAO = makeTarget(1, 1, { type: THREE.UnsignedByteType, name: 'ev.ao' });
    this.rtAOb = makeTarget(1, 1, { type: THREE.UnsignedByteType, name: 'ev.aoBlur' });
    this.rtVol = makeTarget(1, 1, { name: 'ev.vol' });
    this.rtVolB = makeTarget(1, 1, { name: 'ev.volBlur' });
    this.rtDistort = makeTarget(1, 1, { depth: true, name: 'ev.distort' });
    this.rtDof = makeTarget(1, 1, { name: 'ev.dof' });
    this.rtLdrA = makeTarget(1, 1, { type: THREE.UnsignedByteType, name: 'ev.ldrA' });
    this.rtLdrB = makeTarget(1, 1, { type: THREE.UnsignedByteType, name: 'ev.ldrB' });
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.black.needsUpdate = true;

    const T = (v: THREE.Texture | null = null): THREE.IUniform => ({ value: v });
    const depth = this.rtScene.depthTexture;
    const proj = { value: this.proj };
    const evG = { value: evGlobals };

    const part = { value: this.part };
    this.pDepthCopy = new FullscreenPass(DEPTH_COPY_FRAG, { tDepth: T(depth), uPart: part });
    this.pDepthFill = new FullscreenPass(DEPTH_FILL_FRAG, { tDepth: T(depth) }, { depthWrite: true, colorWrite: false });
    this.pGtao = new FullscreenPass(GTAO_FRAG, {
      tDepth: T(depth), uProj: proj, uInvRes: { value: new THREE.Vector2() }, uAoRes: { value: new THREE.Vector2() },
      uRadius: { value: 1.6 }, uPower: { value: 1.5 }, uSlices: { value: 3 }, uSteps: { value: 5 },
    });
    this.pBlur = new FullscreenPass(BILATERAL_FRAG, { tInput: T(), tDepth: T(depth), uProj: proj, uDir: { value: new THREE.Vector2() }, uSharp: { value: 1 } });
    this.pCombine = new FullscreenPass(
      COMBINE_FRAG,
      { tScene: T(this.rtScene.texture), tDepth: T(depth), tAO: T(this.rtAO.texture), uAoStrength: { value: 1 }, uAoColor: { value: new THREE.Vector3(0.012, 0.016, 0.03) }, uProj: proj, uPart: part, evG },
      { depthWrite: true },
    );
    this.pVol = new FullscreenPass(VOLUMETRIC_FRAG, {
      tDepth: T(depth), tShadow0: T(), tShadow1: T(), tShadow2: T(), tShadow3: T(),
      uShadowMat: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
      uSteps: { value: 32 }, uDensity: { value: 0.001 }, uMaxDist: { value: 400 }, uProj: proj, evG,
    });
    this.pBloomPre = new FullscreenPass(BLOOM_PREFILTER_FRAG, { tInput: T(this.rtHdr.texture), uTexel: { value: new THREE.Vector2() }, uThreshold: { value: new THREE.Vector4(1, 0.5, 1, 40) } });
    this.pBloomDown = new FullscreenPass(BLOOM_DOWN_FRAG, { tInput: T(), uTexel: { value: new THREE.Vector2() } });
    this.pBloomUp = new FullscreenPass(BLOOM_UP_FRAG, { tLow: T(), tHigh: T(), uTexel: { value: new THREE.Vector2() }, uSpread: { value: 1 } });
    this.pDof = new FullscreenPass(DOF_FRAG, {
      tScene: T(this.rtHdr.texture), tDepth: T(depth), uInvRes: { value: new THREE.Vector2() }, uFocus: { value: 60 }, uAmount: { value: 0 },
      uMaxRadius: { value: 10 }, uProj: proj,
    });
    this.pComposite = new FullscreenPass(COMPOSITE_FRAG, {
      tScene: T(this.rtHdr.texture), tBloom: T(this.black), tVol: T(this.black), tDof: T(this.black), tDistort: T(this.rtDistort.texture), tDebug: T(this.rtAO.texture), tDepth: T(depth), uProj: proj, uVolMaxDist: { value: this.tune.shaftMaxDist },
      uInvRes: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uTime: { value: 0 }, uExposure: { value: 1 }, uBloom: { value: 1 },
      uShaft: { value: new THREE.Vector4() }, uFx: { value: new THREE.Vector4() }, uFlash: { value: new THREE.Vector4() },
      uGradeA: { value: new THREE.Vector4(1, 1, 0, 0) }, uLift: { value: new THREE.Vector3() }, uGamma: { value: new THREE.Vector3(1, 1, 1) },
      uGain: { value: new THREE.Vector3(1, 1, 1) }, uPowerLoss: { value: 0 }, uTonemap: { value: 0 }, uDebug: { value: 0 }, evG,
    });
    this.pFxaa = new FullscreenPass(FXAA_FRAG, { tInput: T(this.rtLdrA.texture), uInvRes: { value: new THREE.Vector2() } });
    this.pFinal = new FullscreenPass(FINAL_FRAG, { tInput: T(this.rtLdrB.texture), uInvRes: { value: new THREE.Vector2() }, uSharpen: { value: 0.2 }, uGrain: { value: 0.02 }, uTime: { value: 0 } });
    this.smaa = new SMAAPass();
    this.smaa.clear = true;
    this.applyTier();
  }

  /** Raw scene depth (R channel, 0–1 non-linear) of the opaque stage; safe to sample from any layer. */
  get depthTexture(): THREE.Texture {
    return this.rtDepthCopy.texture;
  }

  setTier(tier: QualityTier): void {
    this.tier = tier;
    this.applyTier();
    this.allocate();
  }

  private applyTier(): void {
    const t = this.tier;
    if (this.rtScene.samples !== t.msaa) {
      this.rtScene.samples = t.msaa;
      this.rtScene.dispose();
    }
    this.pCombine.setDefine('USE_AO', t.aoScale > 0 ? 1 : undefined);
    this.pComposite.setDefine('USE_VOL', t.volScale > 0 ? 1 : undefined);
    this.pComposite.setDefine('USE_DOF', t.dof ? 1 : undefined);
    this.pGtao.uniforms.uSlices.value = t.aoSlices;
    this.pGtao.uniforms.uSteps.value = t.aoSteps;
    this.pVol.uniforms.uSteps.value = t.volSteps;
  }

  /** Later passes read the scene's own depth, or the enlarged copy of it. */
  private useScaled(on: boolean): void {
    if (on === this.scaled) return;
    this.scaled = on;
    const depth = on ? this.rtDepthCopy.texture : this.rtScene.depthTexture;
    for (const p of [this.pDepthFill, this.pGtao, this.pBlur, this.pCombine, this.pVol, this.pDof, this.pComposite]) p.uniforms.tDepth.value = depth;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(8, Math.round(width));
    const h = Math.max(8, Math.round(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.allocate();
  }

  private allocate(): void {
    const w = this.width, h = this.height, t = this.tier;
    this.rtScene.setSize(w, h);
    this.rtHdr.setSize(w, h);
    this.rtDepthCopy.setSize(w, h);
    const aw = Math.max(4, Math.round(w * (t.aoScale || 0.5))), ah = Math.max(4, Math.round(h * (t.aoScale || 0.5)));
    this.rtAO.setSize(aw, ah);
    this.rtAOb.setSize(aw, ah);
    const vw = Math.max(4, Math.round(w * (t.volScale || 0.25))), vh = Math.max(4, Math.round(h * (t.volScale || 0.25)));
    this.rtVol.setSize(vw, vh);
    this.rtVolB.setSize(vw, vh);
    const hw = Math.max(4, w >> 1), hh = Math.max(4, h >> 1);
    this.rtDistort.setSize(hw, hh);
    this.rtDof.setSize(hw, hh);
    this.rtLdrA.setSize(w, h);
    this.rtLdrB.setSize(w, h);
    this.smaa.setSize(w, h);
    this.distortCleared = false;
    // bloom pyramid
    for (const rt of [...this.bloomDown, ...this.bloomUp]) rt.dispose();
    this.bloomDown = [];
    this.bloomUp = [];
    let bw = hw, bh = hh;
    for (let i = 0; i < t.bloomMips && bw >= 4 && bh >= 4; i++) {
      this.bloomDown.push(makeTarget(bw, bh, { name: `ev.bloomD${i}` }));
      this.bloomUp.push(makeTarget(bw, bh, { name: `ev.bloomU${i}` }));
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
  }

  // ─────────────────────────────────────────────── PostFxApi
  flash(color: string, intensity: number, durationSec = 0.35): void {
    const remaining = this.flashIntensity * (1 - this.flashT);
    if (intensity >= remaining) {
      this.flashColor.set(color);
      this.flashIntensity = intensity;
      this.flashDur = Math.max(0.03, durationSec);
      this.flashT = 0;
    }
  }
  setDanger(v: number): void {
    this.danger = clamp01(v);
  }
  setPowerLoss(v: number): void {
    this.powerLoss = clamp01(v);
  }
  pulse(strength: number): void {
    this.pulseV = clamp(this.pulseV + strength, 0, 1.6);
  }
  setBloom(strength: number): void {
    this.bloomStrength = Math.max(0, strength);
  }
  setDof(amount: number): void {
    this.dofAmount = clamp01(amount);
  }

  // ─────────────────────────────────────────────── frame
  render(f: FrameInputs): void {
    const r = this.renderer;
    const { scene, camera } = f;
    const t = this.tier;
    const w = this.width, h = this.height;
    const userMask = camera.layers.mask;
    const pe = camera.projectionMatrix.elements;
    this.proj.set(camera.near, camera.far, pe[0], pe[5]);

    // animate fx state
    this.flashT = Math.min(1, this.flashT + f.dt / this.flashDur);
    this.pulseV *= Math.exp(-f.dt * 5.5);
    if (this.pulseV < 0.002) this.pulseV = 0;
    this.dangerShown = damp(this.dangerShown, this.danger, 5, f.dt);
    this.powerLossShown = damp(this.powerLossShown, this.powerLoss, 2.2, f.dt);
    this.dofShown = damp(this.dofShown, this.dofAmount, 4, f.dt);

    // ── shadows + stage A
    const sw = Math.min(w, Math.round(w * this.sceneScale)), sh = Math.min(h, Math.round(h * this.sceneScale));
    this.useScaled(sw < w || sh < h);
    this.part.set(sw / w, sh / h, w, h);
    this.rtScene.viewport.set(0, 0, sw, sh);
    setGW(G.RAY_X, 1 / sw);
    setGW(G.RAY_Y, 1 / sh);
    camera.layers.mask = MASK_A;
    r.shadowMap.autoUpdate = true;
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    r.render(scene, camera);
    r.shadowMap.autoUpdate = false;
    setGW(G.RAY_X, 1 / w);
    setGW(G.RAY_Y, 1 / h);

    // ── depth copy for soft particles
    this.mark('depth');
    this.pDepthCopy.render(r, this.rtDepthCopy);

    // ── ambient occlusion
    this.mark('ao');
    if (t.aoScale > 0) {
      const g = this.pGtao.uniforms;
      (g.uInvRes.value as THREE.Vector2).set(1 / w, 1 / h);
      (g.uAoRes.value as THREE.Vector2).set(this.rtAO.width, this.rtAO.height);
      g.uRadius.value = this.tune.aoRadius;
      g.uPower.value = this.tune.aoPower;
      this.pGtao.render(r, this.rtAO);
      const b = this.pBlur.uniforms;
      b.uSharp.value = 1;
      b.tInput.value = this.rtAO.texture;
      (b.uDir.value as THREE.Vector2).set(1 / this.rtAO.width, 0);
      this.pBlur.render(r, this.rtAOb);
      b.tInput.value = this.rtAOb.texture;
      (b.uDir.value as THREE.Vector2).set(0, 1 / this.rtAO.height);
      this.pBlur.render(r, this.rtAO);
      this.pCombine.uniforms.uAoStrength.value = this.tune.aoStrength;
    }

    // ── combine (also transfers depth so FX depth-test against the scene)
    this.mark('combine');
    this.pCombine.render(r, this.rtHdr);

    // ── stage B: FX + debug gizmos
    this.mark('fx');
    camera.layers.mask = MASK_B;
    r.setRenderTarget(this.rtHdr);
    r.render(scene, camera);

    // ── distortion buffer
    this.mark('distort');
    if (f.hasDistortion) {
      r.setRenderTarget(this.rtDistort);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      this.pDepthFill.render(r, this.rtDistort);
      camera.layers.mask = MASK_D;
      r.setRenderTarget(this.rtDistort);
      r.render(scene, camera);
      this.distortCleared = false;
    } else if (!this.distortCleared) {
      r.setRenderTarget(this.rtDistort);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      this.distortCleared = true;
    }
    camera.layers.mask = userMask;
    this.sceneCalls = r.info.render.calls;
    this.sceneTriangles = r.info.render.triangles;

    // ── volumetric light shafts
    this.mark('shafts');
    const c = this.pComposite.uniforms;
    const shaftStrength = f.look.n.shafts;
    const useVol = t.volScale > 0 && shaftStrength > 0.002 && f.atmo.keyIntensity > 0.01;
    if (useVol) {
      const v = this.pVol.uniforms;
      const names = ['tShadow0', 'tShadow1', 'tShadow2', 'tShadow3'];
      const mats = v.uShadowMat.value as THREE.Matrix4[];
      for (let i = 0; i < 4; i++) {
        const l = f.csm.lights[Math.min(i, f.csm.active - 1)];
        v[names[i]].value = l.shadow.map?.depthTexture ?? null;
        mats[i].copy(l.shadow.matrix);
      }
      v.uDensity.value = f.atmo.fogDensity * this.tune.shaftDensity;
      v.uMaxDist.value = this.tune.shaftMaxDist;
      this.pVol.render(r, this.rtVol);
      const b = this.pBlur.uniforms;
      b.uSharp.value = 0.6;
      b.tInput.value = this.rtVol.texture;
      (b.uDir.value as THREE.Vector2).set(1.5 / this.rtVol.width, 0);
      this.pBlur.render(r, this.rtVolB);
      b.tInput.value = this.rtVolB.texture;
      (b.uDir.value as THREE.Vector2).set(0, 1.5 / this.rtVol.height);
      this.pBlur.render(r, this.rtVol);
      c.tVol.value = this.rtVol.texture;
      const sc = f.atmo.shaftColor;
      (c.uShaft.value as THREE.Vector4).set(sc[0] * shaftStrength, sc[1] * shaftStrength, sc[2] * shaftStrength, this.tune.shaftAniso);
    } else {
      c.tVol.value = this.black;
      (c.uShaft.value as THREE.Vector4).set(0, 0, 0, 0);
    }

    // ── depth of field / tilt-shift
    this.mark('dof');
    if (t.dof && this.dofShown > 0.004) {
      const d = this.pDof.uniforms;
      (d.uInvRes.value as THREE.Vector2).set(1 / w, 1 / h);
      d.uFocus.value = f.focusDist;
      d.uAmount.value = this.dofShown;
      d.uMaxRadius.value = this.tune.dofMaxRadius * (h / 1080);
      this.pDof.render(r, this.rtDof);
      c.tDof.value = this.rtDof.texture;
    } else {
      c.tDof.value = this.black;
    }

    // ── bloom pyramid
    this.mark('bloom');
    const n = this.bloomDown.length;
    const exposure = f.atmo.exposure;
    if (n > 0) {
      const p = this.pBloomPre.uniforms;
      (p.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
      (p.uThreshold.value as THREE.Vector4).set(this.tune.bloomThreshold, this.tune.bloomKnee, exposure, 48);
      this.pBloomPre.render(r, this.bloomDown[0]);
      const dn = this.pBloomDown.uniforms;
      for (let i = 1; i < n; i++) {
        dn.tInput.value = this.bloomDown[i - 1].texture;
        (dn.uTexel.value as THREE.Vector2).set(1 / this.bloomDown[i - 1].width, 1 / this.bloomDown[i - 1].height);
        this.pBloomDown.render(r, this.bloomDown[i]);
      }
      const up = this.pBloomUp.uniforms;
      let low = this.bloomDown[n - 1];
      for (let i = n - 2; i >= 0; i--) {
        up.tLow.value = low.texture;
        up.tHigh.value = this.bloomDown[i].texture;
        (up.uTexel.value as THREE.Vector2).set(1 / low.width, 1 / low.height);
        this.pBloomUp.render(r, this.bloomUp[i]);
        low = this.bloomUp[i];
      }
      c.tBloom.value = low.texture;
      c.uBloom.value = (this.tune.bloomBase * this.bloomStrength * f.look.n.bloom) / n;
    } else {
      c.tBloom.value = this.black;
      c.uBloom.value = 0;
    }

    // ── composite
    this.mark('composite');
    const ln = f.look.n, lc = f.look.c;
    (c.uInvRes.value as THREE.Vector2).set(1 / w, 1 / h);
    c.uAspect.value = w / h;
    c.uTime.value = f.time;
    c.uExposure.value = exposure;
    (c.uFx.value as THREE.Vector4).set(this.tune.chroma, this.pulseV, ln.vignette, this.dangerShown);
    const fl = this.flashIntensity * (1 - this.flashT) * (1 - this.flashT);
    (c.uFlash.value as THREE.Vector4).set(this.flashColor.r, this.flashColor.g, this.flashColor.b, fl);
    (c.uGradeA.value as THREE.Vector4).set(ln.saturation, ln.contrast, ln.temperature, ln.tint);
    (c.uLift.value as THREE.Vector3).fromArray(lc.lift);
    (c.uGamma.value as THREE.Vector3).fromArray(lc.gamma);
    (c.uGain.value as THREE.Vector3).fromArray(lc.gain);
    c.uPowerLoss.value = this.powerLossShown;
    c.uTonemap.value = this.tonemap === 'agx' ? 0 : 1;
    c.uDebug.value = this.debug === 'ao' ? 1 : this.debug === 'shafts' ? 2 : this.debug === 'bloom' ? 3 : this.debug === 'distortion' ? 4 : 0;
    this.pComposite.render(r, this.rtLdrA);

    // ── anti-aliasing
    this.mark('aa');
    if (t.aa === 'smaa') {
      r.setClearColor(0x000000, 0);
      this.smaa.render(r, this.rtLdrB, this.rtLdrA, f.dt, false);
    } else {
      (this.pFxaa.uniforms.uInvRes.value as THREE.Vector2).set(1 / w, 1 / h);
      this.pFxaa.render(r, this.rtLdrB);
    }

    // ── present
    this.mark('present');
    const fin = this.pFinal.uniforms;
    (fin.uInvRes.value as THREE.Vector2).set(1 / w, 1 / h);
    fin.uSharpen.value = t.sharpen;
    fin.uGrain.value = this.tune.grain;
    fin.uTime.value = f.time;
    this.pFinal.render(r, null);
    r.shadowMap.autoUpdate = true;
  }

  dispose(): void {
    const rts = [this.rtScene, this.rtHdr, this.rtDepthCopy, this.rtAO, this.rtAOb, this.rtVol, this.rtVolB, this.rtDistort, this.rtDof, this.rtLdrA, this.rtLdrB, ...this.bloomDown, ...this.bloomUp];
    for (const rt of rts) rt.dispose();
    this.rtScene.depthTexture?.dispose();
    for (const p of [this.pDepthCopy, this.pDepthFill, this.pGtao, this.pBlur, this.pCombine, this.pVol, this.pBloomPre, this.pBloomDown, this.pBloomUp, this.pDof, this.pComposite, this.pFxaa, this.pFinal]) p.dispose();
    this.smaa.dispose();
    this.black.dispose();
  }
}
