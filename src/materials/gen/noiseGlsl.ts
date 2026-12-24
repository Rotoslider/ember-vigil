/**
 * GLSL ES 3.0 noise library for the texture forge. Everything is PERIODIC on the unit square
 * when called with integer frequencies, so every generated texture tiles seamlessly.
 * Coordinates: `uv` in [0,1); `freq`/`per` are lattice counts per tile (may differ per axis).
 */
export const NOISE_GLSL = /* glsl */ `
#define PI 3.14159265359
#define TAU 6.28318530718
float sat(float x) { return clamp(x, 0.0, 1.0); }

uint evHashU(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v.x ^ v.y;
}
/** Hash of an integer lattice cell, wrapped at \`per\`. */
float hash1(vec2 c, vec2 per, float seed) {
  vec2 m = mod(c, per);
  uvec2 u = uvec2(ivec2(m + 0.5)) + uvec2(uint(seed) * 7919u + 13u, uint(seed) * 104729u + 71u);
  return float(evHashU(u)) * (1.0 / 4294967295.0);
}
vec2 hash2(vec2 c, vec2 per, float seed) {
  return vec2(hash1(c, per, seed), hash1(c, per, seed + 57.0));
}
/** Value noise 0..1. \`p\` is in lattice units (uv * per). */
float vnoise(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash1(i, per, seed), b = hash1(i + vec2(1, 0), per, seed);
  float c = hash1(i + vec2(0, 1), per, seed), d = hash1(i + vec2(1, 1), per, seed);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float evGrad(vec2 i, vec2 o, vec2 f, vec2 per, float seed) {
  float a = hash1(i + o, per, seed) * TAU;
  return dot(vec2(cos(a), sin(a)), f - o);
}
/** Gradient noise 0..1 (centred on 0.5). */
float gnoise(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = evGrad(i, vec2(0, 0), f, per, seed), b = evGrad(i, vec2(1, 0), f, per, seed);
  float c = evGrad(i, vec2(0, 1), f, per, seed), d = evGrad(i, vec2(1, 1), f, per, seed);
  return clamp(0.5 + 0.72 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}
float fbm(vec2 uv, vec2 freq, int oct, float gain, float seed) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < oct; i++) {
    s += a * gnoise(uv * freq, freq, seed + float(i) * 13.0);
    n += a; a *= gain; freq *= 2.0;
  }
  return s / n;
}
/** Ridged multifractal 0..1 (1 on ridge crests). */
float ridged(vec2 uv, vec2 freq, int oct, float gain, float seed) {
  float a = 0.5, s = 0.0, n = 0.0, prev = 1.0;
  for (int i = 0; i < oct; i++) {
    float r = 1.0 - abs(gnoise(uv * freq, freq, seed + float(i) * 13.0) * 2.0 - 1.0);
    r *= r;
    s += a * r * mix(1.0, prev, 0.7);
    n += a; prev = r; a *= gain; freq *= 2.0;
  }
  return s / n;
}
/** Periodic 2D warp vector (−0.5..0.5). */
vec2 warp2(vec2 uv, vec2 freq, float seed) {
  return vec2(fbm(uv, freq, 3, 0.5, seed), fbm(uv, freq, 3, 0.5, seed + 31.0)) - 0.5;
}
/** Worley: x = F1, y = F2 (cell units), z = cell hash. */
vec3 worley(vec2 uv, vec2 freq, float jitter, float seed) {
  vec2 p = uv * freq, i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 r = o + 0.5 + (hash2(i + o, freq, seed) - 0.5) * jitter - f;
    float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; id = hash1(i + o, freq, seed + 131.0); }
    else if (d < f2) { f2 = d; }
  }
  return vec3(sqrt(f1), sqrt(f2), id);
}
/** Voronoi with exact border distance: x = distance to the cell border, y = cell hash, z = distance to the cell centre. */
vec3 voronoi(vec2 uv, vec2 freq, float jitter, float seed) {
  vec2 p = uv * freq, n = floor(p), f = fract(p);
  vec2 mg = vec2(0.0), mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 r = g + 0.5 + (hash2(n + g, freq, seed) - 0.5) * jitter - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  float bd = 8.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(float(i), float(j));
    vec2 r = g + 0.5 + (hash2(n + g, freq, seed) - 0.5) * jitter - f;
    vec2 dr = r - mr;
    if (dot(dr, dr) > 1e-5) bd = min(bd, dot(0.5 * (mr + r), normalize(dr)));
  }
  return vec3(bd, hash1(n + mg, freq, seed + 131.0), sqrt(md));
}
/** Long thin scratches as contour lines of stretched noise. \`q\` must be an integer-matrix transform of uv. */
float scratchLines(vec2 q, vec2 freq, float width, float seed) {
  float n = vnoise(q * freq, freq, seed);
  float m = vnoise(q * vec2(5.0, 7.0), vec2(5.0, 7.0), seed + 3.0);
  return smoothstep(width, 0.0, abs(n - 0.5)) * smoothstep(0.42, 0.7, m);
}
`;
