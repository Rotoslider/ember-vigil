/** Shared GLSL snippets (hashes, periodic gradient noise, fbm, worley). */
export const NOISE_GLSL = /* glsl */ `
float hash11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3 += dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 hash33(vec3 p3){ p3 = fract(p3*vec3(.1031,.1030,.0973)); p3 += dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
float gcorner(vec3 i, vec3 f, vec3 o, vec3 per){ return dot(hash33(mod(i+o, per))*2.0-1.0, f-o); }
/* periodic gradient noise, ~[-1,1] */
float gnoise(vec3 p, vec3 per){
  vec3 i = floor(p); vec3 f = p - i; vec3 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  float a = mix(mix(gcorner(i,f,vec3(0,0,0),per), gcorner(i,f,vec3(1,0,0),per), u.x),
                mix(gcorner(i,f,vec3(0,1,0),per), gcorner(i,f,vec3(1,1,0),per), u.x), u.y);
  float b = mix(mix(gcorner(i,f,vec3(0,0,1),per), gcorner(i,f,vec3(1,0,1),per), u.x),
                mix(gcorner(i,f,vec3(0,1,1),per), gcorner(i,f,vec3(1,1,1),per), u.x), u.y);
  return mix(a, b, u.z)*1.7;
}
float gnoise(vec3 p){ return gnoise(p, vec3(4096.0)); }
float fbm(vec3 p, vec3 per){ float a = 0.5, s = 0.0; for (int k = 0; k < 5; k++){ s += a*gnoise(p, per); p *= 2.0; per *= 2.0; a *= 0.5; } return s; }
float fbm(vec3 p){ return fbm(p, vec3(4096.0)); }
/* worley F1 distance (0 at a feature point) */
float worley(vec3 p, vec3 per){
  vec3 i = floor(p), f = p - i; float d = 1e9;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec3 o = vec3(float(x), float(y), float(z)); vec3 r = o + hash33(mod(i+o, per)) - f; d = min(d, dot(r, r));
  }
  return sqrt(d);
}
float worley(vec3 p){ return worley(p, vec3(4096.0)); }
`;
