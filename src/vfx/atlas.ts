/**
 * Procedural textures generated once at startup — no downloaded art.
 *  - sprite atlas: 8×8 cells rendered on the GPU (R = detail/heat, GB = normal.xy, A = coverage)
 *  - tileable 2D noise (R fbm, G fine fbm, B billow/worley, A ridged)
 *  - tileable 3D curl-noise field for vertex-shader turbulence
 */
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';

/** name → [first frame, frame count] in the 8×8 atlas. */
export const SPRITES = {
  glow: [0, 1], dot: [1, 1], flare: [2, 1], star: [3, 1], ring: [4, 1], shock: [5, 1], spark: [6, 1], drop: [7, 1],
  chip: [8, 4], shard: [12, 4], smoke: [16, 8], wisp: [24, 3], dust: [27, 1], arc: [28, 1], hex: [29, 1],
  splat: [30, 1], streak: [31, 1], flame: [32, 32],
} as const;
export type SpriteName = keyof typeof SPRITES;

const ATLAS_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${NOISE_GLSL}
float discMask(vec2 p){ return smoothstep(1.0, 0.82, length(p)); }
float boxMask(vec2 p){ return smoothstep(1.0, 0.88, max(abs(p.x), abs(p.y))); }

vec4 sprGlow(vec2 p){ float r = length(p); return vec4(1.0, 0.5, 0.5, exp(-r*r*4.5)*discMask(p)); }
vec4 sprDot(vec2 p){ float r = length(p); float a = smoothstep(0.62, 0.22, r)*0.85 + exp(-r*r*5.0)*0.15; return vec4(1.0, 0.5, 0.5, a*discMask(p)); }
vec4 sprFlare(vec2 p){
  float r = length(p);
  float core = exp(-r*r*38.0);
  float halo = exp(-r*r*5.0)*0.22;
  float sx = exp(-abs(p.y)*46.0)*exp(-abs(p.x)*3.2);
  float sy = exp(-abs(p.x)*46.0)*exp(-abs(p.y)*3.2);
  vec2 q = vec2(p.x+p.y, p.x-p.y)*0.7071;
  float dg = (exp(-abs(q.y)*60.0)*exp(-abs(q.x)*6.0) + exp(-abs(q.x)*60.0)*exp(-abs(q.y)*6.0))*0.35;
  float a = clamp(core + halo + (sx+sy)*0.85 + dg, 0.0, 1.0);
  return vec4(1.0, 0.5, 0.5, a*boxMask(p));
}
vec4 sprStar(vec2 p){
  float r = length(p); float an = atan(p.y, p.x);
  vec3 c = vec3(cos(an), sin(an), 0.0);
  float n1 = gnoise(c*5.0 + 3.0)*0.5+0.5; float n2 = gnoise(c*13.0 + 9.0)*0.5+0.5;
  float rays = pow(n1, 3.0)*1.4 + pow(n2, 5.0)*1.2;
  float a = exp(-r*r*30.0) + exp(-r*r*5.5)*0.3 + rays*exp(-r*3.4)*0.9;
  return vec4(1.0, 0.5, 0.5, clamp(a, 0.0, 1.0)*discMask(p));
}
vec4 sprRing(vec2 p){ float r = length(p); float d = (r-0.8)/0.045; return vec4(1.0, 0.5, 0.5, exp(-d*d)*discMask(p)); }
vec4 sprShock(vec2 p){
  float r = length(p); float an = atan(p.y, p.x);
  float n = fbm(vec3(cos(an)*3.0, sin(an)*3.0, r*4.0))*0.5+0.5;
  float edge = smoothstep(0.92, 0.84, r);
  float trail = exp(-max(0.86-r, 0.0)*(9.0+n*12.0)); // a front with a short wake: the middle stays clear
  float a = edge*trail*(0.55+0.45*n);
  return vec4(0.6+0.4*n, 0.5+0.5*p.x/max(r,1e-3)*a, 0.5+0.5*p.y/max(r,1e-3)*a, a);
}
vec4 sprSpark(vec2 p){
  float ty = p.y*0.5+0.5;
  float w = mix(0.05, 0.2, ty*ty);
  float a = exp(-(p.x*p.x)/(w*w))*smoothstep(-0.98, 0.55, p.y)*smoothstep(0.98, 0.72, p.y);
  return vec4(1.0, 0.5, 0.5, a*boxMask(p));
}
vec4 sprDrop(vec2 p){
  vec2 q = p - vec2(0.0, -0.28);
  float body = length(q) - 0.42;
  float k = clamp((p.y+0.28)/1.1, 0.0, 1.0);
  float taper = abs(p.x) - 0.42*(1.0-k)*(1.0-k*0.4);
  float d = p.y > -0.28 ? max(taper, p.y-0.82) : body;
  d = min(d, body);
  float a = smoothstep(0.03, -0.03, d);
  float hl = exp(-dot(p-vec2(-0.14,-0.2), p-vec2(-0.14,-0.2))*30.0);
  return vec4(0.55+0.45*hl, 0.5+q.x*0.8, 0.5+q.y*0.5, a);
}
vec4 sprChip(vec2 p, float s){
  float d = -1e9; float rot = hash11(s*7.1+1.0)*6.283;
  for (int i = 0; i < 6; i++){
    float fi = float(i);
    float an = rot + fi*1.0472 + (hash11(s*13.3+fi*3.7)-0.5)*0.9;
    float h = 0.36 + hash11(s*5.9+fi*9.1)*0.34;
    d = max(d, dot(p, vec2(cos(an), sin(an))) - h);
  }
  float a = smoothstep(0.02, -0.02, d);
  float fa = hash11(s*3.3)*6.283; vec2 fd = vec2(cos(fa), sin(fa));
  float side = step(0.0, dot(p, fd) - (hash11(s*9.9)-0.5)*0.3);
  vec2 n = mix(-fd, fd, side)*0.55;
  n = mix(n, normalize(p+1e-4)*0.9, smoothstep(-0.14, 0.0, d));
  float grain = gnoise(vec3(p*9.0, s*5.0))*0.5+0.5;
  float shade = mix(0.5, 0.85, side)*(0.75+0.25*grain);
  return vec4(shade, 0.5+0.5*n.x, 0.5+0.5*n.y, a);
}
vec4 sprShard(vec2 p, float s){
  float lean = (hash11(s*4.7+2.0)-0.5)*0.5;
  p.x -= lean*p.y*0.4;
  float w = 0.2 + hash11(s*8.3)*0.14; float y0 = (hash11(s*2.9)-0.5)*0.7;
  float top = 0.9, bot = -0.9;
  float ax = abs(p.x);
  /* kite: upper edges from (0,top) to (w,y0), lower from (w,y0) to (0,bot) */
  vec2 e1 = normalize(vec2(top-y0, w)); vec2 e2 = normalize(vec2(y0-bot, -w));
  float d1 = dot(vec2(ax, p.y) - vec2(0.0, top), vec2(e1.x, e1.y));
  float d2 = dot(vec2(ax, p.y) - vec2(0.0, bot), vec2(e2.x, -abs(e2.y)));
  float d = max(d1, d2);
  float a = smoothstep(0.015, -0.015, d);
  float ridge = (hash11(s*6.1)-0.5)*0.12;
  float left = step(p.x, ridge*(1.0-abs(p.y)));
  float upper = step(y0 + p.x*0.6, p.y);
  float facet = mix(mix(1.0, 0.42, left), mix(0.62, 0.25, left), upper);
  float rim = exp(d*26.0);
  float ridgeLine = exp(-abs(p.x - ridge*(1.0-abs(p.y)))*40.0)*0.6;
  float spk = pow(gnoise(vec3(p*vec2(7.0, 3.0), s*3.0))*0.5+0.5, 3.0)*0.5;
  float v = clamp(facet*0.8 + rim*0.7 + ridgeLine + spk, 0.0, 1.0);
  vec2 n = vec2(mix(0.6, -0.6, left), mix(-0.35, 0.35, upper));
  return vec4(v, 0.5+0.5*n.x, 0.5+0.5*n.y, a);
}
vec2 smokeField(vec2 p, float seed){
  vec3 q = vec3(p*1.25, seed*9.7+1.3);
  vec2 w = vec2(gnoise(q + vec3(31.4, 0.0, 0.0)), gnoise(q + vec3(0.0, 47.2, 0.0)));
  vec2 pw = p + w*0.2;
  float r = length(pw);
  float w1 = 1.0 - worley(vec3(pw*2.1 + seed*3.3, seed*1.7));
  float w2 = 1.0 - worley(vec3(pw*4.4 + 9.0, seed*2.3));
  float bill = clamp(w1*0.64 + w2*0.36, 0.0, 1.0);
  float f = fbm(vec3(pw*2.6, seed*4.1))*0.5+0.5;
  float d = (1.0 - r*1.24) + (bill-0.55)*0.8 + (f-0.5)*0.45;
  return vec2(d, bill);
}
float smokeH(vec2 p, float seed){ vec2 s = smokeField(p, seed); return sqrt(clamp(s.x*1.3, 0.0, 1.0))*(0.55+0.45*s.y) + s.y*0.25; }
vec4 sprSmoke(vec2 p, float seed, float grit){
  vec2 s = smokeField(p, seed);
  float e = 0.045;
  float hx = smokeH(p+vec2(e,0.0), seed) - smokeH(p-vec2(e,0.0), seed);
  float hy = smokeH(p+vec2(0.0,e), seed) - smokeH(p-vec2(0.0,e), seed);
  vec3 n = normalize(vec3(-hx, -hy, e*4.0));
  float a = smoothstep(0.0, 0.5, s.x)*discMask(p);
  float ao = mix(0.45, 1.0, smoothstep(0.25, 0.85, s.y))*mix(0.7, 1.0, smoothstep(0.0, 0.6, s.x));
  if (grit > 0.0){
    float g = gnoise(vec3(p*22.0, seed))*0.5+0.5;
    a *= mix(1.0, 0.55+0.9*g, grit); ao *= mix(1.0, 0.7+0.5*g, grit);
  }
  return vec4(ao, 0.5+0.5*n.x, 0.5+0.5*n.y, clamp(a, 0.0, 1.0));
}
vec4 sprWisp(vec2 p, float seed){
  vec3 q = vec3(p*1.1, seed*5.1+2.0);
  vec2 w = vec2(fbm(q+vec3(3.0,1.0,0.0)), fbm(q+vec3(8.0,-4.0,1.0)));
  vec2 pw = p + w*0.6;
  float n = fbm(vec3(pw*vec2(1.3,2.4), seed*3.3));
  float rid = smoothstep(0.3, 1.0, 1.0 - abs(n)*2.4);
  float body = clamp(1.0 - length(p)*1.12, 0.0, 1.0);
  float d = body*(0.22 + 0.78*rid);
  float a = smoothstep(0.02, 0.45, d)*discMask(p);
  vec2 nn = normalize(p+1e-4)*(1.0-body)*0.6;
  return vec4(0.65+0.35*rid, 0.5+0.5*nn.x, 0.5+0.5*nn.y, a*0.9);
}
vec4 sprArc(vec2 p, float seed){
  float x = p.x;
  float env = 1.0 - pow(abs(x), 3.0);
  float disp = (fbm(vec3(x*2.2, seed, 1.0))*0.55 + gnoise(vec3(x*11.0, seed, 4.0))*0.07)*env;
  float d = abs(p.y - disp);
  float disp2 = disp + (x-0.1)*0.9*(gnoise(vec3(x*3.0, seed, 9.0))*0.5+0.6);
  float d2 = x > 0.1 ? abs(p.y - disp2) : 1e3;
  float I = exp(-d*46.0) + exp(-d*9.0)*0.22 + (exp(-d2*60.0) + exp(-d2*12.0)*0.15)*0.6*smoothstep(0.95, 0.4, x);
  return vec4(1.0, 0.5, 0.5, clamp(I, 0.0, 1.0)*smoothstep(1.0, 0.8, abs(x))*boxMask(p));
}
float hexDist(vec2 p){ p = abs(p); return max(dot(p, vec2(0.866025, 0.5)), p.y); }
vec4 sprHex(vec2 p){
  vec2 uv = p*3.6; vec2 r = vec2(1.7320508, 1.0); vec2 h = r*0.5;
  vec2 a = mod(uv, r) - h; vec2 b = mod(uv - h, r) - h;
  vec2 gv = dot(a,a) < dot(b,b) ? a : b; vec2 id = uv - gv;
  float d = 0.5 - hexDist(gv);
  float line = smoothstep(0.07, 0.01, d);
  float cellv = hash12(floor(id*3.0+0.5));
  float rr = length(p);
  float fall = exp(-rr*rr*2.6);
  float I = (line + step(0.72, cellv)*0.35 + 0.06)*fall;
  return vec4(0.5+0.5*line, 0.5, 0.5, clamp(I, 0.0, 1.0)*discMask(p));
}
float splatH(vec2 p){
  vec3 q = vec3(p*1.6, 3.7);
  vec2 w = vec2(gnoise(q+vec3(5.0,0.0,0.0)), gnoise(q+vec3(0.0,9.0,0.0)));
  vec2 pw = p + w*0.3;
  float an = atan(pw.y, pw.x);
  float lobes = pow(gnoise(vec3(cos(an)*2.4, sin(an)*2.4, 1.0))*0.5+0.5, 2.0);
  float body = 0.42 + lobes*0.42 - length(pw);
  float cells = 0.2 - worley(vec3(p*3.3, 1.7));
  float sat = cells*step(length(p), 0.88)*1.2;
  return max(body, sat);
}
vec4 sprSplat(vec2 p){
  float hgt = splatH(p); float e = 0.015;
  float hx = splatH(p+vec2(e,0.0)) - splatH(p-vec2(e,0.0));
  float hy = splatH(p+vec2(0.0,e)) - splatH(p-vec2(0.0,e));
  vec3 n = normalize(vec3(-hx, -hy, e*1.6));
  float a = smoothstep(0.0, 0.05, hgt)*boxMask(p);
  float hl = pow(max(dot(n, normalize(vec3(-0.4, 0.5, 0.75))), 0.0), 18.0);
  return vec4(0.5 + 0.5*hl + 0.15*smoothstep(0.0, 0.3, hgt), 0.5+0.5*n.x, 0.5+0.5*n.y, a);
}
vec4 sprStreak(vec2 p){
  float a = exp(-p.y*p.y*900.0)*exp(-p.x*p.x*4.0) + exp(-dot(p,p)*60.0)*0.6 + exp(-p.y*p.y*60.0)*exp(-p.x*p.x*9.0)*0.15;
  return vec4(1.0, 0.5, 0.5, clamp(a, 0.0, 1.0)*boxMask(p));
}
vec4 sprFlame(vec2 p, float t){
  vec3 q = vec3(p.x*1.5, p.y*1.25 - t*1.5, t*1.15 + 0.3);
  vec2 w = vec2(gnoise(q*1.15 + 11.0), gnoise(q*1.15 + 23.0));
  vec3 q2 = vec3(q.xy + w*0.42, q.z);
  float n = fbm(q2*1.25)*0.5+0.5;
  float rid = 1.0 - abs(fbm(q2*2.3 + 5.0))*1.9;
  float nn = mix(n, rid, 0.42);
  vec2 c = p - vec2(0.0, mix(-0.12, 0.12, t));
  float r = length(c*vec2(1.0, 0.92));
  float grow = mix(1.75, 1.12, smoothstep(0.0, 0.22, t));
  float body = 1.0 - r*grow;
  float erode = pow(t, 1.25);
  float d = body*0.9 + (nn-0.5)*mix(0.75, 1.5, t) + 0.38 - erode*1.02;
  float a = smoothstep(0.0, mix(0.2, 0.34, t), d);
  float heat = smoothstep(0.08, 0.95, d*1.15 + (rid-0.5)*0.28)*mix(1.0, 0.72, t);
  return vec4(heat, 0.5 + w.x*0.25*a, 0.5 + w.y*0.25*a, a*discMask(p));
}
void main(){
  vec2 g = vUv*8.0; vec2 cell = min(floor(g), vec2(7.0)); vec2 p = (g - cell)*2.0 - 1.0;
  int idx = int(cell.x) + int(cell.y)*8;
  vec4 o;
  if (idx == 0) o = sprGlow(p);
  else if (idx == 1) o = sprDot(p);
  else if (idx == 2) o = sprFlare(p);
  else if (idx == 3) o = sprStar(p);
  else if (idx == 4) o = sprRing(p);
  else if (idx == 5) o = sprShock(p);
  else if (idx == 6) o = sprSpark(p);
  else if (idx == 7) o = sprDrop(p);
  else if (idx < 12) o = sprChip(p, float(idx-8)+1.0);
  else if (idx < 16) o = sprShard(p, float(idx-12)+1.0);
  else if (idx < 24) o = sprSmoke(p, float(idx-16)+1.0, 0.0);
  else if (idx < 27) o = sprWisp(p, float(idx-24)+1.0);
  else if (idx == 27) o = sprSmoke(p, 11.0, 1.0);
  else if (idx == 28) o = sprArc(p, 2.0);
  else if (idx == 29) o = sprHex(p);
  else if (idx == 30) o = sprSplat(p);
  else if (idx == 31) o = sprStreak(p);
  else o = sprFlame(p, float(idx-32)/31.0);
  gl_FragColor = o;
}`;

const NOISE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${NOISE_GLSL}
void main(){
  vec3 p = vec3(vUv*8.0, 0.5); vec3 per = vec3(8.0, 8.0, 64.0);
  float a = fbm(p, per)*0.5+0.5;
  float b = fbm(p*3.0 + 17.0, per*3.0)*0.5+0.5;
  float c = 1.0 - worley(p*1.5 + 5.0, per*1.5);
  float d = 1.0 - abs(fbm(p*1.0 + 41.0, per))*2.0;
  gl_FragColor = vec4(a, b, c, d);
}`;

const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function renderToTarget(renderer: THREE.WebGLRenderer, frag: string, size: number, repeat: boolean): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
    wrapS: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
    colorSpace: THREE.NoColorSpace,
  });
  rt.texture.anisotropy = 8;
  const mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const geo = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = renderer.getRenderTarget();
  const prevAuto = renderer.autoClear;
  renderer.autoClear = true;
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  renderer.autoClear = prevAuto;
  geo.dispose();
  mat.dispose();
  return rt;
}

// ───────────────────────────────────────────── 3D curl field (CPU, tileable)
function makeCurlTexture(n: number): THREE.Data3DTexture {
  const L = 4; // lattice period
  let s = 0x2545f491;
  const rnd = (): number => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
  // three potential fields on a periodic lattice, 2 octaves
  const mkLattice = (l: number): Float32Array => {
    const a = new Float32Array(l * l * l * 3);
    for (let i = 0; i < a.length; i++) a[i] = rnd();
    return a;
  };
  const lat = [mkLattice(L), mkLattice(L), mkLattice(L)];
  const lat2 = [mkLattice(L * 2), mkLattice(L * 2), mkLattice(L * 2)];
  const sample = (g: Float32Array, l: number, x: number, y: number, z: number): number => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const fx = x - xi, fy = y - yi, fz = z - zi;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    let acc = 0;
    for (let c = 0; c < 8; c++) {
      const ox = c & 1, oy = (c >> 1) & 1, oz = (c >> 2) & 1;
      const k = ((((xi + ox) % l + l) % l) + (((yi + oy) % l + l) % l) * l + (((zi + oz) % l + l) % l) * l * l) * 3;
      const d = g[k] * (fx - ox) + g[k + 1] * (fy - oy) + g[k + 2] * (fz - oz);
      acc += d * (ox ? ux : 1 - ux) * (oy ? uy : 1 - uy) * (oz ? uz : 1 - uz);
    }
    return acc;
  };
  const pot = new Float32Array(n * n * n * 3);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (x + y * n + z * n * n) * 3;
    const px = (x / n) * L, py = (y / n) * L, pz = (z / n) * L;
    for (let c = 0; c < 3; c++) pot[o + c] = sample(lat[c], L, px, py, pz) + 0.45 * sample(lat2[c], L * 2, px * 2, py * 2, pz * 2);
  }
  const at = (x: number, y: number, z: number, c: number): number => pot[(((x + n) % n) + ((y + n) % n) * n + ((z + n) % n) * n * n) * 3 + c];
  const curl = new Float32Array(n * n * n * 3);
  let max = 1e-6;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (x + y * n + z * n * n) * 3;
    const cx = (at(x, y + 1, z, 2) - at(x, y - 1, z, 2)) - (at(x, y, z + 1, 1) - at(x, y, z - 1, 1));
    const cy = (at(x, y, z + 1, 0) - at(x, y, z - 1, 0)) - (at(x + 1, y, z, 2) - at(x - 1, y, z, 2));
    const cz = (at(x + 1, y, z, 1) - at(x - 1, y, z, 1)) - (at(x, y + 1, z, 0) - at(x, y - 1, z, 0));
    curl[o] = cx; curl[o + 1] = cy; curl[o + 2] = cz;
    max = Math.max(max, Math.abs(cx), Math.abs(cy), Math.abs(cz));
  }
  const out = new Uint8Array(n * n * n * 4);
  for (let i = 0, j = 0; i < curl.length; i += 3, j += 4) {
    out[j] = Math.round((curl[i] / max * 0.5 + 0.5) * 255);
    out[j + 1] = Math.round((curl[i + 1] / max * 0.5 + 0.5) * 255);
    out[j + 2] = Math.round((curl[i + 2] / max * 0.5 + 0.5) * 255);
    out[j + 3] = 255;
  }
  const tex = new THREE.Data3DTexture(out, n, n, n);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export interface VfxTextures {
  atlas: THREE.Texture;
  noise: THREE.Texture;
  curl: THREE.Data3DTexture;
  dispose(): void;
}

export function createVfxTextures(renderer: THREE.WebGLRenderer, atlasSize = 4096): VfxTextures {
  const max = renderer.capabilities.maxTextureSize;
  const atlasRt = renderToTarget(renderer, ATLAS_FRAG, Math.min(atlasSize, max), false);
  const noiseRt = renderToTarget(renderer, NOISE_FRAG, 512, true);
  const curl = makeCurlTexture(32);
  return {
    atlas: atlasRt.texture,
    noise: noiseRt.texture,
    curl,
    dispose() {
      atlasRt.dispose();
      noiseRt.dispose();
      curl.dispose();
    },
  };
}
