/**
 * Procedural surface definitions (terrain, organic, Chorus) + the shared grunge mask texture.
 * Same conventions as surfacesTech.ts:  S surf(vec2 uv) -> S(col, h, rough, cav).
 */
import type { SurfaceDef } from './surfacesTech';

export const SURFACES_NATURE = {
  /** Cast concrete: pores, hairline cracks, formwork seams, run-off stains. */
  concrete: {
    bump: 0.0035,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float big = fbm(uv, vec2(3.0), 5, 0.55, 1.0);
  float med = fbm(uv, vec2(12.0), 4, 0.5, 2.0);
  float fine = vnoise(uv * 280.0, vec2(280.0), 3.0);
  vec3 w = worley(uv, vec2(48.0), 1.0, 4.0);
  float pore = smoothstep(0.13, 0.04, w.x) * step(0.82, w.z);
  vec3 w2 = worley(uv, vec2(110.0), 1.0, 5.0);
  float pore2 = smoothstep(0.2, 0.05, w2.x) * step(0.86, w2.z);
  vec3 v = voronoi(uv + warp2(uv, vec2(6.0), 11.0) * 0.06, vec2(3.0), 1.0, 6.0);
  float crack = smoothstep(0.007, 0.001, v.x) * smoothstep(0.56, 0.66, fbm(uv, vec2(2.0), 3, 0.5, 7.0));
  float form = smoothstep(0.010, 0.0, abs(fract(uv.y * 2.0) - 0.5)) * 0.5;
  float stain = smoothstep(0.5, 0.8, fbm(uv, vec2(7.0, 2.0), 4, 0.55, 8.0));
  vec3 col = vec3(0.56, 0.55, 0.53) * (0.72 + 0.5 * big) * (0.94 + 0.12 * med + (fine - 0.5) * 0.1);
  col = mix(col, col * vec3(0.60, 0.56, 0.50), stain * 0.55);
  col *= 1.0 - pore * 0.6 - pore2 * 0.4 - crack * 0.7 - form * 0.25;
  float h = 0.6 + (med - 0.5) * 0.25 + (fine - 0.5) * 0.12 - pore * 0.5 - pore2 * 0.25 - crack * 0.5 - form * 0.2;
  float rough = 0.86 + (med - 0.5) * 0.16 - stain * 0.1;
  return S(col, h, rough, 1.0 - sat(pore + crack) * 0.8);
}`,
  },

  /** Fractured rock: ridged relief, chunk facets, mineral banding. */
  rock: {
    bump: 0.0180,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float r1 = ridged(uv, vec2(3.0), 6, 0.55, 1.0);
  float f1 = fbm(uv, vec2(5.0), 6, 0.55, 2.0);
  vec2 wq = uv + warp2(uv, vec2(4.0), 3.0) * 0.12;
  vec3 v = voronoi(wq, vec2(5.0), 1.0, 5.0);
  float crack = smoothstep(0.035, 0.0, v.x);
  float fine = vnoise(uv * 220.0, vec2(220.0), 6.0);
  float h = r1 * 0.55 + f1 * 0.3 + v.y * 0.15 - crack * 0.25 + (fine - 0.5) * 0.05;
  vec3 col = vec3(0.54, 0.52, 0.49) * (0.58 + 0.6 * f1 + 0.18 * (v.y - 0.5));
  float band = fbm(uv, vec2(2.0, 9.0), 4, 0.5, 7.0);
  col = mix(col, col * vec3(1.14, 1.0, 0.84), smoothstep(0.45, 0.7, band) * 0.5);
  col *= 1.0 - crack * 0.55;
  col *= 0.72 + 0.4 * smoothstep(0.2, 0.8, h);
  float rough = 0.90 - 0.1 * r1;
  return S(col, h, rough, sat(0.4 + h * 0.9) * (1.0 - crack * 0.6));
}`,
  },

  /** Sandstone: warped sedimentary strata with differential erosion and pitting. */
  sandstone: {
    bump: 0.0140,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  const float B = 14.0;
  float wp = fbm(uv, vec2(2.0), 4, 0.5, 1.0);
  float t = uv.y * B + (wp - 0.5) * 3.2 + (fbm(uv, vec2(7.0), 3, 0.5, 2.0) - 0.5) * 0.7;
  float bi = floor(t), bf = fract(t);
  float e = smoothstep(0.72, 1.0, bf);
  float band = mix(hash1(vec2(bi, 0.0), vec2(B, 1.0), 3.0), hash1(vec2(bi + 1.0, 0.0), vec2(B, 1.0), 3.0), e);
  float hard = mix(hash1(vec2(bi, 0.0), vec2(B, 1.0), 4.0), hash1(vec2(bi + 1.0, 0.0), vec2(B, 1.0), 4.0), e);
  float lam = vnoise(uv * vec2(6.0, 260.0), vec2(6.0, 260.0), 5.0);
  float grain = vnoise(uv * 300.0, vec2(300.0), 6.0);
  vec3 w = worley(uv, vec2(30.0), 1.0, 7.0);
  float pit = smoothstep(0.22, 0.05, w.x) * step(0.7, w.z);
  float gully = smoothstep(0.55, 0.8, fbm(uv, vec2(9.0, 2.0), 3, 0.5, 8.0));
  vec3 cA = vec3(0.74, 0.47, 0.26), cB = vec3(0.56, 0.28, 0.15), cC = vec3(0.86, 0.70, 0.47);
  vec3 col = mix(cA, cB, smoothstep(0.25, 0.7, band));
  col = mix(col, cC, smoothstep(0.76, 0.95, band));
  col *= 0.84 + 0.22 * lam + (grain - 0.5) * 0.1;
  col *= 1.0 - pit * 0.4 - gully * 0.18;
  float h = 0.3 + hard * 0.5 + (lam - 0.5) * 0.14 + (grain - 0.5) * 0.06 - pit * 0.3 - gully * 0.15;
  return S(col, h, 0.9 - hard * 0.08, sat(0.5 + hard * 0.7) * (1.0 - pit * 0.5));
}`,
  },

  /** Basalt: polygonal cooling joints, vesicles, iron-oxide blush. */
  basalt: {
    bump: 0.0130,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec2 wq = uv + warp2(uv, vec2(5.0), 9.0) * 0.04;
  vec3 v = voronoi(wq, vec2(6.0), 0.9, 1.0);
  float crack = smoothstep(0.04, 0.0, v.x);
  vec3 v2 = voronoi(uv, vec2(17.0), 1.0, 2.0);
  float crack2 = smoothstep(0.035, 0.0, v2.x) * 0.5;
  vec3 w = worley(uv, vec2(70.0), 1.0, 3.0);
  float ves = smoothstep(0.26, 0.08, w.x) * step(0.55, w.z);
  float f = fbm(uv, vec2(8.0), 5, 0.55, 4.0);
  float fine = vnoise(uv * 260.0, vec2(260.0), 6.0);
  float h = 0.55 + (v.y - 0.5) * 0.3 + (f - 0.5) * 0.2 - crack * 0.5 - crack2 * 0.2 - ves * 0.35 + (fine - 0.5) * 0.05;
  vec3 col = vec3(0.40, 0.40, 0.42) * (0.66 + 0.55 * f + 0.22 * (v.y - 0.5));
  col = mix(col, col * vec3(1.35, 0.93, 0.70), smoothstep(0.55, 0.8, fbm(uv, vec2(3.0), 4, 0.5, 5.0)) * 0.45);
  col *= 1.0 - crack * 0.6 - ves * 0.5 - crack2 * 0.3;
  float rough = 0.70 - 0.16 * v.y + ves * 0.2;
  return S(col, h, rough, sat(1.0 - crack * 0.8 - ves * 0.6));
}`,
  },

  /** Glacial ice: clear zones, frosted patches, fracture planes, bubbles. cav = 1 − fracture mask. */
  ice: {
    bump: 0.0060,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float und = fbm(uv, vec2(3.0), 4, 0.5, 1.0);
  vec2 wq = uv + warp2(uv, vec2(4.0), 7.0) * 0.06;
  vec3 v = voronoi(wq, vec2(4.0), 1.0, 2.0);
  float crack = smoothstep(0.010, 0.0, v.x) * smoothstep(0.35, 0.55, fbm(uv, vec2(2.0), 3, 0.5, 9.0));
  vec3 v2 = voronoi(wq + 0.37, vec2(9.0), 1.0, 3.0);
  float crack2 = smoothstep(0.010, 0.0, v2.x) * smoothstep(0.52, 0.66, fbm(uv, vec2(3.0), 3, 0.5, 4.0));
  float frost = smoothstep(0.5, 0.76, fbm(uv, vec2(5.0), 5, 0.6, 5.0));
  vec3 w = worley(uv, vec2(60.0), 1.0, 6.0);
  float bub = smoothstep(0.18, 0.06, w.x) * step(0.7, w.z);
  float fine = vnoise(uv * 300.0, vec2(300.0), 8.0);
  vec3 col = mix(vec3(0.52, 0.76, 0.92), vec3(0.94, 0.97, 1.0), sat(frost * 0.8 + crack + crack2 * 0.6 + bub * 0.5));
  float h = 0.5 + (und - 0.5) * 0.5 - crack * 0.25 - crack2 * 0.1 + frost * (fine - 0.5) * 0.3;
  float rough = 0.05 + frost * 0.42 + crack * 0.2;
  return S(col, h, rough, 1.0 - sat(crack + crack2 * 0.7 + bub * 0.6));
}`,
  },

  /** Snow: wind-packed drifts and granular surface. cav = 1 − sparkle seed (random per crystal). */
  snow: {
    bump: 0.0050,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float drift = fbm(uv, vec2(3.0), 5, 0.5, 1.0);
  float rip = fbm(uv, vec2(11.0, 4.0), 3, 0.5, 2.0);
  float grain = vnoise(uv * 380.0, vec2(380.0), 3.0) * 0.6 + vnoise(uv * 190.0, vec2(190.0), 4.0) * 0.4;
  float h = 0.5 + (drift - 0.5) * 0.5 + (rip - 0.5) * 0.22 + (grain - 0.5) * 0.2;
  vec3 col = mix(vec3(0.78, 0.86, 0.96), vec3(0.97, 0.98, 1.0), smoothstep(0.3, 0.7, h));
  vec3 w = worley(uv, vec2(170.0), 1.0, 5.0);
  float sp = smoothstep(0.24, 0.10, w.x) * step(0.45, w.z);
  return S(col, h, 0.78 - grain * 0.16, 1.0 - sp * (0.35 + 0.65 * fract(w.z * 7.31)));
}`,
  },

  /** Bark: deep vertical furrows, plated ridges, lichen flecks. */
  bark: {
    bump: 0.0200,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float wp = fbm(uv, vec2(3.0, 2.0), 3, 0.5, 1.0);
  vec2 q = vec2(uv.x + (wp - 0.5) * 0.08, uv.y);
  float fur = ridged(q, vec2(10.0, 2.0), 4, 0.5, 2.0);
  float plate = fbm(q, vec2(14.0, 3.0), 3, 0.5, 3.0);
  float crackH = smoothstep(0.035, 0.0, abs(vnoise(q * vec2(8.0, 22.0), vec2(8.0, 22.0), 4.0) - 0.5)) * 0.6;
  float fine = vnoise(uv * vec2(260.0, 60.0), vec2(260.0, 60.0), 5.0);
  float h = fur * 0.75 + plate * 0.15 + (fine - 0.5) * 0.12 - crackH * 0.2 * fur;
  vec3 col = mix(vec3(0.20, 0.15, 0.11), vec3(0.64, 0.53, 0.42), smoothstep(0.12, 0.85, h));
  col = mix(col, vec3(0.46, 0.56, 0.40), smoothstep(0.62, 0.8, fbm(uv, vec2(9.0), 4, 0.55, 6.0)) * 0.35 * h);
  return S(col, h, 0.9, sat(0.25 + h * 1.1));
}`,
  },

  /** Foliage: overlapping leaflets with veins. Near-neutral albedo so foliage_a/b tints decide hue. */
  foliage: {
    bump: 0.0060,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec2 wq = uv + warp2(uv, vec2(4.0), 4.0) * 0.05;
  float v1 = smoothstep(0.03, 0.0, abs(vnoise(wq * vec2(7.0, 3.0), vec2(7.0, 3.0), 2.0) - 0.5));
  vec3 vo = voronoi(wq, vec2(22.0), 1.0, 1.0);
  float net = smoothstep(0.06, 0.0, vo.x);
  vec3 cells = voronoi(uv, vec2(7.0), 1.0, 11.0);
  float dome = smoothstep(0.0, 0.4, cells.x);
  float mott = fbm(uv, vec2(5.0), 5, 0.55, 5.0);
  float fine = vnoise(uv * 240.0, vec2(240.0), 3.0);
  float h = 0.35 + dome * 0.4 + v1 * 0.15 + net * 0.06 + (fine - 0.5) * 0.06;
  vec3 col = mix(vec3(0.60, 0.74, 0.58), vec3(1.0, 1.0, 0.80), mott) * (0.86 + 0.14 * vo.y);
  col = mix(col, vec3(1.15, 1.12, 0.80), v1 * 0.45 + net * 0.18);
  float rough = 0.46 + (fine - 0.5) * 0.14 + mott * 0.12 - v1 * 0.1;
  return S(col, h, rough, 0.55 + 0.45 * dome);
}`,
  },

  /** Chitin: interlocking plates with growth ridges parallel to their sutures, pores. */
  chitin: {
    bump: 0.0080,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec2 wq = uv + warp2(uv, vec2(3.0), 1.0) * 0.1;
  vec3 v = voronoi(wq, vec2(3.0), 0.85, 3.0);
  float bd = v.x;
  float suture = 1.0 - smoothstep(0.0, 0.03, bd);
  float wob = fbm(uv, vec2(6.0), 3, 0.5, 4.0);
  float rings = 0.5 + 0.5 * sin(bd * 110.0 + wob * 9.0);
  rings = rings * rings * smoothstep(0.01, 0.06, bd) * (1.0 - smoothstep(0.16, 0.42, bd));
  float stria = vnoise(wq * vec2(90.0, 5.0), vec2(90.0, 5.0), 8.0);
  vec3 w = worley(uv, vec2(72.0), 1.0, 5.0);
  float pit = smoothstep(0.26, 0.08, w.x) * step(0.45, w.z);
  vec3 w2 = worley(uv, vec2(31.0), 1.0, 9.0);
  float tub = (1.0 - smoothstep(0.0, 0.3, w2.x)) * step(0.8, w2.z);
  float mott = fbm(uv, vec2(4.0), 5, 0.6, 7.0);
  float fine = vnoise(uv * 320.0, vec2(320.0), 6.0);
  float dome = smoothstep(0.0, 0.5, bd);
  float h = 0.45 + dome * 0.12 - suture * 0.3 + rings * 0.12 - pit * 0.14 + tub * 0.25 + (stria - 0.5) * 0.06 + (fine - 0.5) * 0.03;
  vec3 col = vec3(0.7) * (0.68 + 0.55 * mott) * (0.92 + 0.16 * (v.y - 0.5)) * (1.0 - suture * 0.45) * (1.0 - pit * 0.3) * (0.95 + 0.1 * stria);
  col += rings * 0.06 + tub * 0.05;
  float rough = 0.24 + (mott - 0.5) * 0.22 + rings * 0.1 + pit * 0.25 + suture * 0.35 + (stria - 0.5) * 0.08;
  return S(col, h, rough, 1.0 - sat(suture * 0.8 + pit * 0.5));
}`,
  },

  /** Flesh: creased, pustuled, veined. Albedo ≈ pinkish-neutral for tinting. */
  flesh: {
    bump: 0.0120,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec2 wq = uv + warp2(uv, vec2(4.0), 1.0) * 0.1;
  float wr = ridged(wq, vec2(7.0), 4, 0.5, 2.0);
  vec3 w = worley(wq, vec2(14.0), 1.0, 3.0);
  float bump = 1.0 - smoothstep(0.0, 0.55, w.x);
  vec3 v = voronoi(wq, vec2(5.0), 1.0, 4.0);
  float vein = smoothstep(0.04, 0.006, v.x);
  float mott = fbm(uv, vec2(4.0), 4, 0.55, 5.0);
  float fine = vnoise(uv * 260.0, vec2(260.0), 6.0);
  float h = 0.5 + bump * 0.3 - wr * 0.28 + vein * 0.1 + (fine - 0.5) * 0.06;
  vec3 col = mix(vec3(0.80, 0.50, 0.56), vec3(1.0, 0.80, 0.78), mott);
  col = mix(col, vec3(0.42, 0.16, 0.40), vein * 0.75);
  col *= 1.0 - wr * 0.32;
  float rough = 0.30 + wr * 0.26 - bump * 0.08;
  return S(col, h, rough, 1.0 - wr * 0.6);
}`,
  },

  /** Crystal: fracture facets and striations. cav = 1 − fracture lines. */
  crystal: {
    bump: 0.0100,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec3 v = voronoi(uv, vec2(4.0), 1.0, 1.0);
  vec3 v2 = voronoi(uv, vec2(9.0), 1.0, 2.0);
  float edge = smoothstep(0.022, 0.0, v.x) + smoothstep(0.018, 0.0, v2.x) * 0.5;
  float stri = vnoise(uv * vec2(170.0, 6.0), vec2(170.0, 6.0), 3.0);
  float h = 0.5 + (v.y - 0.5) * 0.35 + v.z * (v.y - 0.5) * 0.6 + (v2.y - 0.5) * 0.16 + (stri - 0.5) * 0.05;
  vec3 col = vec3(0.82 + (v.y * 0.6 + v2.y * 0.4 - 0.5) * 0.3);
  float rough = 0.05 + v2.y * 0.12 + sat(edge) * 0.3;
  return S(col, h, rough, 1.0 - sat(edge));
}`,
  },

  /** Lava: cooled crust plates; cav = 1 − molten crack mask. */
  lava: {
    bump: 0.0200,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec2 wq = uv + warp2(uv, vec2(4.0), 6.0) * 0.09;
  vec3 v = voronoi(wq, vec2(5.0), 1.0, 1.0);
  vec3 v2 = voronoi(wq, vec2(13.0), 1.0, 2.0);
  float f = fbm(uv, vec2(8.0), 5, 0.55, 3.0);
  float crack = smoothstep(0.11, 0.0, v.x);
  float crack2 = smoothstep(0.06, 0.0, v2.x) * smoothstep(0.42, 0.62, f);
  float glow = sat(crack + crack2 * 0.6);
  float ropey = vnoise(wq * vec2(40.0, 9.0), vec2(40.0, 9.0), 4.0);
  float h = 0.25 + smoothstep(0.0, 0.2, v.x) * 0.5 + (f - 0.5) * 0.3 + (ropey - 0.5) * 0.12;
  vec3 col = vec3(0.085, 0.075, 0.075) * (0.55 + 0.9 * f);
  return S(col, h, 0.78 - glow * 0.3 - ropey * 0.1, 1.0 - glow);
}`,
  },
} satisfies Record<string, SurfaceDef>;

/**
 * Grunge masks (linear RGBA, not a PBR set):
 *   R = chip/blotch field, G = scratches, B = cloudy grime, A = vertical run-off streaks.
 */
export const GRUNGE_GLSL = /* glsl */ `
vec4 raw(vec2 uv) {
  // chips: angular flakes (voronoi cells with random resistance) riding on warped turbulence
  vec2 wq = uv + warp2(uv, vec2(9.0), 21.0) * 0.035;
  float c1 = fbm(wq, vec2(6.0), 5, 0.62, 1.0);
  vec3 v = voronoi(wq, vec2(26.0), 1.0, 2.0);
  vec3 v2 = voronoi(wq, vec2(61.0), 1.0, 4.0);
  float flake = v.y * smoothstep(0.0, 0.05, v.x);
  float fleck = v2.y * smoothstep(0.0, 0.08, v2.x);
  float chips = sat(c1 * 0.62 + flake * 0.26 + fleck * 0.12 + (c1 - 0.5) * flake * 0.5);
  vec2 q1 = vec2(uv.x * 2.0 + uv.y, uv.y * 2.0 - uv.x);
  vec2 q2 = vec2(uv.x - 3.0 * uv.y, 3.0 * uv.x + uv.y);
  float sc = scratchLines(q1, vec2(2.0, 90.0), 0.02, 3.0);
  sc = max(sc, scratchLines(q2, vec2(2.0, 70.0), 0.018, 5.0) * 0.8);
  sc = max(sc, scratchLines(uv, vec2(3.0, 110.0), 0.016, 7.0) * 0.6);
  float g = fbm(uv, vec2(3.0), 6, 0.6, 9.0);
  float st = vnoise(uv * vec2(52.0, 2.0), vec2(52.0, 2.0), 11.0);
  st = pow(st, 3.0) * (0.4 + 0.9 * fbm(uv, vec2(6.0, 3.0), 3, 0.5, 13.0));
  return vec4(chips, sc, g, sat(st * 1.6));
}`;
