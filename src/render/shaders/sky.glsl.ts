/** Procedural sky dome: atmosphere gradient, sun/moon, clouds, stars, aurora, ash murk, nebula and planet. */
import { GLSL_EVG_DECL, GLSL_EV_COMMON } from '../globals';

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
	vDir = position;
	vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
	gl_Position = p.xyww;
}
`;

export const SKY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
${GLSL_EVG_DECL}
${GLSL_EV_COMMON}

uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uKeyDir;
uniform vec3 uSunColor;
uniform vec3 uGlowColor;
uniform vec3 uZenith;
uniform vec3 uGround;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uPlanetDir;
uniform float uPlanetAng;
uniform float uSunDisc;
uniform float uMoonDisc;
uniform float uStars;
uniform float uMilky;
uniform float uAurora;
uniform float uNebula;
uniform float uPlanet;
uniform float uAsh;
uniform float uSpace;
uniform float uHaze;
uniform float uLightning;
uniform vec2 uLightningPos;
uniform float uTime;
uniform float uForEnv;
uniform vec4 uCloud;     // cover, density, scale, softness
uniform vec4 uCloud2;    // offset.xy, cirrus, twinkle
uniform int uOctaves;
uniform int uAuroraSteps;

const mat2 ROT2 = mat2( 0.8, 0.6, -0.6, 0.8 );

float fbm2( vec2 p, int oct ) {
	float a = 0.5;
	float s = 0.0;
	float n = 0.0;
	for ( int i = 0; i < 8; i ++ ) {
		if ( i >= oct ) break;
		s += a * evNoise2( p );
		n += a;
		p = ROT2 * p * 2.03 + 17.3;
		a *= 0.5;
	}
	return s / n;
}
float hash13( vec3 p3 ) {
	p3 = fract( p3 * 0.1031 );
	p3 += dot( p3, p3.zyx + 31.32 );
	return fract( ( p3.x + p3.y ) * p3.z );
}
vec3 hash33( vec3 p3 ) {
	p3 = fract( p3 * vec3( 0.1031, 0.1030, 0.0973 ) );
	p3 += dot( p3, p3.yxz + 33.33 );
	return fract( ( p3.xxy + p3.yxx ) * p3.zyx );
}
float noise3( vec3 p ) {
	vec3 i = floor( p );
	vec3 f = fract( p );
	vec3 u = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( mix( hash13( i ), hash13( i + vec3( 1, 0, 0 ) ), u.x ), mix( hash13( i + vec3( 0, 1, 0 ) ), hash13( i + vec3( 1, 1, 0 ) ), u.x ), u.y ),
		mix( mix( hash13( i + vec3( 0, 0, 1 ) ), hash13( i + vec3( 1, 0, 1 ) ), u.x ), mix( hash13( i + vec3( 0, 1, 1 ) ), hash13( i + vec3( 1, 1, 1 ) ), u.x ), u.y ),
		u.z );
}
float fbm3( vec3 p, int oct ) {
	float a = 0.5;
	float s = 0.0;
	float n = 0.0;
	for ( int i = 0; i < 8; i ++ ) {
		if ( i >= oct ) break;
		s += a * noise3( p );
		n += a;
		p = p.yzx * 2.02 + vec3( 11.7, 5.3, 8.1 );
		a *= 0.5;
	}
	return s / n;
}

// ── stars ───────────────────────────────────────────────────────────────
vec3 starLayer( vec3 d, float dirPx, float sc, float seed, float gain, float twinkle ) {
	vec3 p = d * sc;
	vec3 ip = floor( p );
	vec3 fp = p - ip - 0.5;
	vec3 h = hash33( ip + seed );
	float dd = length( fp - ( h - 0.5 ) * 0.62 );
	float px = dirPx * sc * 0.6;
	float r0 = 0.02 + 0.045 * h.z * h.z;
	float r = max( r0, px );
	float mag = pow( hash13( ip + seed + 3.7 ), 14.0 ) + 0.008;
	float core = smoothstep( r, r * 0.2, dd ) * min( 1.0, ( r0 * r0 ) / ( r * r ) * 3.0 );
	vec3 tint = mix( vec3( 1.0, 0.72, 0.5 ), vec3( 0.62, 0.78, 1.0 ), h.y );
	tint = mix( tint, vec3( 1.0 ), 0.45 );
	float tw = 1.0 - twinkle * 0.55 * ( 0.5 + 0.5 * sin( uTime * ( 2.0 + h.z * 6.0 ) + h.x * 60.0 ) );
	return tint * ( core * mag * gain * tw );
}
vec3 stars( vec3 d, float dirPx, float band ) {
	float tw = uCloud2.w;
	vec3 c = starLayer( d, dirPx, 46.0, 1.0, 26.0, tw );
	c += starLayer( d, dirPx, 97.0, 7.0, 13.0, tw );
	c += starLayer( d, dirPx, 190.0, 13.0, 7.0 * ( 1.0 + band * 2.5 ), tw * 0.5 );
	return c;
}
vec3 milkyWay( vec3 d, out float band ) {
	const vec3 mwN = vec3( 0.3665, 0.5236, -0.7691 );
	float b = dot( d, mwN );
	band = exp( - b * b * 13.0 );
	if ( band < 0.01 ) return vec3( 0.0 );
	float n = fbm3( d * 4.2 + 3.0, 5 );
	float dust = fbm3( d * 8.5 - 2.0, 4 );
	float lanes = 1.0 - 0.85 * smoothstep( 0.46, 0.66, dust ) * smoothstep( 0.2, 0.9, band );
	vec3 c = vec3( 0.5, 0.58, 0.9 ) * n * n * 1.7 + vec3( 1.0, 0.68, 0.48 ) * pow( n, 4.0 ) * 1.4;
	return c * band * lanes * 0.05;
}

// ── nebula (orbit) ──────────────────────────────────────────────────────
vec3 nebula( vec3 d ) {
	vec3 q = d * 1.6 + vec3( 3.1, -1.7, 0.6 );
	float mask = smoothstep( 0.4, 0.72, fbm3( d * 0.85 + 11.0, 3 ) );
	if ( mask <= 0.0 ) return vec3( 0.0 );
	float w1 = fbm3( q * 1.3, 5 );
	vec3 q2 = q + 1.7 * vec3( w1, fbm3( q * 1.3 + 5.2, 4 ), fbm3( q * 1.3 - 3.7, 4 ) );
	float n = fbm3( q2 * 1.35, 6 );
	float dens = smoothstep( 0.36, 0.8, n ) * mask;
	if ( dens <= 0.0 ) return vec3( 0.0 );
	float fil = pow( 1.0 - abs( 2.0 * fbm3( q2 * 2.9 + 1.3, 5 ) - 1.0 ), 5.0 );
	vec3 cA = vec3( 0.2, 0.09, 0.42 );
	vec3 cB = vec3( 0.03, 0.2, 0.42 );
	vec3 cC = vec3( 0.75, 0.3, 0.34 );
	vec3 c = mix( cA, cB, smoothstep( 0.32, 0.68, w1 ) );
	c = mix( c, cC, pow( dens, 3.0 ) * 0.75 );
	float dark = 1.0 - 0.7 * smoothstep( 0.5, 0.75, fbm3( q2 * 2.1 - 7.0, 4 ) );
	return c * ( dens * 0.3 + fil * dens * 0.32 ) * dark;
}

// ── planet (orbit) ──────────────────────────────────────────────────────
vec4 planet( vec3 d ) {
	float D = 1.0 / sin( uPlanetAng );
	vec3 C = uPlanetDir * D;
	float b = dot( d, C );
	float c = D * D - 1.0;
	float disc = b * b - c;
	float closest = sqrt( max( D * D - b * b, 0.0 ) );
	vec3 atmo = vec3( 0.22, 0.5, 1.0 );
	vec3 sun = uSunDir;
	float aa = fwidth( closest ) * 1.5 + 1e-4;
	float cover = b > 0.0 ? 1.0 - smoothstep( 1.0 - aa, 1.0 + aa, closest ) : 0.0;
	vec3 col = vec3( 0.0 );
	if ( disc > 0.0 && b > 0.0 ) {
		// shade it as a distant globe stretched over the disc: from true low orbit it would be all grazing haze
		float rr = clamp( acos( clamp( dot( d, uPlanetDir ), -1.0, 1.0 ) ) / uPlanetAng, 0.0, 1.0 );
		vec3 radial = normalize( d - uPlanetDir * dot( d, uPlanetDir ) + 1e-5 );
		float nz = sqrt( max( 1.0 - rr * rr, 0.0 ) );
		vec3 N = normalize( radial * rr - uPlanetDir * nz );
		float spin = uTime * 0.0035;
		vec3 sp = vec3( N.x * cos( spin ) - N.z * sin( spin ), N.y, N.x * sin( spin ) + N.z * cos( spin ) );
		float ndl = dot( N, sun );
		float day = smoothstep( -0.1, 0.22, ndl );
		float h = fbm3( sp * 2.4 + 4.0, 7 );
		h += ( fbm3( sp * 9.0 + 1.0, 6 ) - 0.5 ) * 0.2;
		float land = smoothstep( 0.515, 0.55, h );
		float lat = abs( dot( sp, vec3( 0.9, -0.43, 0.05 ) ) ); // axis roughly across the line of sight: poles sit near the limb
		vec3 ocean = mix( vec3( 0.006, 0.024, 0.075 ), vec3( 0.014, 0.085, 0.15 ), smoothstep( 0.36, 0.52, h ) );
		vec3 landC = mix( vec3( 0.045, 0.06, 0.035 ), vec3( 0.17, 0.125, 0.08 ), smoothstep( 0.55, 0.7, h ) );
		if ( land > 0.0 ) landC = mix( landC, vec3( 0.21, 0.175, 0.13 ), fbm3( sp * 14.0, 3 ) * 0.55 );
		vec3 surf = mix( ocean, landC, land );
		float ice = smoothstep( 0.74, 0.86, lat + ( h - 0.5 ) * 0.5 );
		surf = mix( surf, vec3( 0.82, 0.88, 0.94 ), ice );
		// cloud deck: warped fbm, drifting faster than the surface
		vec3 cq = sp * 3.4 + vec3( uTime * 0.004, 0.0, uTime * 0.002 );
		float cwA = fbm3( cq * 1.6 + 2.0, 3 ), cwB = fbm3( cq * 1.6 - 5.0, 3 );
		float cw = fbm3( cq + 1.6 * vec3( cwA, cwB, 0.0 ), 7 );
		cw += ( fbm3( sp * 17.0 + cw * 5.0, 5 ) - 0.5 ) * 0.34;
		float cl = smoothstep( 0.55, 0.86, cw );
		vec3 cWarp = 1.6 * vec3( cwA, cwB, 0.0 );
		// the shadow of the clouds only shows where the sun shines
		float clShadow = ndl > 0.0 ? smoothstep( 0.55, 0.8, fbm3( cq + sun * 0.035 + cWarp, 5 ) ) : 0.0;
		vec3 V = - uPlanetDir;
		vec3 H = normalize( sun + V );
		float diff = max( ndl, 0.0 );
		float spec = pow( max( dot( N, H ), 0.0 ), 120.0 ) * ( 1.0 - land ) * ( 1.0 - cl ) * 0.5;
		vec3 sunC = uSunColor * 0.42;
		col = surf * sunC * diff * day * ( 1.0 - clShadow * 0.45 * ( 1.0 - cl ) ) + sunC * spec * day;
		col = mix( col, sunC * ( 0.12 + 0.88 * diff ) * day * vec3( 0.72, 0.76, 0.84 ) * ( 0.1 + 0.34 * cw ), cl * 0.85 );
		// terminator: warm scattering band
		col += vec3( 1.0, 0.32, 0.08 ) * smoothstep( 0.2, 0.0, abs( ndl - 0.02 ) ) * 0.05 * ( 0.4 + cl );
		// night side: the Chorus spreading across the continents
		float nightSide = 1.0 - smoothstep( -0.22, 0.04, ndl );
		if ( nightSide * land > 0.0 ) {
			float veins = pow( 1.0 - abs( 2.0 * fbm3( sp * 8.0 + 9.0, 5 ) - 1.0 ), 9.0 );
			float nodes = smoothstep( 0.72, 0.9, fbm3( sp * 22.0, 3 ) );
			col += vec3( 1.0, 0.1, 0.8 ) * ( veins * 0.5 + nodes * 0.35 ) * land * nightSide * ( 1.0 - cl * 0.8 ) * 0.9;
		}
		// atmosphere over the disc
		float fres = pow( 1.0 - nz, 2.6 );
		float lit = smoothstep( -0.3, 0.25, ndl );
		col += atmo * fres * ( 0.02 + 0.6 * lit );
		col = mix( col, col + vec3( 0.2, 0.35, 0.6 ) * 0.06 * lit, 1.0 - fres );
	}
	// halo beyond the limb
	vec3 limbN = normalize( d * b - C );
	float sunF = smoothstep( -0.4, 0.3, dot( limbN, sun ) );
	float hgt = max( acos( clamp( dot( d, uPlanetDir ), -1.0, 1.0 ) ) - uPlanetAng, 0.0 );
	vec3 halo = atmo * ( exp( - hgt / 0.014 ) * 1.1 + exp( - hgt / 0.055 ) * 0.16 ) * ( 0.02 + sunF ) * ( 1.0 - cover );
	return vec4( col * cover + halo, max( cover, clamp( dot( halo, vec3( 1.2 ) ), 0.0, 1.0 ) ) );
}

// ── aurora ──────────────────────────────────────────────────────────────
vec3 aurora( vec3 d ) {
	if ( d.y < 0.04 ) return vec3( 0.0 );
	const float h0 = 1.0;
	const float h1 = 2.5;
	float t0 = h0 / d.y;
	float t1 = h1 / d.y;
	int N = uAuroraSteps;
	float dt = ( t1 - t0 ) / float( N );
	float jit = evIGN( gl_FragCoord.xy );
	vec3 acc = vec3( 0.0 );
	float tm = uTime;
	for ( int i = 0; i < 64; i ++ ) {
		if ( i >= N ) break;
		float t = t0 + ( float( i ) + jit ) * dt;
		vec3 P = d * t;
		float hh = ( P.y - h0 ) / ( h1 - h0 );
		vec2 q = P.xz * 0.36;
		vec2 w = q + 1.7 * vec2( evNoise2( q * 0.6 + vec2( tm * 0.021, 0.0 ) ), evNoise2( q * 0.6 + vec2( 4.0, - tm * 0.017 ) ) );
		float f = evNoise2( w * 0.5 + vec2( 0.0, tm * 0.01 ) );
		// curtains live on the iso-lines of a slowly warping field
		float cdist = abs( fract( f * 3.2 + 0.5 ) - 0.5 ) * 2.0;
		float ribbon = exp( - cdist * cdist * 85.0 );
		float rays = 0.3 + 0.7 * evNoise2( vec2( w.x * 15.0 + w.y * 11.0, w.y * 13.0 - w.x * 9.0 ) + tm * 0.12 );
		float patches = smoothstep( 0.3, 0.62, evNoise2( q * 0.22 + vec2( tm * 0.006, 3.0 ) ) );
		float dens = ribbon * rays * patches;
		float V = smoothstep( 0.0, 0.05, hh ) * exp( - hh * 3.4 );
		vec3 c = mix( vec3( 0.08, 1.0, 0.36 ), vec3( 0.06, 0.75, 0.8 ), smoothstep( 0.02, 0.3, hh ) );
		c = mix( c, vec3( 0.62, 0.16, 0.95 ), smoothstep( 0.22, 0.85, hh ) );
		acc += c * ( dens * V * dt * exp( - t * 0.045 ) );
	}
	return acc * 3.4 * smoothstep( 0.04, 0.16, d.y );
}

// ── clouds ──────────────────────────────────────────────────────────────
vec4 clouds( vec3 d, vec3 skyCol ) {
	float up = d.y;
	float cover = uCloud.x;
	float cirrus = uCloud2.z;
	if ( up < 0.012 || ( cover * uCloud.y < 0.004 && cirrus < 0.004 ) ) return vec4( 0.0 );
	vec2 pl = d.xz / ( up + 0.16 );
	float mu = max( dot( d, uKeyDir ), 0.0 );
	float hfade = smoothstep( 0.012, 0.12, up );
	vec3 col = vec3( 0.0 );
	float alpha = 0.0;

	// high cirrus: thin, wind-streaked
	if ( cirrus > 0.004 ) {
		vec2 cp = pl * vec2( 0.16, 0.62 ) * uCloud.z + uCloud2.xy * 0.35 + 31.0;
		cp += ( vec2( fbm2( cp * 1.4, 3 ), fbm2( cp * 1.4 + 5.0, 3 ) ) - 0.5 ) * 0.9;
		float cn = fbm2( cp * 2.4, 5 );
		float ca = smoothstep( 0.5, 0.82, cn ) * cirrus * 0.6 * hfade;
		vec3 cc = uCloudLit * 0.85 + uGlowColor * pow( mu, 10.0 ) * 1.2;
		col = cc;
		alpha = ca;
	}

	// low cumulus / storm deck
	if ( cover * uCloud.y > 0.004 ) {
		vec2 p = pl * 0.5 * uCloud.z + uCloud2.xy;
		vec2 wq = p * 0.42 + vec2( uTime * 0.004, 0.0 );
		vec2 warp = vec2( fbm2( wq, 3 ), fbm2( wq + 9.7, 3 ) ) - 0.5;
		vec2 pp = p + warp * 1.6;
		float n = fbm2( pp, uOctaves );
		float lo = mix( 0.82, 0.2, cover );
		float soft = uCloud.w + 0.02;
		float dens = smoothstep( lo, lo + soft, n );
		if ( dens > 0.001 ) {
			vec2 lp = uKeyDir.xz / ( max( uKeyDir.y, 0.0 ) + 0.16 ) - pl;
			vec2 ldir = lp / ( length( lp ) + 1e-4 );
			float n2 = fbm2( pp + ldir * 0.2, max( uOctaves - 2, 3 ) );
			float d2 = smoothstep( lo, lo + soft, n2 );
			float thick = smoothstep( lo, lo + 0.42, n );
			float shadow = exp( - ( d2 * 1.5 + thick * 1.1 ) );
			float detail = fbm2( pp * 4.0 + 3.0, 3 );
			vec3 lit = uCloudLit * ( 0.3 + 0.7 * shadow ) * ( 0.85 + 0.3 * detail );
			vec3 c = mix( uCloudShade * ( 0.7 + 0.6 * detail ), lit, clamp( shadow * 1.15, 0.0, 1.0 ) );
			// forward scattering through the thin edges (silver lining)
			float edge = 1.0 - thick;
			c += uGlowColor * ( pow( mu, 10.0 ) * 0.9 + pow( mu, 80.0 ) * 3.0 ) * edge * ( 0.3 + 0.7 * shadow );
			// sheet lightning inside the deck
			if ( uLightning > 0.001 ) {
				float ld = length( pl - uLightningPos );
				float cell = exp( - ld * ld * 0.35 ) * ( 0.5 + 0.9 * fbm2( pp * 1.7 + 4.0, 3 ) );
				c += vec3( 0.62, 0.74, 1.0 ) * uLightning * cell * 7.0;
			}
			float a = dens * uCloud.y * hfade;
			col = mix( col, c, a / max( a + alpha * ( 1.0 - a ), 1e-4 ) );
			alpha = a + alpha * ( 1.0 - a );
		}
	}
	return vec4( col, alpha );
}

void main() {
	vec3 d = normalize( vDir );
	float up = d.y;
	float atm = 1.0 - uSpace;
	bool env = uForEnv > 0.5;
	vec3 col = vec3( 0.0 );

	// deep sky, unless the planet stands in front of it
	float band = 0.0;
	vec4 pl = uPlanet > 0.001 ? planet( d ) : vec4( 0.0 );
	float open = 1.0 - pl.a * uPlanet;
	float dirPx = length( fwidth( d ) ); // size of a pixel; derivatives belong outside the branches
	if ( open > 0.0 ) {
		if ( uStars > 0.001 ) {
			if ( uMilky > 0.001 ) col += milkyWay( d, band ) * uMilky * uStars;
			if ( ! env ) col += stars( d, dirPx, band * uMilky ) * uStars;
		}
		if ( uNebula > 0.001 ) col += nebula( d ) * uNebula;
	}
	col = col * open + pl.rgb * uPlanet;

	// atmosphere
	vec3 dflat = normalize( vec3( d.x, 0.0, d.z ) + vec3( 1e-5, 0.0, 0.0 ) );
	vec3 hz = evFogColor( dflat );
	float mu = dot( d, uSunDir );
	float mup = max( mu, 0.0 );
	if ( atm > 0.001 ) {
		float g = pow( 1.0 - clamp( up, 0.0, 1.0 ), 3.4 );
		vec3 sky = mix( uZenith, hz, g );
		// Mie halo around the sun
		sky += uGlowColor * ( pow( mup, 6.0 ) * 0.1 + pow( mup, 36.0 ) * 0.28 );
		col = col * ( 1.0 - min( 1.0, dot( sky, vec3( 0.3, 0.6, 0.1 ) ) * 6.0 ) ) + sky * atm;
	}

	if ( uAurora > 0.001 ) col += aurora( d ) * uAurora * ( env ? 0.25 : 1.0 );

	// sun
	float sunAng = acos( clamp( mu, -1.0, 1.0 ) );
	const float SR = 0.0125;
	if ( ! env ) {
		float disc = 1.0 - smoothstep( SR * 0.86, SR, sunAng );
		float limb = pow( max( 1.0 - ( sunAng * sunAng ) / ( SR * SR ), 0.0 ), 0.3 );
		col += uSunColor * ( disc * limb * 70.0 * uSunDisc );
		col += uGlowColor * ( pow( mup, 420.0 ) * 1.1 + pow( mup, 4000.0 ) * 7.0 ) * min( uSunDisc, 1.0 );
		// lens-ish star spikes in vacuum
		if ( uSpace > 0.5 ) col += uSunColor * pow( mup, 90.0 ) * 0.25;
	} else {
		col += uGlowColor * pow( mup, 60.0 ) * 0.6;
	}

	// moon
	if ( uMoonDisc > 0.001 ) {
		float mm = dot( d, uMoonDir );
		const float MR = 0.03;
		float mAng = acos( clamp( mm, -1.0, 1.0 ) );
		vec3 moonC = vec3( 0.72, 0.8, 1.0 );
		if ( mAng < MR * 1.1 && ! env ) {
			vec3 mx = normalize( cross( uMoonDir, vec3( 0.0, 1.0, 0.0 ) ) );
			vec3 my = cross( mx, uMoonDir );
			vec2 muv = vec2( dot( d, mx ), dot( d, my ) ) / sin( MR );
			float z = sqrt( max( 1.0 - dot( muv, muv ), 0.0 ) );
			vec3 n = normalize( muv.x * mx + muv.y * my - z * uMoonDir );
			float lit = smoothstep( -0.08, 0.45, dot( n, uSunDir ) );
			float maria = fbm2( muv * 2.3 + 3.0, 5 );
			float crat = fbm2( muv * 9.0 + 11.0, 4 );
			float alb = mix( 0.42, 1.0, smoothstep( 0.36, 0.62, maria ) ) * ( 0.85 + 0.3 * crat );
			float mask = 1.0 - smoothstep( MR * 0.94, MR, mAng );
			vec3 mc = moonC * alb * ( 0.03 + lit ) * 3.2 * pow( z, 0.25 );
			col = mix( col, mc, mask * uMoonDisc );
		}
		float mmp = max( mm, 0.0 );
		col += moonC * ( pow( mmp, 500.0 ) * 0.22 + pow( mmp, 40.0 ) * 0.035 ) * uMoonDisc;
	}

	// clouds
	vec4 cl = clouds( d, col );
	col = mix( col, cl.rgb, cl.a );

	if ( atm > 0.001 ) {
		// ash murk: a thick glowing pall that climbs far above the horizon
		if ( uAsh > 0.001 ) {
			float murk = exp( - max( up, 0.0 ) * 2.6 ) * uAsh;
			float billow = fbm2( d.xz / ( abs( up ) + 0.35 ) * 1.3 + uCloud2.xy * 0.6, 5 );
			vec3 ashC = mix( hz * 0.55, hz * 1.25, billow );
			col = mix( col, ashC, murk * ( 0.55 + 0.4 * billow ) );
		}
		// horizon haze and everything below the horizon melt into the fog colour
		float hazeT = up > 0.0 ? exp( - up * 13.0 / max( uHaze, 0.05 ) ) : 1.0;
		vec3 below = evFogColor( d );
		col = mix( col, up > 0.0 ? hz : below, hazeT * atm );
	}

	if ( env ) {
		// image-based lighting: replace the lower hemisphere with a ground bounce term
		float gb = smoothstep( 0.02, -0.25, up );
		col = mix( col, uGround, gb * atm );
		col = min( col, vec3( 24.0 ) );
	}

	gl_FragColor = vec4( max( col, vec3( 0.0 ) ), 1.0 );
}
`;
