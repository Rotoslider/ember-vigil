/**
 * Procedural surface definitions (man-made). Each entry is GLSL defining
 *   S surf(vec2 uv)  ->  S(col, h, rough, cav)
 * col = linear albedo, h = height 0..1, rough = roughness, cav = 1 open .. 0 cavity.
 * Evaluated by the texture forge (textureForge.ts). `bump` is the height range in tile units
 * used to derive the normal map. Convention: u = horizontal, v = up on walls (triplanar).
 */
export interface SurfaceDef {
  glsl: string;
  /** Height of the full 0..1 range, in tile units (drives normal strength). */
  bump: number;
}

export const SURFACES_TECH = {
  /** Painted armour: orange peel, faint mottling. Albedo ≈ 0.9 so a tint multiplies cleanly. */
  paint: {
    bump: 0.0016,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float peel = fbm(uv, vec2(44.0), 3, 0.5, 1.0);
  float mott = fbm(uv, vec2(5.0), 4, 0.55, 2.0);
  float fine = vnoise(uv * 300.0, vec2(300.0), 3.0);
  float str = vnoise(uv * vec2(3.0, 96.0), vec2(3.0, 96.0), 4.0);
  float h = 0.5 + (peel - 0.5) * 0.55 + (fine - 0.5) * 0.14;
  vec3 col = vec3(0.90 + (mott - 0.5) * 0.14 + (str - 0.5) * 0.04);
  float rough = 0.40 + (mott - 0.5) * 0.22 + (peel - 0.5) * 0.08;
  return S(col, h, rough, 1.0);
}`,
  },

  /** Brushed steel: grain runs along u (circumferential on upright cylinders). */
  brushed: {
    bump: 0.0011,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float s1 = vnoise(uv * vec2(4.0, 512.0), vec2(4.0, 512.0), 1.0);
  float s2 = vnoise(uv * vec2(9.0, 230.0), vec2(9.0, 230.0), 2.0);
  float s3 = vnoise(uv * vec2(2.0, 96.0), vec2(2.0, 96.0), 3.0);
  float streak = s1 * 0.5 + s2 * 0.3 + s3 * 0.2;
  float smudge = fbm(uv, vec2(4.0), 4, 0.55, 5.0);
  vec2 q = vec2(uv.x * 2.0 + uv.y, uv.y * 2.0 - uv.x);
  float scr = scratchLines(q, vec2(3.0, 140.0), 0.014, 7.0);
  float h = 0.5 + (streak - 0.5) * 0.65 - scr * 0.3;
  vec3 col = vec3(0.61, 0.62, 0.64) * (0.88 + streak * 0.24) + scr * 0.07;
  float rough = 0.30 + (streak - 0.5) * 0.18 + (smudge - 0.5) * 0.22 + scr * 0.12;
  return S(col, h, rough, 1.0);
}`,
  },

  /** Hot-dip galvanised steel: crystalline spangle + white-rust bloom. */
  galvanised: {
    bump: 0.0012,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec3 v = voronoi(uv + warp2(uv, vec2(6.0), 9.0) * 0.02, vec2(16.0), 1.0, 1.0);
  vec3 v2 = voronoi(uv, vec2(41.0), 1.0, 5.0);
  float sp = v.y * 0.65 + v2.y * 0.35;
  float sp2 = fract(v.y * 7.31 + v2.y * 3.17);
  float fine = vnoise(uv * 320.0, vec2(320.0), 2.0);
  float blot = fbm(uv, vec2(3.0), 5, 0.55, 3.0);
  float bloom = smoothstep(0.55, 0.8, blot);
  float edge = smoothstep(0.0, 0.04, v.x) * smoothstep(0.0, 0.06, v2.x);
  vec3 col = vec3(0.56, 0.58, 0.61) * (0.74 + 0.38 * sp);
  col = mix(col, vec3(0.74, 0.75, 0.73), bloom * 0.4);
  float h = 0.5 + (sp - 0.5) * 0.25 * edge + (fine - 0.5) * 0.18;
  float rough = 0.34 + sp2 * 0.24 + bloom * 0.28;
  return S(col, h, rough, 1.0);
}`,
  },

  /** Parkerised gunmetal: fine grain, mottling, bright scratches. Albedo ≈ 0.7 (tint darkens). */
  gunmetal: {
    bump: 0.0012,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float grain = vnoise(uv * 340.0, vec2(340.0), 1.0) * 0.6 + vnoise(uv * 170.0, vec2(170.0), 2.0) * 0.4;
  float blot = fbm(uv, vec2(4.0), 5, 0.55, 3.0);
  float blot2 = fbm(uv, vec2(11.0), 3, 0.5, 4.0);
  vec2 q1 = vec2(uv.x * 2.0 + uv.y, uv.y * 2.0 - uv.x);
  vec2 q2 = vec2(uv.x - 3.0 * uv.y, 3.0 * uv.x + uv.y);
  float scr = max(scratchLines(q1, vec2(3.0, 120.0), 0.012, 7.0), scratchLines(q2, vec2(2.0, 90.0), 0.010, 11.0) * 0.7);
  float h = 0.5 + (grain - 0.5) * 0.55 - scr * 0.35;
  vec3 col = vec3(0.70, 0.72, 0.76) * (0.74 + 0.36 * blot + 0.12 * (grain - 0.5));
  col = mix(col, col * vec3(1.10, 0.97, 0.86), smoothstep(0.5, 0.75, blot2) * 0.35);
  col += scr * 0.22;
  float rough = 0.47 + (blot - 0.5) * 0.3 + (grain - 0.5) * 0.12 - scr * 0.2;
  return S(col, h, rough, 1.0);
}`,
  },

  /** Heat-blued steel: oxide colour bands (steel → blue → purple → bronze → straw). */
  heat: {
    bump: 0.0010,
    glsl: /* glsl */ `
vec3 heatRamp(float w) {
  vec3 c0 = vec3(0.30, 0.34, 0.42), c1 = vec3(0.07, 0.16, 0.46), c2 = vec3(0.30, 0.12, 0.42);
  vec3 c3 = vec3(0.58, 0.30, 0.14), c4 = vec3(0.78, 0.62, 0.30);
  vec3 c = mix(c0, c1, smoothstep(0.0, 0.34, w));
  c = mix(c, c2, smoothstep(0.38, 0.62, w));
  c = mix(c, c3, smoothstep(0.64, 0.82, w));
  return mix(c, c4, smoothstep(0.84, 1.0, w));
}
S surf(vec2 uv) {
  float s1 = vnoise(uv * vec2(4.0, 480.0), vec2(4.0, 480.0), 1.0);
  float s2 = vnoise(uv * vec2(8.0, 200.0), vec2(8.0, 200.0), 2.0);
  float streak = s1 * 0.6 + s2 * 0.4;
  float t = uv.y * 2.0 + (fbm(uv, vec2(3.0), 4, 0.5, 5.0) - 0.5) * 1.1 + (fbm(uv, vec2(14.0), 3, 0.5, 6.0) - 0.5) * 0.12;
  float w = pow(abs(fract(t) * 2.0 - 1.0), 2.4);
  vec3 col = mix(vec3(0.17, 0.20, 0.30), heatRamp(w), 0.3 + 0.6 * w) * (0.82 + 0.36 * streak);
  float soot = smoothstep(0.55, 0.85, fbm(uv, vec2(6.0), 4, 0.6, 8.0));
  col = mix(col, vec3(0.05, 0.05, 0.055), soot * 0.45);
  float h = 0.5 + (streak - 0.5) * 0.6;
  float rough = 0.26 + (streak - 0.5) * 0.16 + w * 0.1 + soot * 0.35;
  return S(col, h, rough, 1.0 - soot * 0.5);
}`,
  },

  /** Copper: drawn finish, brown oxide mottling, sparse verdigris (cav → non-metal). */
  copper: {
    bump: 0.0012,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float streak = vnoise(uv * vec2(5.0, 300.0), vec2(5.0, 300.0), 1.0) * 0.6 + vnoise(uv * vec2(11.0, 140.0), vec2(11.0, 140.0), 2.0) * 0.4;
  float ox = fbm(uv, vec2(4.0), 5, 0.55, 3.0);
  float pat = fbm(uv, vec2(4.0), 5, 0.55, 4.0);
  float patina = smoothstep(0.64, 0.78, pat);
  float pn = vnoise(uv * 110.0, vec2(110.0), 5.0);
  vec3 base = vec3(0.93, 0.58, 0.42);
  vec3 oxide = vec3(0.42, 0.21, 0.13);
  vec3 verd = vec3(0.26, 0.58, 0.47);
  vec3 col = mix(base, oxide, smoothstep(0.35, 0.72, ox) * 0.75) * (0.88 + 0.24 * streak);
  col = mix(col, verd * (0.7 + 0.5 * pn), patina);
  float h = 0.5 + (streak - 0.5) * 0.35 + patina * (pn - 0.3) * 0.4;
  float rough = mix(0.24 + ox * 0.26, 0.86, patina);
  return S(col, h, rough, 1.0 - patina);
}`,
  },

  /** Rubber: pebbled grain with dust in the lows. */
  rubber: {
    bump: 0.0022,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec3 w = worley(uv, vec2(120.0), 1.0, 1.0);
  float peb = 1.0 - smoothstep(0.0, 0.62, w.x);
  float dust = fbm(uv, vec2(6.0), 4, 0.55, 2.0);
  float fine = vnoise(uv * 400.0, vec2(400.0), 3.0);
  float scuff = scratchLines(vec2(uv.x * 2.0 + uv.y, uv.y * 2.0 - uv.x), vec2(2.0, 60.0), 0.03, 6.0);
  float h = 0.4 + peb * 0.5 + (fine - 0.5) * 0.1;
  vec3 col = vec3(0.55) * (0.82 + 0.25 * peb);
  float d = smoothstep(0.5, 0.8, dust) * (1.0 - peb * 0.7);
  col = mix(col, vec3(1.25, 1.18, 1.08), d * 0.3 + scuff * 0.2);
  float rough = 0.80 - peb * 0.14 + d * 0.15;
  return S(col, h, rough, 0.6 + 0.4 * peb);
}`,
  },

  /** Glazed ceramic: glassy, faint crazing, iron specks. */
  ceramic: {
    bump: 0.0010,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  vec3 v = voronoi(uv + warp2(uv, vec2(5.0), 7.0) * 0.03, vec2(7.0), 1.0, 1.0);
  float crack = smoothstep(0.012, 0.0, v.x) * smoothstep(0.42, 0.6, fbm(uv, vec2(3.0), 3, 0.5, 2.0));
  float wav = fbm(uv, vec2(6.0), 3, 0.5, 3.0);
  float speck = smoothstep(0.84, 0.9, vnoise(uv * 180.0, vec2(180.0), 4.0));
  vec3 col = vec3(0.93, 0.92, 0.89) * (0.95 + 0.08 * wav);
  col = mix(col, vec3(0.34, 0.28, 0.22), crack * 0.55 + speck * 0.45);
  float h = 0.5 + (wav - 0.5) * 0.45 - crack * 0.3;
  float rough = 0.09 + wav * 0.09 + crack * 0.35;
  return S(col, h, rough, 1.0 - crack * 0.6);
}`,
  },

  /** Carbon fibre, 2/2 twill. Tows arc over two cells; fibres run along each tow. */
  carbon: {
    bump: 0.0045,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  const float N = 24.0;
  vec2 p = uv * N, c = floor(p), f = fract(p);
  float k = mod(c.x + c.y, 4.0);
  float top = step(k, 1.5);
  float across = mix(f.y, f.x, top);
  float t = top > 0.5 ? (k + f.y) * 0.5 : (k - 2.0 + f.x) * 0.5;
  float prof = sin(across * PI);
  float crown = sin(t * PI);
  float fibW = vnoise(vec2(p.x * 18.0, p.y * 0.5), vec2(N * 18.0, N * 0.5), 1.0);
  float fibF = vnoise(vec2(p.x * 0.5, p.y * 18.0), vec2(N * 0.5, N * 18.0), 2.0);
  float fibre = mix(fibF, fibW, top);
  float h = (0.3 + 0.7 * pow(prof, 0.6)) * (0.5 + 0.5 * crown) + (fibre - 0.5) * 0.14;
  float gap = 1.0 - smoothstep(0.0, 0.16, prof);
  vec3 col = vec3(0.17, 0.175, 0.185) * (0.65 + 0.7 * fibre) * mix(0.72, 1.3, top) * (1.0 - gap * 0.6);
  float rough = mix(0.30, 0.52, fibre) + gap * 0.2;
  return S(col, h, rough, 1.0 - gap * 0.6);
}`,
  },

  /** Deck plating with diamond tread; tops polished by traffic, grime in the lows. */
  deck: {
    bump: 0.0050,
    glsl: /* glsl */ `
float loz(vec2 p, float sgn) {
  vec2 f = fract(p) - 0.5;
  vec2 r = vec2(f.x + sgn * f.y, f.x - sgn * f.y) * 0.7071;
  float d = length(r * vec2(1.0 / 0.34, 1.0 / 0.085));
  return smoothstep(1.0, 0.5, d);
}
S surf(vec2 uv) {
  const float N = 10.0;
  vec2 p = uv * N;
  float tr = max(loz(p, 1.0), loz(p + 0.5, -1.0));
  float grain = vnoise(uv * 320.0, vec2(320.0), 1.0);
  float blot = fbm(uv, vec2(3.0), 5, 0.55, 2.0);
  float worn = tr * smoothstep(0.30, 0.68, blot + (grain - 0.5) * 0.3);
  float lowm = (1.0 - tr) * smoothstep(0.38, 0.72, fbm(uv, vec2(6.0), 4, 0.6, 7.0));
  vec2 q = vec2(uv.x * 2.0 + uv.y, uv.y * 2.0 - uv.x);
  float scr = scratchLines(q, vec2(2.0, 70.0), 0.02, 9.0) * (0.4 + 0.6 * tr);
  vec3 col = vec3(0.47, 0.49, 0.52) * (0.78 + 0.3 * blot + (grain - 0.5) * 0.1);
  col = mix(col, vec3(0.80, 0.80, 0.80), tr * 0.25 + worn * 0.6 + scr * 0.35);
  col = mix(col, vec3(0.13, 0.115, 0.10), lowm * 0.38);
  float h = 0.1 + tr * 0.8 + (grain - 0.5) * 0.07 - scr * 0.08;
  float rough = mix(0.56, 0.27, worn) + lowm * 0.3 - scr * 0.1;
  float cav = (1.0 - lowm * 0.7) * mix(0.82, 1.0, tr);
  return S(col, h, rough, cav);
}`,
  },

  /** Bar grating: bearing bars + twisted cross rods over a dark void. cav = 0 in the holes. */
  grating: {
    bump: 0.0100,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  const float N = 14.0;
  vec2 p = uv * N, f = fract(p);
  float bar = smoothstep(0.17, 0.11, abs(f.x - 0.5));
  float fy = fract(p.y * 0.5);
  float rod = smoothstep(0.085, 0.045, abs(fy - 0.5));
  float twist = 0.75 + 0.25 * sin(p.x * PI * 4.0);
  float m = max(bar, rod * 0.8 * twist);
  float blot = fbm(uv, vec2(5.0), 4, 0.55, 2.0);
  float grain = vnoise(uv * 260.0, vec2(260.0), 3.0);
  float serr = 0.92 + 0.08 * sin(p.y * PI * 8.0);
  float worn = smoothstep(0.5, 0.75, blot) * bar;
  vec3 metal = vec3(0.42, 0.44, 0.47) * (0.75 + 0.35 * blot + (grain - 0.5) * 0.12);
  metal = mix(metal, vec3(0.72, 0.73, 0.74), worn * 0.6);
  vec3 col = mix(vec3(0.012, 0.012, 0.014), metal, smoothstep(0.05, 0.6, m));
  float h = m * serr;
  float rough = mix(0.95, 0.48 - worn * 0.2 + (grain - 0.5) * 0.1, smoothstep(0.05, 0.6, m));
  return S(col, h, rough, smoothstep(0.0, 0.7, m));
}`,
  },

  /** Photovoltaic cells: chamfered mono cells, busbars, fingers. */
  solar: {
    bump: 0.0012,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  const float N = 6.0;
  vec2 p = uv * N, c = floor(p), f = fract(p);
  vec2 a = abs(f - 0.5);
  float gap = max(smoothstep(0.468, 0.482, a.x), smoothstep(0.468, 0.482, a.y));
  gap = max(gap, smoothstep(0.86, 0.885, a.x + a.y));
  float bus = smoothstep(0.014, 0.007, abs(f.x - 0.25)) + smoothstep(0.014, 0.007, abs(f.x - 0.75));
  float finger = smoothstep(0.30, 0.12, abs(fract(f.y * 40.0) - 0.5));
  float id = hash1(c, vec2(N), 1.0);
  float crystal = fbm(uv, vec2(24.0), 3, 0.5, 2.0);
  vec3 col = mix(vec3(0.010, 0.036, 0.17), vec3(0.018, 0.075, 0.30), id * 0.6 + crystal * 0.4);
  col = mix(col, vec3(0.55, 0.57, 0.62), sat(bus * 0.7 + finger * 0.07));
  col = mix(col, vec3(0.05, 0.055, 0.06), gap);
  float h = 0.5 + bus * 0.25 + finger * 0.05 - gap * 0.35;
  float rough = 0.16 + crystal * 0.08 + gap * 0.4 + bus * 0.15;
  return S(col, h, rough, 1.0 - gap * 0.5);
}`,
  },

  /** Shared micro detail: isotropic grain, pits and hairline scratches (only the normal/rough texture is used). */
  micro: {
    bump: 0.0009,
    glsl: /* glsl */ `
S surf(vec2 uv) {
  float g = vnoise(uv * 180.0, vec2(180.0), 1.0) * 0.5 + vnoise(uv * 90.0, vec2(90.0), 2.0) * 0.3 + vnoise(uv * 40.0, vec2(40.0), 3.0) * 0.2;
  vec3 w = worley(uv, vec2(64.0), 1.0, 4.0);
  float pit = smoothstep(0.16, 0.05, w.x) * step(0.72, w.z);
  vec2 q1 = vec2(uv.x * 2.0 + uv.y, uv.y * 2.0 - uv.x);
  vec2 q2 = vec2(uv.x - 3.0 * uv.y, 3.0 * uv.x + uv.y);
  float scr = max(scratchLines(q1, vec2(3.0, 100.0), 0.02, 7.0), scratchLines(q2, vec2(2.0, 80.0), 0.02, 9.0));
  float h = 0.5 + (g - 0.5) * 0.7 - pit * 0.4 - scr * 0.35;
  return S(vec3(0.5), h, 0.5 + (g - 0.5) * 0.4 + scr * 0.2, 1.0 - pit * 0.5);
}`,
  },
} satisfies Record<string, SurfaceDef>;
