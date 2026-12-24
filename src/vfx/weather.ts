/**
 * Camera-following weather volumes. Particles tile world space (fract wrap around a box centred
 * on the camera target), so the volume follows the camera without particles sliding. Motion is
 * stateless: positions come from a per-instance random + an accumulated drift offset, so wind
 * and gust changes never teleport particles. Rain adds ground splash rings.
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';
import type { WeatherKind } from '../core/types';

const MAX_PARTICLES = 40000;
const MAX_SPLASH = 3000;

const VERT = /* glsl */ `
uniform float uTime, uViewH, uAlpha, uGround, uStretch, uTurb, uBigFrac, uFlicker, uGlowFrac;
uniform vec3 uCenter, uBox, uOffset, uVel;
uniform vec4 uSize;     // small min, small max, big min, big max
uniform vec4 uSprite;   // frame, frame count, big frame, spin
attribute vec4 iRnd;
varying vec2 vUv; varying vec4 vCol; varying float vHot;
void main(){
  vec3 base = iRnd.xyz*uBox;
  float k = 0.75 + 0.5*fract(iRnd.w*7.13);
#ifdef SPLASH
  float T = 0.45 + iRnd.z*0.5;
  float ph = uTime/T + iRnd.w;
  float cyc = floor(ph); float age = fract(ph);
  vec2 h = fract(sin(vec2(dot(iRnd.xy + cyc*0.137, vec2(127.1, 311.7)), dot(iRnd.xy + cyc*0.091, vec2(269.5, 183.3))))*43758.5453);
  vec3 rel = (fract((vec3(h.x, 0.0, h.y)*uBox - uCenter)/uBox + 0.5) - 0.5)*uBox;
  vec3 p = uCenter + rel; p.y = uGround + 0.05;
  float s = (0.07 + age*0.26)*(0.7 + iRnd.z);
  vec3 wp = p + vec3(position.x, 0.0, position.y)*s;
  float edge = 1.0 - smoothstep(0.38, 0.5, max(abs(rel.x/uBox.x), abs(rel.z/uBox.z)));
  vCol = vec4(0.8, 0.9, 1.0, (1.0 - age)*(1.0 - age)*0.28*uAlpha*edge);
  vUv = (vec2(4.0, 0.0) + position.xy + 0.5)/8.0;
  vHot = 0.0;
#else
  vec3 q = base + uOffset*k;
  float tt = uTime*(0.4 + 0.5*fract(iRnd.w*3.7));
  q += vec3(sin(tt + iRnd.x*40.0), sin(tt*0.7 + iRnd.y*40.0)*0.6, cos(tt*0.9 + iRnd.z*40.0))*uTurb;
  vec3 rel = (fract((q - uCenter)/uBox + 0.5) - 0.5)*uBox;
  vec3 p = uCenter + rel;
  float big = step(fract(iRnd.w*5.31), uBigFrac);
  float sr = fract(iRnd.w*11.7);
  float size = mix(mix(uSize.x, uSize.y, sr), mix(uSize.z, uSize.w, sr), big);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 toCam = cameraPosition - p; float dist = length(toCam);
  float alpha = uAlpha;
  float px = size*projectionMatrix[1][1]/max(dist, 0.1)*uViewH*0.5;
  if (px < 1.4){ float s = 1.4/max(px, 0.05); size *= s; alpha /= s; }
  vec3 ax, ay; float sy = size;
  if (uStretch > 0.0 && big < 0.5){
    vec3 d = normalize(uVel);
    ax = normalize(cross(d, toCam)); ay = d; sy = size + length(uVel)*uStretch*(0.7 + 0.6*sr);
  } else {
    float rot = iRnd.w*31.0 + uTime*uSprite.w*(fract(iRnd.w*17.3) - 0.5);
    float cs = cos(rot), sn = sin(rot);
    ax = camR*cs + camU*sn; ay = -camR*sn + camU*cs;
  }
  vec3 wp = p + ax*(position.x*size) + ay*(position.y*sy);
  float vg = big > 0.5 ? clamp((wp.y - uGround)/3.0, 0.0, 1.0) : 1.0; // haze sheets fade out before they cut the ground
  vec3 e = abs(rel)/uBox;
  float edge = 1.0 - smoothstep(0.4, 0.5, max(e.x, max(e.y, e.z)));
  float nearFade = smoothstep(2.0, 8.0, dist);
  float gnd = smoothstep(uGround - 0.2, uGround + 0.6, p.y);
  float hot = step(fract(iRnd.w*23.1), uGlowFrac);
  float fl = 1.0 - uFlicker + uFlicker*(0.5 + 0.5*sin(uTime*(6.0 + 9.0*sr) + iRnd.w*60.0));
  vCol = vec4(1.0, 1.0, 1.0, alpha*edge*nearFade*gnd*vg*(big > 0.5 ? 1.0 : fl));
  vHot = hot + big*2.0;
  float fr = big > 0.5 ? uSprite.z : uSprite.x + floor(fract(iRnd.w*3.3)*uSprite.y);
  vUv = (vec2(mod(fr, 8.0), floor(fr/8.0)) + position.xy + 0.5)/8.0;
#endif
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec4 uColor, uBigColor, uGlowColor; uniform float uAdd; uniform vec3 uAmbient;
varying vec2 vUv; varying vec4 vCol; varying float vHot;
void main(){
  vec4 t = texture2D(uAtlas, vUv);
  float big = step(1.5, vHot); float hot = vHot - big*2.0;
#ifdef SPLASH
  vec4 base = vec4(vCol.rgb*uAmbient*1.6, 1.0); float add = 0.7;
#else
  vec4 base = mix(uColor, uBigColor, big); float add = mix(uAdd, 0.0, big);
  base.rgb *= mix(vec3(1.0), uAmbient, 1.0 - add);
  if (hot > 0.5){ base = uGlowColor; add = 1.0; }
#endif
  float a = t.a*vCol.a*base.a;
  if (!(a >= 0.003)) discard;
  gl_FragColor = vec4(base.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, a*(1.0 - add));
}`;

interface KindParams {
  count: number; vel: [number, number, number]; windK: number;
  size: [number, number, number, number]; stretch: number; turb: number; bigFrac: number; flicker: number; glowFrac: number;
  color: [number, number, number, number]; bigColor: [number, number, number, number]; glowColor: [number, number, number, number];
  add: number; sprite: [number, number, number, number]; box: [number, number, number]; splash: boolean;
}

const KINDS: Record<Exclude<WeatherKind, 'none'>, KindParams> = {
  rain: { count: 26000, vel: [0, -34, 0], windK: 9, size: [0.03, 0.055, 0, 0], stretch: 0.055, turb: 0, bigFrac: 0, flicker: 0, glowFrac: 0,
    color: [0.72, 0.82, 1.0, 0.42], bigColor: [0, 0, 0, 0], glowColor: [0, 0, 0, 0], add: 0.75, sprite: [6, 1, 0, 0], box: [110, 46, 110], splash: true },
  snow: { count: 22000, vel: [0, -2.4, 0], windK: 5, size: [0.07, 0.17, 0, 0], stretch: 0, turb: 0.7, bigFrac: 0, flicker: 0, glowFrac: 0,
    color: [0.95, 0.97, 1.0, 0.9], bigColor: [0, 0, 0, 0], glowColor: [0, 0, 0, 0], add: 0.35, sprite: [1, 1, 0, 0], box: [110, 40, 110], splash: false },
  ash: { count: 14000, vel: [0, -1.2, 0], windK: 3.2, size: [0.07, 0.19, 0, 0], stretch: 0, turb: 1.0, bigFrac: 0, flicker: 0.5, glowFrac: 0.14,
    color: [0.16, 0.15, 0.15, 0.85], bigColor: [0, 0, 0, 0], glowColor: [5.0, 1.6, 0.3, 1.0], add: 0.0, sprite: [8, 4, 0, 3], box: [110, 40, 110], splash: false },
  dust: { count: 9000, vel: [3, -0.2, 0], windK: 16, size: [0.04, 0.09, 4, 11], stretch: 0.035, turb: 0.5, bigFrac: 0.1, flicker: 0, glowFrac: 0,
    color: [0.85, 0.7, 0.48, 0.5], bigColor: [0.78, 0.53, 0.32, 0.024], glowColor: [0, 0, 0, 0], add: 0.2, sprite: [6, 1, 24, 0.15], box: [120, 26, 120], splash: false },
  embers: { count: 6000, vel: [0, 1.7, 0], windK: 3.5, size: [0.05, 0.12, 0, 0], stretch: 0, turb: 1.5, bigFrac: 0, flicker: 0.6, glowFrac: 1,
    color: [4, 1.2, 0.2, 1], bigColor: [0, 0, 0, 0], glowColor: [5.5, 1.7, 0.3, 1.0], add: 1, sprite: [1, 1, 0, 0], box: [110, 36, 110], splash: false },
  spores: { count: 9000, vel: [0, -0.22, 0], windK: 1.6, size: [0.08, 0.24, 0, 0], stretch: 0, turb: 1.3, bigFrac: 0, flicker: 0.55, glowFrac: 0.35,
    color: [0.55, 1.7, 0.7, 0.8], bigColor: [0, 0, 0, 0], glowColor: [1.9, 0.6, 2.4, 0.9], add: 1, sprite: [0, 1, 0, 0], box: [110, 34, 110], splash: false },
};

class WeatherLayer {
  readonly mesh: THREE.Mesh;
  readonly splash: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  kind: WeatherKind = 'none';
  intensity = 0;
  target = 0;
  private offset = new THREE.Vector3();
  private params: KindParams | null = null;

  constructor(geo: THREE.InstancedBufferGeometry, splashGeo: THREE.InstancedBufferGeometry, atlas: THREE.Texture, shared: { uTime: { value: number }; uViewH: { value: number } }) {
    this.uniforms = {
      uTime: shared.uTime, uViewH: shared.uViewH, uAtlas: { value: atlas },
      uAlpha: { value: 0 }, uGround: { value: 0 }, uStretch: { value: 0 }, uTurb: { value: 0 }, uBigFrac: { value: 0 }, uFlicker: { value: 0 }, uGlowFrac: { value: 0 },
      uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(100, 40, 100) }, uOffset: { value: this.offset }, uVel: { value: new THREE.Vector3(0, -1, 0) },
      uSize: { value: new THREE.Vector4() }, uSprite: { value: new THREE.Vector4() },
      uColor: { value: new THREE.Vector4() }, uBigColor: { value: new THREE.Vector4() }, uGlowColor: { value: new THREE.Vector4() }, uAdd: { value: 0 },
      uAmbient: { value: new THREE.Color(1, 1, 1) },
    };
    const mk = (splash: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      uniforms: this.uniforms, defines: splash ? { SPLASH: '' } : {}, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, mk(false));
    this.splash = new THREE.Mesh(splashGeo, mk(true));
    for (const m of [this.mesh, this.splash]) {
      m.frustumCulled = false; m.renderOrder = 16; m.matrixAutoUpdate = false; m.visible = false;
      m.layers.enable(LAYERS.FX);
    }
    this.splash.renderOrder = 4;
  }

  setKind(kind: WeatherKind): void {
    this.kind = kind;
    this.params = kind === 'none' ? null : KINDS[kind];
    const p = this.params;
    if (!p) return;
    const u = this.uniforms;
    u.uStretch.value = p.stretch; u.uTurb.value = p.turb; u.uBigFrac.value = p.bigFrac; u.uFlicker.value = p.flicker; u.uGlowFrac.value = p.glowFrac;
    (u.uSize.value as THREE.Vector4).fromArray(p.size);
    (u.uSprite.value as THREE.Vector4).fromArray(p.sprite);
    (u.uColor.value as THREE.Vector4).fromArray(p.color);
    (u.uBigColor.value as THREE.Vector4).fromArray(p.bigColor);
    (u.uGlowColor.value as THREE.Vector4).fromArray(p.glowColor);
    u.uAdd.value = p.add;
  }

  update(dt: number, time: number, center: THREE.Vector3, ground: number, spread: number, windX: number, windZ: number, ambient: THREE.Color): void {
    const rate = this.target > this.intensity ? 0.6 : 0.9;
    this.intensity += Math.sign(this.target - this.intensity) * Math.min(Math.abs(this.target - this.intensity), dt * rate);
    const p = this.params;
    const on = !!p && this.intensity > 0.002;
    this.mesh.visible = on;
    this.splash.visible = on && p.splash;
    if (!p || !on) return;
    const u = this.uniforms;
    const gust = 1 + 0.45 * Math.sin(time * 0.37) + 0.25 * Math.sin(time * 1.13 + 1.7);
    const vel = u.uVel.value as THREE.Vector3;
    vel.set(p.vel[0] + windX * p.windK * gust, p.vel[1], p.vel[2] + windZ * p.windK * gust);
    this.offset.addScaledVector(vel, dt);
    const box = u.uBox.value as THREE.Vector3;
    box.set(p.box[0] * spread, p.box[1] * Math.max(1, spread * 0.8), p.box[2] * spread);
    // keep the accumulated offset bounded for float precision
    if (Math.abs(this.offset.x) > 4096) this.offset.x %= box.x * 8;
    if (Math.abs(this.offset.y) > 4096) this.offset.y %= box.y * 8;
    if (Math.abs(this.offset.z) > 4096) this.offset.z %= box.z * 8;
    (u.uCenter.value as THREE.Vector3).set(center.x, ground + box.y * 0.5 - 2, center.z);
    u.uGround.value = ground;
    u.uAlpha.value = Math.min(1, 0.35 + this.intensity * 0.65);
    (u.uAmbient.value as THREE.Color).copy(ambient);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(Math.min(MAX_PARTICLES, p.count * this.intensity * Math.min(2.5, spread * spread)));
    (this.splash.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(MAX_SPLASH * this.intensity);
  }
}

export class Weather {
  private layers: WeatherLayer[];
  private current = 0;
  private geos: THREE.InstancedBufferGeometry[] = [];
  windX = 0;
  windZ = 0;
  /** Explicit wind from setWeather (otherwise the system feeds the environment wind). */
  hasWind = false;

  constructor(scene: THREE.Scene, atlas: THREE.Texture, shared: { uTime: { value: number }; uViewH: { value: number } }) {
    let s = 0x1234abcd;
    const rnd = (): number => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    const mkGeo = (n: number): THREE.InstancedBufferGeometry => {
      const geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      const r = new Float32Array(n * 4);
      for (let i = 0; i < r.length; i++) r[i] = rnd();
      geo.setAttribute('iRnd', new THREE.InstancedBufferAttribute(r, 4));
      geo.instanceCount = 0;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      this.geos.push(geo);
      return geo;
    };
    // each layer needs its own geometry object because instanceCount differs
    this.layers = [0, 1].map(() => new WeatherLayer(mkGeo(MAX_PARTICLES), mkGeo(MAX_SPLASH), atlas, shared));
    for (const l of this.layers) scene.add(l.mesh, l.splash);
  }

  set(kind: WeatherKind, intensity: number, wind?: { x: number; z: number }): void {
    const cur = this.layers[this.current];
    if (wind) { this.windX = wind.x; this.windZ = wind.z; this.hasWind = true; }
    const want = kind === 'none' ? 0 : Math.max(0, Math.min(1, intensity));
    if (kind === cur.kind || kind === 'none') { cur.target = want; return; }
    if (cur.kind === 'none' || cur.intensity < 0.01) { cur.setKind(kind); cur.target = want; return; }
    // crossfade to the other layer
    cur.target = 0;
    this.current = 1 - this.current;
    const next = this.layers[this.current];
    next.setKind(kind);
    next.intensity = 0;
    next.target = want;
  }

  /** Jump straight to the target intensity (dev pages / screenshots). */
  snap(): void { for (const l of this.layers) l.intensity = l.target; }

  update(dt: number, time: number, center: THREE.Vector3, ground: number, camDist: number, ambient: THREE.Color): void {
    const spread = Math.min(2.4, Math.max(0.55, camDist / 70));
    for (const l of this.layers) l.update(dt, time, center, ground, spread, this.windX, this.windZ, ambient);
  }
  clear(): void { for (const l of this.layers) { l.target = 0; l.intensity = 0; l.mesh.visible = false; l.splash.visible = false; } }
  dispose(): void {
    for (const l of this.layers) {
      l.mesh.removeFromParent(); l.splash.removeFromParent();
      (l.mesh.material as THREE.Material).dispose(); (l.splash.material as THREE.Material).dispose();
    }
    for (const g of this.geos) g.dispose();
  }
}
