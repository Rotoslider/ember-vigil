/**
 * A procedural image-based-lighting environment (no HDRI files): sky gradient, warm sun, cool
 * fill panels and a dark ground, prefiltered with PMREM. Metals, glass, chitin and crystal are
 * lifeless without reflections — dev pages use this when the engine has not set
 * `scene.environment`, and the render module may use it as a fallback.
 */
import * as THREE from 'three';

export interface StudioEnvOptions {
  sky?: THREE.ColorRepresentation;
  horizon?: THREE.ColorRepresentation;
  ground?: THREE.ColorRepresentation;
  sun?: THREE.ColorRepresentation;
  /** Sun direction (towards the sun). */
  sunDir?: THREE.Vector3;
  sunIntensity?: number;
  /** Overall brightness multiplier. */
  intensity?: number;
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer, opts: StudioEnvOptions = {}): THREE.Texture {
  const scene = new THREE.Scene();
  const sunDir = (opts.sunDir ?? new THREE.Vector3(0.5, 0.75, 0.35)).clone().normalize();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSky: { value: new THREE.Color(opts.sky ?? 0x2f5f9e) },
        uHorizon: { value: new THREE.Color(opts.horizon ?? 0xc4d4e6) },
        uGround: { value: new THREE.Color(opts.ground ?? 0x1d1a17) },
        uSun: { value: new THREE.Color(opts.sun ?? 0xfff0d8) },
        uSunDir: { value: sunDir },
        uSunI: { value: opts.sunIntensity ?? 28 },
        uGain: { value: opts.intensity ?? 1 },
      },
      vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uSky, uHorizon, uGround, uSun, uSunDir; uniform float uSunI, uGain;
        float box(vec3 d, vec3 c, float w, float h) {
          // soft rectangular light panel centred on direction c
          vec3 cc = normalize(c); vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), cc)); vec3 u = cross(cc, r);
          float k = dot(d, cc); if (k <= 0.0) return 0.0;
          vec2 p = vec2(dot(d, r), dot(d, u)) / k;
          return smoothstep(w, w * 0.8, abs(p.x)) * smoothstep(h, h * 0.8, abs(p.y));
        }
        void main() {
          vec3 d = normalize(vDir);
          float t = d.y;
          vec3 col = mix(uHorizon, uSky, pow(clamp(t, 0.0, 1.0), 0.45));
          col = mix(col, uGround, smoothstep(0.02, -0.12, t));
          col += uHorizon * 0.35 * exp(-abs(t) * 9.0);
          float s = max(dot(d, uSunDir), 0.0);
          col += uSun * (pow(s, 900.0) * uSunI + pow(s, 24.0) * 0.6 + pow(s, 4.0) * 0.12);
          col += vec3(0.75, 0.88, 1.0) * 3.0 * box(d, vec3(-0.8, 0.35, -0.45), 0.55, 0.28);
          col += vec3(1.0, 0.9, 0.78) * 2.2 * box(d, vec3(0.25, 0.5, -0.9), 0.3, 0.5);
          col += vec3(0.9, 0.95, 1.0) * 1.6 * box(d, vec3(-0.2, 0.9, 0.5), 0.6, 0.18);
          gl_FragColor = vec4(col * uGain, 1.0);
        }`,
    }),
  );
  scene.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0, 0.1, 100);
  pmrem.dispose();
  dome.geometry.dispose();
  (dome.material as THREE.Material).dispose();
  rt.texture.name = 'ev_studio_env';
  return rt.texture;
}
