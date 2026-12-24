/**
 * Engine-wide shader globals + three.js ShaderChunk patches.
 *
 * Every built-in three material (and any ShaderMaterial that merges `UniformsLib.fog` /
 * `UniformsLib.lights`, or spreads `ENGINE_UNIFORMS`) receives one shared `uniform vec4 evG[N]`
 * array. Because the uniform value is a single Float32Array that three passes by reference when it
 * clones ShaderLib uniforms, the engine updates it once per frame and all materials see it — no
 * per-material setup, so other modules' `onBeforeCompile` materials and InstancedMesh work as-is.
 *
 * Patched chunks:
 *  - fog_pars_fragment / fog_fragment : exp2 distance fog × analytic height falloff, coloured by
 *    view direction (horizon / zenith / sun in-scatter) so far geometry melts into the sky dome.
 *  - lights_pars_begin / lights_fragment_begin : cascaded shadow maps. The first `evG[7].x`
 *    directional lights are the cascades of ONE sun; lighting is evaluated once with the blended
 *    cascade shadow and a procedural drifting cloud-shadow gobo.
 *  - shadowmap_pars_fragment : BasicShadowMap `getShadow` → rotated Vogel-disc soft PCF (spot lights).
 *
 * If `evG` is not supplied (a foreign ShaderMaterial without the uniform) everything falls back to
 * stock three behaviour (all zeros → flags off).
 */
import * as THREE from 'three';

/** Number of vec4 slots in `evG`. */
export const EV_G_SIZE = 20;

/** vec4 slot indices into `evG`. */
export const G = {
  /** rgb fog colour at the horizon, a = exp2 density at the fog base height. */
  FOG_COLOR: 0,
  /** rgb sun in-scatter tint, a = height falloff (1/m). */
  FOG_SUN: 1,
  /** xyz direction TO the key light (world), a = fog base height (m). */
  SUN_DIR: 2,
  /** xyz camera world position, a = 1 when the engine drives fog (0 → stock three fog). */
  CAM_POS: 3,
  /** xyz world-space ray delta per NDC x, a = 1 / target width. */
  RAY_X: 4,
  /** xyz world-space ray delta per NDC y, a = 1 / target height. */
  RAY_Y: 5,
  /** xyz world-space ray at NDC (0,0) with view depth 1, a = time (s). */
  RAY_Z: 6,
  /** x cascade count (0 = CSM off), y fade fraction, z light size (penumbra per metre), w max penumbra (m). */
  CSM: 7,
  /** 8..11 per cascade: x split near, y split far, z world size of one texel, w light-space depth range (m). */
  CASCADE0: 8,
  /** x blocker taps, y PCF taps, z min filter radius in texels, w shadow strength 0–1. */
  SHADOW_Q: 12,
  /** x noise scale (1/m), y coverage threshold, z softness, w strength 0–1. */
  CLOUD: 13,
  /** xy scroll offset, z virtual cloud plane height, w fog sun-glow exponent. */
  CLOUD2: 14,
  /** rgb fog colour looking up, a = max fog opacity. */
  FOG_ZENITH: 15,
  /** x lightning flash 0–1 (adds to key light), y clear radius of the distance fog around the lens (m), z spare, w number of lit point lights. */
  MISC: 16,
} as const;

/** The shared backing store of `uniform vec4 evG[EV_G_SIZE]`. */
export const evGlobals = new Float32Array(EV_G_SIZE * 4);

/** Spread into a ShaderMaterial's uniforms to receive the engine globals. */
export const ENGINE_UNIFORMS: { evG: { value: Float32Array } } = { evG: { value: evGlobals } };

export function setG(slot: number, x: number, y: number, z: number, w: number): void {
  const i = slot * 4;
  evGlobals[i] = x;
  evGlobals[i + 1] = y;
  evGlobals[i + 2] = z;
  evGlobals[i + 3] = w;
}
export function setGW(slot: number, w: number): void {
  evGlobals[slot * 4 + 3] = w;
}
export function setGXYZ(slot: number, x: number, y: number, z: number): void {
  const i = slot * 4;
  evGlobals[i] = x;
  evGlobals[i + 1] = y;
  evGlobals[i + 2] = z;
}

/**
 * All point lights that are on, eight numbers each: view-space position + range, colour × intensity + decay. The engine fills
 * them before each frame, for the frame's camera. They live in a uniform buffer (`PointLightBuffer`) that every program reads:
 * three would set four uniforms per light, and one uniform array of forty lights, on every material switch, which kept the
 * CPU busy. A texture works too and costs the GPU half a millisecond more at 4K.
 */
export const MAX_POINT_LIGHTS = 48;
export const pointLightData = new Float32Array(MAX_POINT_LIGHTS * 8);
const POINT_STRUCT_UNIFORM = 'uniform PointLight pointLights[ NUM_POINT_LIGHTS ];';
/**
 * Which lights can reach which part of the screen: a grid of tiles, three RGBA32UI texels each = 48 bytes, every byte the
 * number of a light + 1, zero ends the list. Written by `binPointLights` once a frame. One lamp covers a few tiles, so a
 * fragment looks at about five lights instead of forty; the light range is windowed to zero, so nothing is lost at the edges.
 */
export const LIGHT_TILES_X = 40;
export const LIGHT_TILES_Y = 22;
const TILE_TEXELS = MAX_POINT_LIGHTS / 16;
const tileData = new Uint32Array(LIGHT_TILES_X * LIGHT_TILES_Y * TILE_TEXELS * 4);
const tileBytes = new Uint8Array(tileData.buffer); // little endian, like every machine with WebGL2
const tileFill = new Uint8Array(LIGHT_TILES_X * LIGHT_TILES_Y);
export const pointLightTiles = new THREE.DataTexture(tileData, LIGHT_TILES_X * TILE_TEXELS, LIGHT_TILES_Y, THREE.RGBAIntegerFormat, THREE.UnsignedIntType);
pointLightTiles.name = 'ev.lightTiles';
pointLightTiles.internalFormat = 'RGBA32UI';
pointLightTiles.minFilter = pointLightTiles.magFilter = THREE.NearestFilter;
pointLightTiles.generateMipmaps = false;
pointLightTiles.needsUpdate = true;
// three clones the uniforms of its shaders per material; every one of them must keep this very texture
pointLightTiles.clone = () => pointLightTiles;

const _span: [number, number] = [0, 0];
/** Range of x/depth that a sphere covers, for its centre x at view depth d (d > r). */
function sphereSpan(x: number, d: number, r: number, out: [number, number]): void {
  const mid = Math.atan2(x, d), half = Math.asin(Math.min(1, r / Math.hypot(x, d)));
  out[0] = Math.tan(mid - half);
  out[1] = Math.tan(mid + half);
}

/** Sort the first `count` lights of `pointLightData` into the tiles. `p00`, `p11`: scale terms of the camera's projection. */
export function binPointLights(count: number, p00: number, p11: number, near: number): void {
  tileData.fill(0);
  tileFill.fill(0);
  const stride = TILE_TEXELS * 16;
  for (let i = 0; i < count; i++) {
    const o = i * 8, x = pointLightData[o], y = pointLightData[o + 1], d = -pointLightData[o + 2], r = pointLightData[o + 3];
    let x0 = 0, x1 = LIGHT_TILES_X - 1, y0 = 0, y1 = LIGHT_TILES_Y - 1;
    if (r > 0) {
      if (d + r < near) continue;
      if (d - r > near) {
        sphereSpan(x, d, r, _span);
        x0 = Math.max(0, Math.floor((_span[0] * p00 * 0.5 + 0.5) * LIGHT_TILES_X));
        x1 = Math.min(LIGHT_TILES_X - 1, Math.floor((_span[1] * p00 * 0.5 + 0.5) * LIGHT_TILES_X));
        sphereSpan(y, d, r, _span);
        y0 = Math.max(0, Math.floor((_span[0] * p11 * 0.5 + 0.5) * LIGHT_TILES_Y));
        y1 = Math.min(LIGHT_TILES_Y - 1, Math.floor((_span[1] * p11 * 0.5 + 0.5) * LIGHT_TILES_Y));
      }
    }
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const t = ty * LIGHT_TILES_X + tx;
      tileBytes[t * stride + tileFill[t]++] = i + 1;
    }
  }
  pointLightTiles.needsUpdate = true;
}
/**
 * The uniform buffer behind `evPoint`. A block that nobody assigns reads binding point 0, and three claims binding points only for
 * `uniformsGroups`, which this project does not use: binding the buffer there once a frame reaches every program.
 */
export class PointLightBuffer {
  private readonly buffer: WebGLBuffer | null;
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.buffer);
    gl.bufferData(gl.UNIFORM_BUFFER, pointLightData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.buffer);
  }
  upload(count: number): void {
    const { gl } = this;
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.buffer);
    if (count > 0) gl.bufferSubData(gl.UNIFORM_BUFFER, 0, pointLightData, 0, count * 8);
  }
  dispose(): void { this.gl.deleteBuffer(this.buffer); }
}
/** Light numbers of one tile (tests, debugging). */
export function lightsOfTile(tx: number, ty: number): number[] {
  const at = (ty * LIGHT_TILES_X + tx) * TILE_TEXELS * 16;
  return [...tileBytes.subarray(at, at + tileFill[ty * LIGHT_TILES_X + tx])].map((v) => v - 1);
}

/**
 * A real loop instead of three's unrolled copies: with 40 lights the unrolled BRDF made every lit shader so long that
 * linking them took most of the loading time. Runs over the lights of the fragment's screen tile and skips those out of
 * range or behind the surface before any shading. Point lights with shadow maps are not supported.
 */
const POINT_LIGHT_LOOP = /* glsl */ `
	if ( evG[ 16 ].w > 0.5 ) {

		ivec2 evTile = clamp( ivec2( gl_FragCoord.xy * vec2( evG[ 4 ].w, evG[ 5 ].w ) * vec2( ${LIGHT_TILES_X}.0, ${LIGHT_TILES_Y}.0 ) ), ivec2( 0 ), ivec2( ${LIGHT_TILES_X - 1}, ${LIGHT_TILES_Y - 1} ) );
		uvec4 evIds = uvec4( 0u );
		for ( int evK = 0; evK < ${MAX_POINT_LIGHTS}; evK ++ ) {

			if ( ( evK & 15 ) == 0 ) evIds = texelFetch( evTiles, ivec2( evTile.x * ${TILE_TEXELS} + ( evK >> 4 ), evTile.y ), 0 );
			int evI = int( evIds.x & 255u ) - 1;
			evIds.x >>= 8;
			if ( ( evK & 3 ) == 3 ) evIds.xyz = evIds.yzw; // shifting: picking a component by number is slow on some drivers
			if ( evI < 0 || evI >= NUM_POINT_LIGHTS ) break;
			vec4 evPl = evPoint[ 2 * evI ];
			vec3 evTo = evPl.xyz - geometryPosition;
			if ( evPl.w > 0.0 && dot( evTo, evTo ) >= evPl.w * evPl.w ) continue;
			if ( dot( evTo, geometryNormal ) <= 0.0 && dot( evTo, geometryClearcoatNormal ) <= 0.0 ) continue;
			vec4 evPc = evPoint[ 2 * evI + 1 ];
			pointLight.position = evPl.xyz;
			pointLight.distance = evPl.w;
			pointLight.color = evPc.rgb;
			pointLight.decay = evPc.w;

			getPointLightInfo( pointLight, geometryPosition, directLight );
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

		}

	}
`;

// ───────────────────────────────────────────────────────────── GLSL

/** Guarded declaration — safe to include from several chunks of the same shader. */
export const GLSL_EVG_DECL = /* glsl */ `
#ifndef EV_GLOBALS
#define EV_GLOBALS
uniform vec4 evG[ ${EV_G_SIZE} ];
#endif
`;

/** Shared noise + cloud-shadow + fog maths (also used by the engine's own post shaders). */
export const GLSL_EV_COMMON = /* glsl */ `
#ifndef EV_COMMON
#define EV_COMMON
float evHash12( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}
float evNoise2( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	vec2 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
	float a = evHash12( i );
	float b = evHash12( i + vec2( 1.0, 0.0 ) );
	float c = evHash12( i + vec2( 0.0, 1.0 ) );
	float d = evHash12( i + vec2( 1.0, 1.0 ) );
	return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}
float evIGN( vec2 p ) {
	return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
}
vec2 evVogel( int i, int n, float phi ) {
	float r = sqrt( ( float( i ) + 0.5 ) / float( n ) );
	float th = float( i ) * 2.399963229728653 + phi;
	return vec2( cos( th ), sin( th ) ) * r;
}
/** 1 = sunlit, lower under a drifting cloud. wp = world position. */
float evCloudShadow( vec3 wp ) {
	vec4 cp = evG[ 13 ];
	if ( cp.w <= 0.001 ) return 1.0;
	vec3 sd = evG[ 2 ].xyz;
	vec2 q = ( wp.xz + sd.xz / max( sd.y, 0.2 ) * ( evG[ 14 ].z - wp.y ) ) * cp.x + evG[ 14 ].xy;
	float n = evNoise2( q ) * 0.6 + evNoise2( q * 2.17 + 7.3 ) * 0.28 + evNoise2( q * 4.6 + 2.1 ) * 0.12;
	return 1.0 - smoothstep( cp.y - cp.z, cp.y + cp.z, n ) * cp.w;
}
/** Effective optical distance through exponential height fog along a ray (camera → point). */
float evFogDistance( float dist, float rayDy ) {
	float k = evG[ 1 ].w;
	float camH = evG[ 3 ].y - evG[ 2 ].w;
	float t = clamp( k * rayDy, -30.0, 30.0 );
	float integ = abs( t ) > 1e-3 ? ( 1.0 - exp( - t ) ) / t : 1.0 - 0.5 * t;
	return dist * exp( clamp( - k * camH, -30.0, 4.0 ) ) * integ;
}
vec3 evFogColor( vec3 dir ) {
	vec3 sd = evG[ 2 ].xyz;
	vec3 c = mix( evG[ 0 ].rgb, evG[ 15 ].rgb, smoothstep( 0.0, 0.55, dir.y ) );
	float mu = max( dot( dir, sd ), 0.0 );
	return c + evG[ 1 ].rgb * ( pow( mu, evG[ 14 ].w ) + 0.18 * mu * mu );
}
/** rgb = fog colour, a = fog amount, for a fragment at view depth viewZ (uses gl_FragCoord). */
vec4 evFog( float viewZ ) {
	vec2 ndc = gl_FragCoord.xy * vec2( evG[ 4 ].w, evG[ 5 ].w ) * 2.0 - 1.0;
	vec3 ray = evG[ 6 ].xyz + ndc.x * evG[ 4 ].xyz + ndc.y * evG[ 5 ].xyz;
	float len = length( ray );
	float dist = len * viewZ;
	// the playfield in focus stays clear of haze at any zoom; the fog gathers behind it
	float beyond = max( dist - evG[ 16 ].y, 0.0 ) / max( dist, 1.0 );
	float d = evG[ 0 ].a * evFogDistance( dist, ray.y * viewZ ) * beyond;
	float f = ( 1.0 - exp( - d * d ) ) * evG[ 15 ].a;
	return vec4( evFogColor( ray / len ), f );
}
#endif
`;

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG

	uniform vec3 fogColor;
	varying float vFogDepth;

	#ifdef FOG_EXP2

		uniform float fogDensity;
		${GLSL_EVG_DECL}
		${GLSL_EV_COMMON}

	#else

		uniform float fogNear;
		uniform float fogFar;

	#endif

#endif
`;

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG

	#ifdef FOG_EXP2

		if ( evG[ 3 ].w > 0.5 ) {

			vec4 evF = evFog( vFogDepth );
			gl_FragColor.rgb = mix( gl_FragColor.rgb, evF.rgb, evF.a );

		} else {

			float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
			gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );

		}

	#else

		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );

	#endif

#endif
`;

/** Appended to lights_pars_begin (fragment only). */
const LIGHTS_PARS_EXTRA = /* glsl */ `
${GLSL_EVG_DECL}
${GLSL_EV_COMMON}
#ifndef EV_CSM
#define EV_CSM
float evCascadeWeight( int i, float z ) {
	vec4 c = evG[ 8 + i ];
	float f = evG[ 7 ].y;
	float w = 1.0 - smoothstep( c.y * ( 1.0 - f ), c.y, z );
	if ( i > 0 ) w *= smoothstep( c.x * ( 1.0 - f ), c.x, z );
	return w;
}
/**
 * PCSS-style soft shadow from a raw-depth orthographic cascade. Returns 1 = lit. dx, dy: screen derivatives of sc.
 * None of the search taps blocked = lit, without filtering. All of them blocked is not the same as dark: a gap narrower than
 * the search disc hides between the taps, and calling it dark peppers the light in it with black dots.
 */
float evCascadeShadow( sampler2D shadowMap, vec2 mapSize, float bias, vec3 c, vec3 dx, vec3 dy, vec4 casc ) {
	if ( c.x <= 0.001 || c.x >= 0.999 || c.y <= 0.001 || c.y >= 0.999 || c.z >= 1.0 ) return 1.0;
	float texelWorld = casc.z;
	float depthRange = casc.w;
	float uvPerWorld = 1.0 / ( texelWorld * mapSize.x );
	// receiver-plane depth gradient (keeps wide kernels acne-free on slopes)
	float det = dx.x * dy.y - dx.y * dy.x;
	vec2 grad = abs( det ) > 1e-12 ? vec2( dx.z * dy.y - dx.y * dy.z, dx.x * dy.z - dx.z * dy.x ) / det : vec2( 0.0 );
	float gMax = 3.0 * texelWorld * mapSize.x / depthRange;
	grad = clamp( grad, vec2( - gMax ), vec2( gMax ) );
	float zr = c.z + bias;
	float phi = evIGN( gl_FragCoord.xy ) * 6.2831853;
	const mat2 golden = mat2( -0.7373688780783197, 0.6754902942615238, -0.6754902942615238, -0.7373688780783197 );
	float lightSize = evG[ 7 ].z;
	float maxPen = evG[ 7 ].w;
	int nb = int( evG[ 12 ].x );
	int np = int( evG[ 12 ].y );
	float minR = texelWorld * evG[ 12 ].z;
	float rWorld = minR;
	if ( nb > 0 ) {
		float searchUv = max( maxPen * 0.5, texelWorld * 2.0 ) * uvPerWorld;
		float blockers = 0.0;
		float zsum = 0.0;
		vec2 dir = vec2( cos( phi ), sin( phi ) ) * searchUv;
		float rn = 1.0 / float( nb );
		for ( int k = 0; k < nb; k ++ ) {
			vec2 o = dir * sqrt( ( float( k ) + 0.5 ) * rn );
			dir = golden * dir;
			float d = textureLod( shadowMap, c.xy + o, 0.0 ).r;
			if ( d < zr + dot( grad, o ) ) { blockers += 1.0; zsum += d; }
		}
		if ( blockers < 0.5 ) return 1.0;
		if ( blockers > float( nb ) - 0.5 ) np = max( np / 2, 8 ); // nearly always solid shadow: half the taps will do
		float pen = min( ( zr - zsum / blockers ) * depthRange * lightSize, maxPen );
		rWorld = max( pen * 0.5, minR );
	}
	float rUv = rWorld * uvPerWorld;
	float lit = 0.0;
	vec2 dir = vec2( cos( phi + 1.9 ), sin( phi + 1.9 ) ) * rUv;
	float rn = 1.0 / float( np );
	for ( int k = 0; k < np; k ++ ) {
		vec2 o = dir * sqrt( ( float( k ) + 0.5 ) * rn );
		dir = golden * dir;
		lit += step( zr + dot( grad, o ), textureLod( shadowMap, c.xy + o, 0.0 ).r );
	}
	return lit * rn;
}
#endif
`;

const DIR_LIGHT_LOOP_STOCK_HEAD = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
const DIR_LIGHT_LOOP_STOCK_TAIL = '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )';

const DIR_LIGHT_LOOP = /* glsl */ `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )

	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif

	float evCsmCount = evG[ 7 ].x;
	float evSunOcc = 0.0;
	// a surface turned away from the sun gets none of it, shadow or not (three: every term is scaled by N.L)
	bool evSunlit = evCsmCount > 0.5 && ( dot( geometryNormal, directionalLights[ 0 ].direction ) > 0.0 || dot( geometryClearcoatNormal, directionalLights[ 0 ].direction ) > 0.0 );

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {

		if ( float( UNROLLED_LOOP_INDEX ) < evCsmCount ) {

			#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_BASIC ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && ( UNROLLED_LOOP_INDEX < 4 )
			if ( receiveShadow && evG[ 8 + UNROLLED_LOOP_INDEX ].x < 1e8 ) {
				// derivatives belong outside the per-fragment branches
				vec3 evC = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w;
				vec3 evCx = dFdx( evC ), evCy = dFdy( evC );
				float evW = evCascadeWeight( UNROLLED_LOOP_INDEX, vViewPosition.z );
				if ( evSunlit && evW > 0.0 ) {
					directionalLightShadow = directionalLightShadows[ i ];
					evSunOcc += evW * ( 1.0 - evCascadeShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, evC, evCx, evCy, evG[ 8 + UNROLLED_LOOP_INDEX ] ) );
				}
			}
			#endif

		} else {

			directionalLight = directionalLights[ i ];

			getDirectionalLightInfo( directionalLight, directLight );

			#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
			directionalLightShadow = directionalLightShadows[ i ];
			directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
			#endif

			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

		}

	}
	#pragma unroll_loop_end

	if ( evSunlit ) {

		directionalLight = directionalLights[ 0 ];
		getDirectionalLightInfo( directionalLight, directLight );
		vec3 evWorldPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		directLight.color *= ( 1.0 - evSunOcc * evG[ 12 ].w ) * evCloudShadow( evWorldPos );
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

	}

#endif

`;

/** Soft replacement for the stock single-tap BasicShadowMap lookup (spot lights, foreign directional lights). */
const BASIC_TAP_STOCK = /float depth = textureLod\( shadowMap, shadowCoord\.xy, 0\.0 \)\.r;\s*#ifdef USE_REVERSED_DEPTH_BUFFER\s*shadow = step\( depth, shadowCoord\.z \);\s*#else\s*shadow = step\( shadowCoord\.z, depth \);\s*#endif/;
const BASIC_TAP_SOFT = /* glsl */ `
				vec2 evRad = max( shadowRadius, 1.0 ) * 1.5 / shadowMapSize;
				float evPhi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
				shadow = 0.0;
				for ( int evK = 0; evK < 9; evK ++ ) {
					float evR = sqrt( ( float( evK ) + 0.5 ) / 9.0 );
					float evTh = float( evK ) * 2.399963229728653 + evPhi;
					float depth = textureLod( shadowMap, shadowCoord.xy + vec2( cos( evTh ), sin( evTh ) ) * evR * evRad, 0.0 ).r;
					#ifdef USE_REVERSED_DEPTH_BUFFER
						shadow += step( depth, shadowCoord.z );
					#else
						shadow += step( shadowCoord.z, depth );
					#endif
				}
				shadow /= 9.0;
`;

let patched = false;
const stock: Record<string, string> = {};

/**
 * Install the chunk patches and the shared uniform. Idempotent; must run before the first
 * material program is compiled (createEngine calls it; importing src/render also does).
 */
export function installShaderGlobals(): void {
  if (patched) return;
  patched = true;
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  const warn = (what: string): void => console.warn(`[render] could not patch three.js chunk "${what}" — falling back to stock behaviour`);

  // fog
  stock.fog_pars_fragment = chunks.fog_pars_fragment;
  stock.fog_fragment = chunks.fog_fragment;
  chunks.fog_pars_fragment = FOG_PARS_FRAGMENT;
  chunks.fog_fragment = FOG_FRAGMENT;

  // lights
  stock.lights_pars_begin = chunks.lights_pars_begin;
  stock.lights_fragment_begin = chunks.lights_fragment_begin;
  const lf = chunks.lights_fragment_begin;
  const a = lf.indexOf(DIR_LIGHT_LOOP_STOCK_HEAD);
  const b = lf.indexOf(DIR_LIGHT_LOOP_STOCK_TAIL);
  if (a >= 0 && b > a) {
    chunks.lights_pars_begin = chunks.lights_pars_begin + LIGHTS_PARS_EXTRA;
    chunks.lights_fragment_begin = lf.slice(0, a) + DIR_LIGHT_LOOP + lf.slice(b);
    const pf = chunks.lights_fragment_begin;
    const from = pf.indexOf('#pragma unroll_loop_start\n\tfor ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {');
    const to = pf.indexOf('#pragma unroll_loop_end', from);
    if (from >= 0 && to > from && chunks.lights_pars_begin.includes(POINT_STRUCT_UNIFORM)) {
      chunks.lights_pars_begin = chunks.lights_pars_begin.replace(POINT_STRUCT_UNIFORM, `layout( std140 ) uniform EvPointLights { highp vec4 evPoint[ ${2 * MAX_POINT_LIGHTS} ]; };\n\tuniform highp usampler2D evTiles;`);
      chunks.lights_fragment_begin = pf.slice(0, from) + POINT_LIGHT_LOOP + pf.slice(to + '#pragma unroll_loop_end'.length);
    } else warn('point light loop');
  } else warn('lights_fragment_begin');

  // the table-driven materials have a clear coat on some parts only: no second highlight and reflection where there is none
  const lp = chunks.lights_physical_pars_fragment, lm = chunks.lights_fragment_maps;
  const guard = (src: string, line: string): string => src.replace(line, `if ( material.clearcoat > 0.0 ) ${line}`);
  chunks.lights_physical_pars_fragment = guard(guard(lp, 'clearcoatSpecularDirect += ccIrradiance'), 'clearcoatSpecularIndirect += clearcoatRadiance');
  chunks.lights_fragment_maps = guard(lm, 'clearcoatRadiance += getIBLRadiance');
  if (chunks.lights_physical_pars_fragment === lp || chunks.lights_fragment_maps === lm) warn('clear coat');

  // soft basic shadows
  stock.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment;
  const sp = chunks.shadowmap_pars_fragment;
  if (BASIC_TAP_STOCK.test(sp)) chunks.shadowmap_pars_fragment = sp.replace(BASIC_TAP_STOCK, BASIC_TAP_SOFT);
  else warn('shadowmap_pars_fragment');

  // shared uniform on every built-in shader + the uniform libs people merge from
  const lib = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, { value: unknown }> }>;
  for (const key of Object.keys(lib)) {
    const u = lib[key]?.uniforms;
    if (u) { u.evG = { value: evGlobals }; u.evTiles = { value: pointLightTiles }; }
  }
  const ulib = THREE.UniformsLib as unknown as Record<string, Record<string, { value: unknown }>>;
  ulib.fog.evG = { value: evGlobals };
  ulib.lights.evG = { value: evGlobals };
  ulib.lights.evTiles = { value: pointLightTiles };
}

installShaderGlobals();
