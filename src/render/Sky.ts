/**
 * Sky dome + image-based lighting. One shader draws every preset (features are weighted by
 * uniforms, so presets cross-fade by lerping numbers). The same shader, in "env" mode, is
 * captured into a small cube and prefiltered with PMREM for `scene.environment`.
 */
import * as THREE from 'three';
import type { AtmoFrame, SkyLook } from './atmosphere';
import { evGlobals } from './globals';
import { SKY_FRAGMENT, SKY_VERTEX } from './shaders/sky.glsl';

type U<T> = { value: T };

interface SkyUniforms {
  [key: string]: THREE.IUniform;
  evG: U<Float32Array>;
  uSunDir: U<THREE.Vector3>;
  uMoonDir: U<THREE.Vector3>;
  uKeyDir: U<THREE.Vector3>;
  uSunColor: U<THREE.Vector3>;
  uGlowColor: U<THREE.Vector3>;
  uZenith: U<THREE.Vector3>;
  uGround: U<THREE.Vector3>;
  uCloudLit: U<THREE.Vector3>;
  uCloudShade: U<THREE.Vector3>;
  uPlanetDir: U<THREE.Vector3>;
  uPlanetAng: U<number>;
  uSunDisc: U<number>;
  uMoonDisc: U<number>;
  uStars: U<number>;
  uMilky: U<number>;
  uAurora: U<number>;
  uNebula: U<number>;
  uPlanet: U<number>;
  uAsh: U<number>;
  uSpace: U<number>;
  uHaze: U<number>;
  uLightning: U<number>;
  uLightningPos: U<THREE.Vector2>;
  uTime: U<number>;
  uForEnv: U<number>;
  uCloud: U<THREE.Vector4>;
  uCloud2: U<THREE.Vector4>;
  uOctaves: U<number>;
  uAuroraSteps: U<number>;
}

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms: SkyUniforms;
  /** Accumulated cloud scroll (also drives the cloud-shadow gobo). */
  readonly cloudOffset = new THREE.Vector2();
  private envScene = new THREE.Scene();
  private envMesh: THREE.Mesh;
  private cubeRT: THREE.WebGLCubeRenderTarget;
  private cubeCam: THREE.CubeCamera;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLCubeRenderTarget | null = null;
  private envSize: number;

  constructor(private renderer: THREE.WebGLRenderer, envSize = 128) {
    this.envSize = envSize;
    const v3 = (): U<THREE.Vector3> => ({ value: new THREE.Vector3() });
    this.uniforms = {
      evG: { value: evGlobals },
      uSunDir: v3(), uMoonDir: v3(), uKeyDir: v3(), uSunColor: v3(), uGlowColor: v3(), uZenith: v3(), uGround: v3(),
      uCloudLit: v3(), uCloudShade: v3(),
      // a huge world filling most of the lower hemisphere: its limb rises above the horizon behind the platform
      uPlanetDir: { value: new THREE.Vector3(-0.3, -0.62, -0.42).normalize() },
      uPlanetAng: { value: THREE.MathUtils.degToRad(63) },
      uSunDisc: { value: 1 }, uMoonDisc: { value: 0 }, uStars: { value: 0 }, uMilky: { value: 0 }, uAurora: { value: 0 },
      uNebula: { value: 0 }, uPlanet: { value: 0 }, uAsh: { value: 0 }, uSpace: { value: 0 }, uHaze: { value: 1 },
      uLightning: { value: 0 }, uLightningPos: { value: new THREE.Vector2() }, uTime: { value: 0 }, uForEnv: { value: 0 },
      uCloud: { value: new THREE.Vector4(0.3, 1, 1, 0.2) }, uCloud2: { value: new THREE.Vector4(0, 0, 0.5, 1) },
      uOctaves: { value: 6 }, uAuroraSteps: { value: 36 },
    };
    const geo = new THREE.BoxGeometry(2, 2, 2);
    const make = (uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        name: 'ev.sky',
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: true,
        depthFunc: THREE.LessEqualDepth,
        fog: false,
        toneMapped: false,
      });
    this.mesh = new THREE.Mesh(geo, make(this.uniforms));
    this.mesh.name = 'ev.skyDome';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1e6; // after all opaque geometry: only uncovered pixels are shaded
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.raycast = () => {};

    this.envMesh = new THREE.Mesh(geo, make({ ...this.uniforms, uForEnv: { value: 1 }, uOctaves: { value: 4 }, uAuroraSteps: { value: 16 } }));
    this.envMesh.frustumCulled = false;
    this.envScene.add(this.envMesh);
    this.cubeRT = this.makeCube(envSize);
    this.cubeCam = new THREE.CubeCamera(0.1, 10, this.cubeRT);
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  private makeCube(size: number): THREE.WebGLCubeRenderTarget {
    return new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }

  setQuality(octaves: number, auroraSteps: number, envSize: number): void {
    this.uniforms.uOctaves.value = octaves;
    this.uniforms.uAuroraSteps.value = auroraSteps;
    if (envSize !== this.envSize) {
      this.envSize = envSize;
      this.cubeRT.dispose();
      this.cubeRT = this.makeCube(envSize);
      this.cubeCam = new THREE.CubeCamera(0.1, 10, this.cubeRT);
      this.envTarget?.dispose();
      this.envTarget = null;
    }
  }

  /** Push the frame state into the shader. `wind` in world units (x,z) already scaled by strength. */
  update(f: AtmoFrame, look: SkyLook, dt: number, time: number, windX: number, windZ: number, lightning: number): void {
    const u = this.uniforms;
    const n = look.n;
    u.uSunDir.value.fromArray(f.sunDir);
    u.uMoonDir.value.fromArray(f.moonDir);
    u.uKeyDir.value.fromArray(f.keyDir);
    u.uSunColor.value.fromArray(f.sunColor);
    u.uGlowColor.value.fromArray(f.glowColor);
    u.uZenith.value.fromArray(f.zenith);
    u.uGround.value.fromArray(f.ground);
    u.uCloudLit.value.fromArray(f.cloudLit);
    u.uCloudShade.value.fromArray(f.cloudShade);
    u.uSunDisc.value = f.sunDisc;
    u.uMoonDisc.value = f.moonDisc;
    u.uStars.value = f.starVis;
    u.uMilky.value = n.milkyWay;
    u.uAurora.value = n.aurora * Math.max(f.night, 0.12);
    u.uNebula.value = n.nebula;
    u.uPlanet.value = n.planet;
    u.uAsh.value = n.ash;
    u.uSpace.value = n.space;
    u.uHaze.value = n.haze;
    u.uLightning.value = lightning;
    u.uTime.value = time;
    const sp = 0.012 * n.cloudSpeed;
    this.cloudOffset.x += windX * sp * dt;
    this.cloudOffset.y += windZ * sp * dt;
    u.uCloud.value.set(n.cloudCover, n.cloudDensity, n.cloudScale, n.cloudSoft);
    u.uCloud2.value.set(this.cloudOffset.x, this.cloudOffset.y, n.cirrus, 1 - n.space);
  }

  /** Re-capture the sky into the IBL cube and prefilter it. Returns the environment texture. */
  updateEnvironment(): THREE.Texture {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.autoClear;
    const prevShadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.autoClear = true;
    // a flash that happens to be on would stay in the ambient light until the next capture and wash the scene out
    const flash = this.uniforms.uLightning.value;
    this.uniforms.uLightning.value = 0;
    this.cubeCam.update(r, this.envScene);
    this.envTarget = this.pmrem.fromCubemap(this.cubeRT.texture, this.envTarget);
    this.uniforms.uLightning.value = flash;
    r.autoClear = prevAuto;
    r.shadowMap.autoUpdate = prevShadowAuto;
    r.setRenderTarget(prevTarget);
    return this.envTarget.texture;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    (this.envMesh.material as THREE.Material).dispose();
    this.cubeRT.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
  }
}
