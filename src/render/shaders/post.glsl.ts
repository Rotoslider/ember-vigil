/** Fragment shaders of the post chain (GLSL ES 3.0, appended to FS_HEADER from fullscreen.ts). */
import { GLSL_EVG_DECL, GLSL_EV_COMMON } from '../globals';

const DEPTH_FNS = /* glsl */ `
uniform vec4 uProj; // near, far, P00, P11
float evViewZ( float depth ) {
	return ( uProj.x * uProj.y ) / ( uProj.y - depth * ( uProj.y - uProj.x ) );
}
vec3 evViewPos( vec2 uv, float depth ) {
	float z = evViewZ( depth );
	vec2 ndc = uv * 2.0 - 1.0;
	return vec3( ndc.x * z / uProj.z, ndc.y * z / uProj.w, - z );
}
`;

/** Copies depth into an R32F colour target that is never bound while the scene renders (soft particles). */
export const DEPTH_COPY_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform vec4 uPart; // xy: part of the scene target that was drawn, zw: size of the target
void main() {
	if ( uPart.x >= 1.0 && uPart.y >= 1.0 ) { outColor = vec4( textureLod( tDepth, vUv, 0.0 ).r, 0.0, 0.0, 1.0 ); return; }
	// the scene is smaller than the picture (frame rate held): interpolate on surfaces, keep the edges of objects hard.
	// Depth-buffer values are linear across a plane on the screen, so the result is exact there.
	vec2 p = vUv * uPart.xy * uPart.zw - 0.5;
	ivec2 lo = ivec2( 0 ), hi = ivec2( uPart.xy * uPart.zw + 0.5 ) - 1, i = ivec2( floor( p ) );
	vec2 f = fract( p );
	float a = texelFetch( tDepth, clamp( i, lo, hi ), 0 ).r;
	float b = texelFetch( tDepth, clamp( i + ivec2( 1, 0 ), lo, hi ), 0 ).r;
	float c = texelFetch( tDepth, clamp( i + ivec2( 0, 1 ), lo, hi ), 0 ).r;
	float d = texelFetch( tDepth, clamp( i + ivec2( 1, 1 ), lo, hi ), 0 ).r;
	float near = min( min( a, b ), min( c, d ) ), far = max( max( a, b ), max( c, d ) );
	float hard = f.y < 0.5 ? ( f.x < 0.5 ? a : b ) : ( f.x < 0.5 ? c : d );
	// 1 - depth goes with 1 / distance: a spread under 0.4% of the distance is one surface
	outColor = vec4( far - near < 0.004 * ( 1.0 - near ) ? mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y ) : hard, 0.0, 0.0, 1.0 );
}
`;

/** Writes scene depth into the bound target's depth buffer (colour writes disabled by the pass). */
export const DEPTH_FILL_FRAG = /* glsl */ `
uniform sampler2D tDepth;
void main() {
	outColor = vec4( 0.0 );
	gl_FragDepth = texture( tDepth, vUv ).r;
}
`;

/**
 * Ground-truth-style horizon AO from the depth buffer (normals reconstructed from depth so that
 * vertex-animated / instanced / custom-shader geometry needs no prepass variant).
 */
export const GTAO_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uInvRes;      // of the depth texture
uniform vec2 uAoRes;       // of this target
uniform float uRadius;
uniform float uPower;
uniform int uSlices;
uniform int uSteps;
${DEPTH_FNS}
#define PI 3.14159265
#define HALF_PI 1.5707963

float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }

void main() {
	float d = textureLod( tDepth, vUv, 0.0 ).r;
	if ( d >= 0.99999 ) { outColor = vec4( 1.0 ); return; }
	vec3 P = evViewPos( vUv, d );

	// normal from the nearer depth neighbours on each axis
	vec2 ex = vec2( uInvRes.x, 0.0 );
	vec2 ey = vec2( 0.0, uInvRes.y );
	float dl = textureLod( tDepth, vUv - ex, 0.0 ).r;
	float dr = textureLod( tDepth, vUv + ex, 0.0 ).r;
	float db = textureLod( tDepth, vUv - ey, 0.0 ).r;
	float dt = textureLod( tDepth, vUv + ey, 0.0 ).r;
	vec3 ddx = abs( dl - d ) < abs( dr - d ) ? P - evViewPos( vUv - ex, dl ) : evViewPos( vUv + ex, dr ) - P;
	vec3 ddy = abs( db - d ) < abs( dt - d ) ? P - evViewPos( vUv - ey, db ) : evViewPos( vUv + ey, dt ) - P;
	vec3 N = normalize( cross( ddx, ddy ) );
	vec3 V = normalize( - P );
	// pull the reconstruction point off the surface a little to avoid self-occlusion
	P += N * ( 0.002 * - P.z );

	float radius = uRadius * clamp( - P.z / 40.0, 0.35, 2.5 );
	float rPix = radius * uProj.w * 0.5 * uAoRes.y / - P.z;
	rPix = min( rPix, uAoRes.y * 0.12 );
	if ( rPix < 1.5 ) { outColor = vec4( 1.0 ); return; }

	vec2 fc = gl_FragCoord.xy;
	float nDir = ign( fc );
	float nStep = ign( fc + vec2( 17.0, 43.0 ) );
	float vis = 0.0;
	for ( int s = 0; s < uSlices; s ++ ) {
		float phi = ( float( s ) + nDir ) * PI / float( uSlices );
		vec2 om = vec2( cos( phi ), sin( phi ) );
		vec3 dirV = vec3( om, 0.0 );
		vec3 ortho = dirV - dot( dirV, V ) * V;
		vec3 axis = normalize( cross( dirV, V ) );
		vec3 projN = N - axis * dot( N, axis );
		float projLen = length( projN ) + 1e-5;
		float sgn = sign( dot( ortho, projN ) );
		float cosN = clamp( dot( projN, V ) / projLen, 0.0, 1.0 );
		float n = sgn * acos( cosN );
		float hc0 = -1.0;
		float hc1 = -1.0;
		for ( int j = 0; j < uSteps; j ++ ) {
			float t = ( float( j ) + 0.25 + 0.75 * nStep ) / float( uSteps );
			t *= t;
			vec2 off = om * ( max( rPix * t, 1.0 ) ) / uAoRes;
			vec2 u1 = vUv + off;
			vec2 u0 = vUv - off;
			vec3 S1 = evViewPos( u1, textureLod( tDepth, u1, 0.0 ).r ) - P;
			vec3 S0 = evViewPos( u0, textureLod( tDepth, u0, 0.0 ).r ) - P;
			float l1 = length( S1 );
			float l0 = length( S0 );
			float c1 = mix( dot( S1 / l1, V ), -1.0, smoothstep( radius * 0.45, radius, l1 ) );
			float c0 = mix( dot( S0 / l0, V ), -1.0, smoothstep( radius * 0.45, radius, l0 ) );
			hc1 = max( hc1, c1 );
			hc0 = max( hc0, c0 );
		}
		float h0 = - acos( clamp( hc0, -1.0, 1.0 ) );
		float h1 = acos( clamp( hc1, -1.0, 1.0 ) );
		h0 = n + max( h0 - n, - HALF_PI );
		h1 = n + min( h1 - n, HALF_PI );
		float a = 0.25 * ( - cos( 2.0 * h0 - n ) + cosN + 2.0 * h0 * sin( n ) )
		        + 0.25 * ( - cos( 2.0 * h1 - n ) + cosN + 2.0 * h1 * sin( n ) );
		vis += projLen * a;
	}
	vis = clamp( vis / float( uSlices ), 0.0, 1.0 );
	outColor = vec4( pow( vis, uPower ), 0.0, 0.0, 1.0 );
}
`;

/** Separable depth-aware blur (AO, volumetrics). */
export const BILATERAL_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tDepth;
uniform vec2 uDir;      // texel step in uv
uniform float uSharp;
${DEPTH_FNS}
void main() {
	float d0 = evViewZ( textureLod( tDepth, vUv, 0.0 ).r );
	vec4 acc = textureLod( tInput, vUv, 0.0 ) * 0.2;
	float wsum = 0.2;
	for ( int i = 1; i <= 4; i ++ ) {
		float g = i == 1 ? 0.17 : ( i == 2 ? 0.12 : ( i == 3 ? 0.07 : 0.035 ) );
		for ( int s = -1; s <= 1; s += 2 ) {
			vec2 uv = vUv + uDir * float( i * s );
			float d = evViewZ( textureLod( tDepth, uv, 0.0 ).r );
			float w = g * exp( - abs( d - d0 ) / ( 0.02 * d0 + 0.02 ) * uSharp );
			acc += textureLod( tInput, uv, 0.0 ) * w;
			wsum += w;
		}
	}
	outColor = acc / wsum;
}
`;

/** scene × AO → HDR working target, and scene depth → its depth buffer so FX can depth-test. */
export const COMBINE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
#ifdef USE_AO
uniform sampler2D tAO;
uniform float uAoStrength;
uniform vec3 uAoColor;
#endif
${GLSL_EVG_DECL}
${GLSL_EV_COMMON}
${DEPTH_FNS}
uniform vec4 uPart; // xy: part of the scene target that was drawn, zw: size of the target
vec3 tap( vec2 uv, vec2 top ) {
	vec3 c = textureLod( tScene, min( uv, top ), 0.0 ).rgb;
	return c / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); // compressed, so that lamps do not ring
}
/** Catmull-Rom from five bilinear taps: a slightly smaller scene stays as crisp as the full one. */
vec3 enlarged( vec2 uv ) {
	vec2 size = uPart.zw, top = uPart.xy - 0.5 / size;
	vec2 p = uv * uPart.xy * size, c = floor( p - 0.5 ) + 0.5, f = p - c, f2 = f * f, f3 = f2 * f;
	vec2 w0 = -0.5 * f3 + f2 - 0.5 * f, w3 = 0.5 * f3 - 0.5 * f2, w2 = -1.5 * f3 + 2.0 * f2 + 0.5 * f, w1 = 1.0 - w0 - w2 - w3;
	vec2 w12 = w1 + w2, t12 = ( c + w2 / w12 ) / size, t0 = ( c - 1.0 ) / size, t3 = ( c + 2.0 ) / size;
	vec4 s = vec4( tap( t12, top ), 1.0 ) * ( w12.x * w12.y );
	s += vec4( tap( vec2( t12.x, t0.y ), top ), 1.0 ) * ( w12.x * w0.y );
	s += vec4( tap( vec2( t0.x, t12.y ), top ), 1.0 ) * ( w0.x * w12.y );
	s += vec4( tap( vec2( t3.x, t12.y ), top ), 1.0 ) * ( w3.x * w12.y );
	s += vec4( tap( vec2( t12.x, t3.y ), top ), 1.0 ) * ( w12.x * w3.y );
	vec3 r = clamp( s.rgb / s.a, 0.0, 0.9995 );
	return r / ( 1.0 - max( r.r, max( r.g, r.b ) ) );
}
void main() {
	vec3 c = uPart.x < 1.0 || uPart.y < 1.0 ? enlarged( vUv ) : textureLod( tScene, vUv, 0.0 ).rgb;
	float depth = texture( tDepth, vUv ).r;
	#ifdef USE_AO
		float ao = texture( tAO, vUv ).r;
		float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
		// emissive / very bright pixels are light sources, not occludees; fogged pixels are mostly in-scatter
		float keep = smoothstep( 2.5, 9.0, l );
		if ( depth < 0.99999 ) keep = max( keep, evFog( evViewZ( depth ) ).a );
		ao = mix( 1.0, ao, uAoStrength * ( 1.0 - keep ) );
		c *= mix( uAoColor, vec3( 1.0 ), ao );
	#endif
	outColor = vec4( max( c, vec3( 0.0 ) ), 1.0 );
	gl_FragDepth = depth;
}
`;

/** Ray-marched single scattering of the key light through height fog, shadowed by the cascades and the cloud gobo. */
export const VOLUMETRIC_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tShadow0;
uniform sampler2D tShadow1;
uniform sampler2D tShadow2;
uniform sampler2D tShadow3;
uniform mat4 uShadowMat[ 4 ];
uniform int uSteps;
uniform float uDensity;
uniform float uMaxDist;
${GLSL_EVG_DECL}
${GLSL_EV_COMMON}
${DEPTH_FNS}
float shadowTap( sampler2D map, mat4 m, vec3 wp ) {
	vec4 sc = m * vec4( wp, 1.0 );
	vec3 c = sc.xyz / sc.w;
	if ( c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0 ) return 1.0;
	return step( c.z - 0.0005, textureLod( map, c.xy, 0.0 ).r );
}
void main() {
	float depth = textureLod( tDepth, vUv, 0.0 ).r;
	float viewZ = depth >= 0.99999 ? uMaxDist : min( evViewZ( depth ), uMaxDist );
	vec2 ndc = vUv * 2.0 - 1.0;
	vec3 ray = evG[ 6 ].xyz + ndc.x * evG[ 4 ].xyz + ndc.y * evG[ 5 ].xyz;
	vec3 cam = evG[ 3 ].xyz;
	float rayLen = length( ray );
	float k = evG[ 1 ].w;
	float base = evG[ 2 ].w;
	int cascades = int( evG[ 7 ].x );
	float upThin = mix( 1.0, 0.35, smoothstep( 0.02, 0.35, ray.y / rayLen ) ); // keep the cloud deck readable
	float dz = viewZ / float( uSteps );
	vec2 fc = gl_FragCoord.xy;
	float jit = fract( evIGN( fc ) + 0.5 * evHash12( floor( fc * 0.5 ) ) );
	float acc = 0.0;
	float T = 1.0;
	float cloud = 1.0;
	for ( int i = 0; i < uSteps; i ++ ) {
		float z = ( float( i ) + jit ) * dz;
		vec3 wp = cam + ray * z;
		float dens = uDensity * upThin * exp( clamp( - k * ( wp.y - base ), -8.0, 3.0 ) );
		float sh = 1.0;
		if ( cascades > 0 ) {
			if ( z < evG[ 8 ].y || cascades == 1 ) sh = shadowTap( tShadow0, uShadowMat[ 0 ], wp );
			else if ( z < evG[ 9 ].y || cascades == 2 ) sh = shadowTap( tShadow1, uShadowMat[ 1 ], wp );
			else if ( z < evG[ 10 ].y || cascades == 3 ) sh = shadowTap( tShadow2, uShadowMat[ 2 ], wp );
			else sh = shadowTap( tShadow3, uShadowMat[ 3 ], wp );
		}
		// cloud shadows are tens of metres wide: a look every third step is plenty (three noise octaves cost as much as the rest)
		if ( i % 3 == 0 ) cloud = evCloudShadow( cam + ray * ( z + dz ) );
		sh *= cloud;
		float stepLen = dz * rayLen;
		acc += T * dens * sh * stepLen;
		T *= exp( - dens * stepLen * 0.6 );
	}
	outColor = vec4( acc, T, viewZ, 1.0 );
}
`;

/** Bloom prefilter: 13-tap downsample with Karis average + soft-knee threshold. */
export const BLOOM_PREFILTER_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;       // of the source
uniform vec4 uThreshold;   // threshold, knee, exposure, clampMax
vec3 prefilter( vec3 c ) {
	c = min( c * uThreshold.z, vec3( uThreshold.w ) );
	float br = max( c.r, max( c.g, c.b ) );
	float soft = clamp( br - uThreshold.x + uThreshold.y, 0.0, 2.0 * uThreshold.y );
	soft = soft * soft / ( 4.0 * uThreshold.y + 1e-4 );
	float contrib = max( soft, br - uThreshold.x ) / max( br, 1e-4 );
	return c * contrib;
}
float karis( vec3 c ) { return 1.0 / ( 1.0 + dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ); }
void main() {
	vec2 t = uTexel;
	vec3 a = prefilter( texture( tInput, vUv + t * vec2( -2.0, 2.0 ) ).rgb );
	vec3 b = prefilter( texture( tInput, vUv + t * vec2( 0.0, 2.0 ) ).rgb );
	vec3 c = prefilter( texture( tInput, vUv + t * vec2( 2.0, 2.0 ) ).rgb );
	vec3 d = prefilter( texture( tInput, vUv + t * vec2( -2.0, 0.0 ) ).rgb );
	vec3 e = prefilter( texture( tInput, vUv ).rgb );
	vec3 f = prefilter( texture( tInput, vUv + t * vec2( 2.0, 0.0 ) ).rgb );
	vec3 g = prefilter( texture( tInput, vUv + t * vec2( -2.0, -2.0 ) ).rgb );
	vec3 h = prefilter( texture( tInput, vUv + t * vec2( 0.0, -2.0 ) ).rgb );
	vec3 i = prefilter( texture( tInput, vUv + t * vec2( 2.0, -2.0 ) ).rgb );
	vec3 j = prefilter( texture( tInput, vUv + t * vec2( -1.0, 1.0 ) ).rgb );
	vec3 k = prefilter( texture( tInput, vUv + t * vec2( 1.0, 1.0 ) ).rgb );
	vec3 l = prefilter( texture( tInput, vUv + t * vec2( -1.0, -1.0 ) ).rgb );
	vec3 m = prefilter( texture( tInput, vUv + t * vec2( 1.0, -1.0 ) ).rgb );
	vec3 g0 = ( j + k + l + m ) * 0.25;
	vec3 g1 = ( a + b + d + e ) * 0.25;
	vec3 g2 = ( b + c + e + f ) * 0.25;
	vec3 g3 = ( d + e + g + h ) * 0.25;
	vec3 g4 = ( e + f + h + i ) * 0.25;
	float w0 = karis( g0 ) * 0.5;
	float w1 = karis( g1 ) * 0.125;
	float w2 = karis( g2 ) * 0.125;
	float w3 = karis( g3 ) * 0.125;
	float w4 = karis( g4 ) * 0.125;
	outColor = vec4( ( g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4 ) / ( w0 + w1 + w2 + w3 + w4 ), 1.0 );
}
`;

export const BLOOM_DOWN_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
void main() {
	vec2 t = uTexel;
	vec3 a = texture( tInput, vUv + t * vec2( -2.0, 2.0 ) ).rgb;
	vec3 b = texture( tInput, vUv + t * vec2( 0.0, 2.0 ) ).rgb;
	vec3 c = texture( tInput, vUv + t * vec2( 2.0, 2.0 ) ).rgb;
	vec3 d = texture( tInput, vUv + t * vec2( -2.0, 0.0 ) ).rgb;
	vec3 e = texture( tInput, vUv ).rgb;
	vec3 f = texture( tInput, vUv + t * vec2( 2.0, 0.0 ) ).rgb;
	vec3 g = texture( tInput, vUv + t * vec2( -2.0, -2.0 ) ).rgb;
	vec3 h = texture( tInput, vUv + t * vec2( 0.0, -2.0 ) ).rgb;
	vec3 i = texture( tInput, vUv + t * vec2( 2.0, -2.0 ) ).rgb;
	vec3 j = texture( tInput, vUv + t * vec2( -1.0, 1.0 ) ).rgb;
	vec3 k = texture( tInput, vUv + t * vec2( 1.0, 1.0 ) ).rgb;
	vec3 l = texture( tInput, vUv + t * vec2( -1.0, -1.0 ) ).rgb;
	vec3 m = texture( tInput, vUv + t * vec2( 1.0, -1.0 ) ).rgb;
	vec3 o = e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125;
	outColor = vec4( o, 1.0 );
}
`;

/** 3×3 tent upsample of the lower mip, added to the current mip (rendered with additive blending off; we sum here). */
export const BLOOM_UP_FRAG = /* glsl */ `
uniform sampler2D tLow;    // smaller mip (already accumulated)
uniform sampler2D tHigh;   // this level's downsample
uniform vec2 uTexel;       // of tLow
uniform float uSpread;
void main() {
	vec2 t = uTexel * uSpread;
	vec3 s = texture( tLow, vUv ).rgb * 4.0;
	s += ( texture( tLow, vUv + vec2( t.x, 0.0 ) ).rgb + texture( tLow, vUv - vec2( t.x, 0.0 ) ).rgb
	     + texture( tLow, vUv + vec2( 0.0, t.y ) ).rgb + texture( tLow, vUv - vec2( 0.0, t.y ) ).rgb ) * 2.0;
	s += texture( tLow, vUv + t ).rgb + texture( tLow, vUv - t ).rgb
	   + texture( tLow, vUv + vec2( t.x, - t.y ) ).rgb + texture( tLow, vUv + vec2( - t.x, t.y ) ).rgb;
	outColor = vec4( texture( tHigh, vUv ).rgb + s / 16.0, 1.0 );
}
`;

/** Half-res depth-of-field gather. rgb = blurred colour, a = blend factor. */
export const DOF_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform vec2 uInvRes;      // full-res texel
uniform float uFocus;      // view depth in focus
uniform float uAmount;
uniform float uMaxRadius;  // pixels at full res
${DEPTH_FNS}
float cocAt( vec2 uv ) {
	float d = texture( tDepth, uv ).r;
	float z = d >= 0.99999 ? uProj.y : evViewZ( d );
	float rel = ( z - uFocus ) / uFocus;
	// generous in-focus band around the target; far field blurs slower than near
	float c = rel > 0.0 ? smoothstep( 0.22, 1.6, rel ) : smoothstep( 0.16, 0.7, - rel );
	return c * uAmount;
}
void main() {
	float coc = cocAt( vUv );
	float radius = coc * uMaxRadius;
	if ( radius < 0.4 ) { outColor = vec4( texture( tScene, vUv ).rgb, 0.0 ); return; }
	float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
	vec3 acc = vec3( 0.0 );
	float wsum = 0.0;
	const int N = 28;
	for ( int i = 0; i < N; i ++ ) {
		float r = sqrt( ( float( i ) + 0.5 ) / float( N ) );
		float th = float( i ) * 2.399963229728653 + phi;
		vec2 uv = vUv + vec2( cos( th ), sin( th ) ) * r * radius * uInvRes;
		float sc = cocAt( uv );
		// a sample only contributes if its own blur disc reaches this pixel (keeps sharp things from smearing out)
		float w = smoothstep( 0.0, 0.25, sc * uMaxRadius - r * radius + 0.75 ) ;
		vec3 c = texture( tScene, uv ).rgb;
		w *= 1.0 / ( 1.0 + dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) * 0.25 );
		acc += c * w;
		wsum += w;
	}
	vec3 col = wsum > 0.0 ? acc / wsum : texture( tScene, vUv ).rgb;
	outColor = vec4( col, smoothstep( 0.4, 2.2, radius ) );
}
`;

/** HDR resolve: refraction, fringe, shafts, DoF, bloom, exposure, grade, tone map, vignettes → sRGB. */
export const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tVol;
uniform sampler2D tDof;
uniform sampler2D tDistort;
uniform sampler2D tDebug;
uniform vec2 uInvRes;
uniform float uAspect;
uniform float uTime;
uniform float uExposure;
uniform float uBloom;
uniform vec4 uShaft;        // rgb colour * strength, a = phase anisotropy
uniform vec4 uFx;           // x chroma, y pulse, z vignette, w danger
uniform vec4 uFlash;        // rgb, a intensity
uniform vec4 uGradeA;       // saturation, contrast, temperature, tint
uniform vec3 uLift;
uniform vec3 uGamma;
uniform vec3 uGain;
uniform float uPowerLoss;
uniform int uTonemap;       // 0 AgX, 1 ACES
uniform int uDebug;
uniform sampler2D tDepth;
uniform float uVolMaxDist;
${GLSL_EVG_DECL}
${DEPTH_FNS}

const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );

/** Depth-aware upsample of the half-res shaft buffer (r = in-scatter, g = transmittance, b = view depth). */
vec2 volAt( vec2 uv ) {
	vec2 sz = vec2( textureSize( tVol, 0 ) );
	float d = textureLod( tDepth, uv, 0.0 ).r;
	float z0 = d >= 0.99999 ? uVolMaxDist : min( evViewZ( d ), uVolMaxDist );
	vec2 p = uv * sz - 0.5;
	vec2 f = fract( p );
	ivec2 ip = ivec2( floor( p ) );
	ivec2 mx = ivec2( sz ) - 1;
	vec2 acc = vec2( 0.0 );
	float ws = 0.0;
	for ( int i = 0; i < 4; i ++ ) {
		ivec2 o = ivec2( i & 1, i >> 1 );
		vec3 v = texelFetch( tVol, clamp( ip + o, ivec2( 0 ), mx ), 0 ).rgb;
		vec2 b = mix( 1.0 - f, f, vec2( o ) );
		float w = ( b.x * b.y + 0.02 ) / ( 1e-3 + abs( v.b - z0 ) / ( 0.05 * z0 + 0.05 ) );
		acc += v.rg * w;
		ws += w;
	}
	return acc / ws;
}
vec3 sceneAt( vec2 uv ) {
	vec3 s = texture( tScene, uv ).rgb;
	#ifdef USE_DOF
		vec4 dof = texture( tDof, uv );
		s = mix( s, dof.rgb, dof.a );
	#endif
	return s;
}

// AgX (minimal fit by B. Wrensch, MIT) with a punchier look
vec3 agxContrast( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 tonemapAgX( vec3 c ) {
	const mat3 inM = mat3( 0.842479062253094, 0.0423282422610123, 0.0423756549057051,
	                       0.0784335999999992, 0.878468636469772, 0.0784336,
	                       0.0792237451477643, 0.0791661274605434, 0.879142973793104 );
	const mat3 outM = mat3( 1.19687900512017, -0.0528968517574562, -0.0529716355144438,
	                        -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
	                        -0.0990297440797205, -0.0989611768448433, 1.15107367264116 );
	c = inM * c;
	c = clamp( ( log2( max( c, 1e-10 ) ) + 12.47393 ) / 16.5, 0.0, 1.0 );
	c = agxContrast( c );
	// look: slope / power / saturation
	float l = dot( c, LUMA );
	c = pow( max( c, 0.0 ), vec3( 1.22 ) );
	c = l + 1.28 * ( c - l );
	c = outM * c;
	return pow( clamp( c, 0.0, 1.0 ), vec3( 2.2 ) );
}
// ACES (S. Hill fit)
vec3 tonemapACES( vec3 c ) {
	const mat3 inM = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 );
	const mat3 outM = mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 );
	c = inM * ( c / 0.6 );
	vec3 a = c * ( c + 0.0245786 ) - 0.000090537;
	vec3 b = c * ( 0.983729 * c + 0.4329510 ) + 0.238081;
	return clamp( outM * ( a / b ), 0.0, 1.0 );
}
vec3 toSRGB( vec3 c ) {
	return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) );
}

void main() {
	vec2 uv = vUv;
	vec2 cen = uv - 0.5;
	float pulse = uFx.y;
	// pulse: brief zoom kick
	uv = 0.5 + cen * ( 1.0 - pulse * 0.022 );
	// refraction from the distortion buffer
	vec2 dis = clamp( texture( tDistort, uv ).rg, vec2( -0.2 ), vec2( 0.2 ) );
	uv += dis;
	cen = uv - 0.5;
	float r2 = dot( cen * vec2( uAspect, 1.0 ), cen * vec2( uAspect, 1.0 ) );
	// chromatic fringe: grows to the corners, kicked by pulses and by refraction strength
	float ca = ( uFx.x * r2 + pulse * 0.012 * ( 0.3 + r2 ) + length( dis ) * 0.35 );
	vec3 col;
	if ( ca > 0.00015 ) {
		vec2 o = cen * ca;
		col.r = sceneAt( uv + o ).r;
		col.g = sceneAt( uv ).g;
		col.b = sceneAt( uv - o ).b;
	} else {
		col = sceneAt( uv );
	}

	// volumetric light shafts
	#ifdef USE_VOL
	if ( dot( uShaft.rgb, vec3( 1.0 ) ) > 0.0 ) {
		vec2 ndc = uv * 2.0 - 1.0;
		vec3 ray = normalize( evG[ 6 ].xyz + ndc.x * evG[ 4 ].xyz + ndc.y * evG[ 5 ].xyz );
		float mu = dot( ray, evG[ 2 ].xyz );
		float g = uShaft.a;
		float hg = ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * mu, 1.5 );
		float phase = 0.12 + 0.5 * min( hg, 2.2 );
		vec2 vol = volAt( uv );
		col *= mix( 1.0, vol.g, 0.55 ); // the medium also dims what is behind it, so shafts add contrast, not a wash
		col += uShaft.rgb * phase * vol.r;
	}
	#endif

	vec3 bloom = texture( tBloom, uv ).rgb;
	col = col * uExposure + bloom * uBloom;

	// white balance
	float temp = uGradeA.z - uPowerLoss * 0.22;
	float tint = uGradeA.w;
	vec3 wb = vec3( 1.0 + temp * 0.32, 1.0 - abs( temp ) * 0.04 - tint * 0.25, 1.0 - temp * 0.32 );
	wb.rb *= 1.0 + tint * 0.12;
	col *= wb / dot( wb, LUMA );
	// saturation + contrast around mid grey (scene-referred)
	float l = dot( col, LUMA );
	float sat = uGradeA.x * ( 1.0 - uPowerLoss * 0.62 );
	col = max( l + ( col - l ) * sat, 0.0 );
	col = 0.18 * pow( col / 0.18, vec3( uGradeA.y ) );
	col *= 1.0 - uPowerLoss * 0.16;

	col = uTonemap == 0 ? tonemapAgX( col ) : tonemapACES( col );

	// lift / gamma / gain (display-referred)
	col = uGain * ( col + uLift * ( 1.0 - col ) );
	col = pow( max( col, 0.0 ), 1.0 / uGamma );

	// vignette
	vec2 vc = ( vUv - 0.5 ) * vec2( mix( 1.0, uAspect, 0.35 ), 1.0 );
	float vd = dot( vc, vc );
	col *= mix( 1.0, smoothstep( 0.95, 0.12, vd ), uFx.z );
	// danger: pulsing red edge
	float dng = uFx.w;
	if ( dng > 0.001 ) {
		float beat = 0.72 + 0.28 * sin( uTime * 5.2 );
		float edge = smoothstep( 0.1, 0.62, vd ) * dng * beat;
		col = mix( col, col * vec3( 1.0, 0.22, 0.16 ) + vec3( 0.5, 0.02, 0.0 ) * edge, edge * 0.85 );
	}
	// flash
	col += uFlash.rgb * uFlash.a * ( 0.75 + 0.25 * smoothstep( 0.8, 0.0, vd ) );

	if ( uDebug == 1 ) col = texture( tDebug, vUv ).rrr;
	else if ( uDebug == 2 ) col = vec3( texture( tVol, vUv ).r * 4.0 );
	else if ( uDebug == 3 ) col = tonemapACES( bloom );
	else if ( uDebug == 4 ) col = vec3( abs( texture( tDistort, vUv ).rg ) * 20.0, 0.0 );

	col = clamp( col, 0.0, 1.0 );
	outColor = vec4( toSRGB( col ), dot( toSRGB( col ), LUMA ) );
}
`;

/** FXAA (console-style, luma in alpha) for the low tier. */
export const FXAA_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uInvRes;
void main() {
	vec3 rgbM = texture( tInput, vUv ).rgb;
	float lM = texture( tInput, vUv ).a;
	float lNW = texture( tInput, vUv + vec2( -1.0, -1.0 ) * uInvRes ).a;
	float lNE = texture( tInput, vUv + vec2( 1.0, -1.0 ) * uInvRes ).a;
	float lSW = texture( tInput, vUv + vec2( -1.0, 1.0 ) * uInvRes ).a;
	float lSE = texture( tInput, vUv + vec2( 1.0, 1.0 ) * uInvRes ).a;
	float lMin = min( lM, min( min( lNW, lNE ), min( lSW, lSE ) ) );
	float lMax = max( lM, max( max( lNW, lNE ), max( lSW, lSE ) ) );
	if ( lMax - lMin < max( 0.0312, lMax * 0.125 ) ) { outColor = vec4( rgbM, lM ); return; }
	vec2 dir = vec2( - ( ( lNW + lNE ) - ( lSW + lSE ) ), ( lNW + lSW ) - ( lNE + lSE ) );
	float reduce = max( ( lNW + lNE + lSW + lSE ) * 0.03125, 1.0 / 128.0 );
	float rcp = 1.0 / ( min( abs( dir.x ), abs( dir.y ) ) + reduce );
	dir = clamp( dir * rcp, vec2( -8.0 ), vec2( 8.0 ) ) * uInvRes;
	vec4 a = 0.5 * ( texture( tInput, vUv + dir * ( 1.0 / 3.0 - 0.5 ) ) + texture( tInput, vUv + dir * ( 2.0 / 3.0 - 0.5 ) ) );
	vec4 b = a * 0.5 + 0.25 * ( texture( tInput, vUv + dir * -0.5 ) + texture( tInput, vUv + dir * 0.5 ) );
	outColor = ( b.a < lMin || b.a > lMax ) ? a : b;
}
`;

/** Present: upscale, contrast-adaptive sharpen, film grain, dither. Input and output are sRGB-encoded. */
export const FINAL_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uInvRes;     // of the input
uniform float uSharpen;
uniform float uGrain;
uniform float uTime;
float h12( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}
void main() {
	vec3 c = texture( tInput, vUv ).rgb;
	if ( uSharpen > 0.0 ) {
		vec3 n = texture( tInput, vUv + vec2( 0.0, uInvRes.y ) ).rgb;
		vec3 s = texture( tInput, vUv - vec2( 0.0, uInvRes.y ) ).rgb;
		vec3 e = texture( tInput, vUv + vec2( uInvRes.x, 0.0 ) ).rgb;
		vec3 w = texture( tInput, vUv - vec2( uInvRes.x, 0.0 ) ).rgb;
		vec3 mn = min( c, min( min( n, s ), min( e, w ) ) );
		vec3 mx = max( c, max( max( n, s ), max( e, w ) ) );
		// CAS: sharpen less where local contrast is already high
		vec3 amp = sqrt( clamp( min( mn, 1.0 - mx ) / max( mx, 1e-3 ), 0.0, 1.0 ) );
		vec3 wgt = - amp * mix( 0.125, 0.2, uSharpen ) * uSharpen;
		c = clamp( ( c + ( n + s + e + w ) * wgt ) / ( 1.0 + 4.0 * wgt ), 0.0, 1.0 );
	}
	vec2 px = gl_FragCoord.xy;
	float t = floor( uTime * 24.0 );
	float g1 = h12( px + t * 17.13 );
	float g2 = h12( px * 1.37 + 91.7 + t * 7.31 );
	float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
	// film grain: strongest in the mid-tones, triangular distribution
	c += ( g1 + g2 - 1.0 ) * uGrain * ( 0.35 + 0.65 * ( 1.0 - abs( l * 2.0 - 1.0 ) ) );
	// dither to kill banding in sky gradients
	c += ( h12( px + 0.5 + t ) - 0.5 ) / 255.0;
	outColor = vec4( c, 1.0 );
}
`;
