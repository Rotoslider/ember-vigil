/**
 * Game-concept icons keyed by contract ids: abilities, damage types, targeting modes, medals,
 * speakers, game speed.
 *   <AbilityIcon kind="orbital_lance" />  <DamageIcon type="electric" />  <TargetingIcon mode="carrier" />
 *   <MedalIcon medal="gold" size={3} />   <SpeakerIcon who="vesta" />     <SpeedIcon speed={2} />
 */
import type { VNode } from 'preact';
import type { AbilityKind, DamageType, Medal, TargetingMode } from '../../core/types';
import { MEDAL_COLORS } from '../theme/tokens';
import type { SpeakerId } from '../theme/tokens';
import { Icon, L, R, Svg, T } from './Icon';
import type { IconProps } from './Icon';

// ───────────────────────────────────────────────────────────── abilities
const ABILITY_GLYPHS: Record<AbilityKind, () => VNode> = {
  // a lance of light from orbit striking the deck
  orbital_lance: () => (
    <>
      <path d="M10.7 1h2.6l1 15.5h-4.6z" />
      <path d="M6.5 2.5v8M17.5 2.5v8" {...T} stroke-width="1.3" opacity="0.5" />
      <ellipse cx="12" cy="18.7" rx="9.5" ry="3" {...T} stroke-width="1.5" />
      <ellipse cx="12" cy="18.7" rx="4.3" ry="1.3" />
      <path d="M3.5 14 2 12.8M20.5 14l1.5-1.2" {...T} stroke-width="1.3" opacity="0.7" />
    </>
  ),
  // redlined gauge with boost chevrons
  overclock: () => (
    <>
      <path d="M5.3 18.7a9.5 9.5 0 1 1 13.4 0" {...L} stroke-width="1.7" />
      <path d="M12 2.5v2.3M3.3 9.2l2.1.9M20.7 9.2l-2.1.9" {...T} stroke-width="1.3" opacity="0.7" />
      <path d="M7.5 13.5 12 9l4.5 4.5" {...L} stroke-width="2.3" />
      <path d="M7.5 19 12 14.5l4.5 4.5" {...L} stroke-width="2.3" opacity="0.6" />
    </>
  ),
  // loose cores pulled home: arrows converging on the Hearth
  recall_pulse: () => {
    const arrow = 'M12 1v4.8M9.7 4.2 12 6.7l2.3-2.5';
    return (
      <>
        <path d="M12 8.5 15.5 12 12 15.5 8.5 12z" />
        <circle cx="12" cy="12" r="6.7" {...T} stroke-width="1.2" stroke-dasharray="2.3 2" opacity="0.65" />
        <path d={arrow} {...L} stroke-width="1.7" />
        <path d={arrow} {...L} stroke-width="1.7" transform="rotate(90 12 12)" />
        <path d={arrow} {...L} stroke-width="1.7" transform="rotate(180 12 12)" />
        <path d={arrow} {...L} stroke-width="1.7" transform="rotate(270 12 12)" />
      </>
    );
  },
};

export function AbilityIcon({ kind, ...rest }: IconProps & { kind: AbilityKind }): VNode {
  return <Svg {...rest}>{ABILITY_GLYPHS[kind]()}</Svg>;
}

// ───────────────────────────────────────────────────────────── damage types
const DAMAGE_GLYPHS: Record<DamageType, () => VNode> = {
  // a slug in flight
  kinetic: () => (
    <>
      <path d="M9 8.5h7.5c2.5 0 4.5 1.5 6 3.5-1.5 2-3.5 3.5-6 3.5H9z" />
      <path d="M6 8.5h1.7v7H6z" opacity="0.7" />
      <path d="M1 10h3M2 14h2" {...T} stroke-width="1.4" opacity="0.6" />
    </>
  ),
  thermal: () => (
    <path fill-rule="evenodd" d="M12.5 1.5c.6 3.8 5.8 6 5.8 11.8a6.3 6.3 0 0 1-12.6 0c0-2.6 1.2-4 2.4-5.5.5 2 1.3 3 2.3 3.2-.6-3.4-.1-6.5 2.1-9.5zM12 13c-1.5 1.7-2.3 2.9-2.3 4.1a2.3 2.3 0 0 0 4.6 0c0-1.2-.8-2.4-2.3-4.1z" />
  ),
  // focused beam: a four-point flare on a ray
  energy: () => (
    <>
      <path d="M12 3.5 13.7 10.3 20.5 12l-6.8 1.7L12 20.5l-1.7-6.8L3.5 12l6.8-1.7z" />
      <path d="M1 12h2M21 12h2M12 1v1.5M12 21.5V23M5 5l1.3 1.3M17.7 17.7 19 19M19 5l-1.3 1.3M6.3 17.7 5 19" {...T} stroke-width="1.3" opacity="0.7" />
    </>
  ),
  explosive: () => (
    <path fill-rule="evenodd" d="M12 1.5 14 7l4.7-3.2L16.8 9.3l5.7.9-4.8 3.2 3.7 4.3-5.6-.6.3 5.6L12 18.5l-4.1 4.2.3-5.6-5.6.6 3.7-4.3-4.8-3.2 5.7-.9L5.3 3.8 10 7zM12 9.3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
  ),
  electric: () => <path d="M14.5 1 4.5 13.5h6L8.5 23l11-13.5h-6.3z" />,
  // shockwave through the ground
  seismic: () => (
    <>
      <path d="M1.5 9.5h4l2-4 3 9 3-11.5 3 9.5 2-3h4" {...L} stroke-width="1.7" stroke-linejoin="bevel" />
      <path d="M3 18.5h18M6.5 21.8h11" {...T} stroke-width="1.4" opacity="0.6" />
    </>
  ),
};

export function DamageIcon({ type, ...rest }: IconProps & { type: DamageType }): VNode {
  return <Svg {...rest}>{DAMAGE_GLYPHS[type]()}</Svg>;
}

// ───────────────────────────────────────────────────────────── targeting modes
const mk = 'M0-2.3 2.3 0 0 2.3-2.3 0z';
const TARGETING_GLYPHS: Record<TargetingMode, () => VNode> = {
  // furthest along the path
  first: () => (
    <>
      <path d="M2 12h9" {...T} stroke-width="1.3" stroke-dasharray="1.5 1.5" opacity="0.6" />
      <path d={mk} transform="translate(4.5 12)" opacity="0.45" />
      <path d={mk} transform="translate(10 12)" opacity="0.45" />
      <path d="M17 7 22 12l-5 5-5-5z" />
      <path d="M11.5 5.5h-2M11.5 18.5h-2M22.5 6.5v-2h-2M22.5 17.5v2h-2" {...T} stroke-width="1.3" />
    </>
  ),
  // rearmost in line
  last: () => (
    <>
      <path d="M13 12h9" {...T} stroke-width="1.3" stroke-dasharray="1.5 1.5" opacity="0.6" />
      <path d={mk} transform="translate(14 12)" opacity="0.45" />
      <path d={mk} transform="translate(19.5 12)" opacity="0.45" />
      <path d="M7 7 12 12l-5 5-5-5z" />
      <path d="M1.5 6.5v-2h2M1.5 17.5v2h2M12.5 5.5h2M12.5 18.5h2" {...T} stroke-width="1.3" />
    </>
  ),
  // highest hit points: a full plate with rank bars
  strong: () => (
    <>
      <path d="M12 2 20.5 6.5v11L12 22 3.5 17.5v-11z" {...L} />
      <path d="M7.5 9.5 12 7l4.5 2.5v2L12 9l-4.5 2.5zM7.5 13.5 12 11l4.5 2.5v2L12 13l-4.5 2.5z" />
      <path d="M7.5 17.5 12 15l4.5 2.5" {...T} stroke-width="1.4" opacity="0.7" />
    </>
  ),
  // lowest hit points: a cracked, nearly empty plate
  weak: () => (
    <>
      <path d="M12 2 20.5 6.5v11L12 22 3.5 17.5v-11z" {...L} stroke-dasharray="3.5 2" opacity="0.7" />
      <path d="M13.5 6.5 10.5 11h3l-3 6.5" {...L} stroke-width="1.7" stroke-linejoin="bevel" />
    </>
  ),
  // whoever holds a core
  carrier: () => (
    <>
      <circle cx="12" cy="12" r="3.3" />
      <circle cx="12" cy="12" r="5.3" opacity="0.25" />
      <path d="M3 8.5V3h5.5M15.5 3H21v5.5M21 15.5V21h-5.5M8.5 21H3v-5.5" {...L} stroke-width="1.7" />
    </>
  ),
  // closest to the tower
  near: () => (
    <>
      <path d="M9.5 20.5h5L13 15h-2z" />
      <path d="M12 14V8" {...T} stroke-width="1.3" stroke-dasharray="1.5 1.5" />
      <path d="M12 3 14.5 5.5 12 8 9.5 5.5z" />
      <path d="M5 16a8 8 0 0 1 14 0M2.5 13a11 11 0 0 1 19 0" {...T} stroke-width="1.2" opacity="0.5" />
    </>
  ),
};

export function TargetingIcon({ mode, ...rest }: IconProps & { mode: TargetingMode }): VNode {
  return <Svg {...rest}>{TARGETING_GLYPHS[mode]()}</Svg>;
}

export const TARGETING_LABEL: Record<TargetingMode, string> = {
  first: 'First', last: 'Last', strong: 'Strongest', weak: 'Weakest', carrier: 'Core carrier', near: 'Nearest',
};

// ───────────────────────────────────────────────────────────── medals
let medalSeq = 0;
/** Mission medal. Uses its own metal colours (not currentColor); `none` is an empty socket. */
export function MedalIcon({ medal, ...rest }: IconProps & { medal: Medal }): VNode {
  const c = MEDAL_COLORS[medal];
  const id = `ev-medal-${medal}-${++medalSeq}`;
  if (medal === 'none') {
    return (
      <Svg {...rest}>
        <path d="M12 2.5 19.5 6.5v8L12 18.5 4.5 14.5v-8z" fill="none" stroke={c.base} stroke-width="1.3" stroke-dasharray="2.5 2" />
        <path d="M8 18.3 6.5 22.5 12 20.5l5.5 2L16 18.3" fill="none" stroke={c.lo} stroke-width="1.3" />
      </Svg>
    );
  }
  const stars = medal === 'gold' ? 3 : medal === 'silver' ? 2 : 1;
  return (
    <Svg {...rest}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color={c.hi} />
          <stop offset="0.5" stop-color={c.base} />
          <stop offset="1" stop-color={c.lo} />
        </linearGradient>
      </defs>
      <path d="M7.5 16.5 5.8 23 12 20.3 18.2 23l-1.7-6.5z" fill={c.lo} />
      <path d="M12 1.5 20.3 6v9L12 19.5 3.7 15V6z" fill={`url(#${id})`} />
      <path d="M12 3.8 18.3 7.2v6.6L12 17.2 5.7 13.8V7.2z" fill="none" stroke={c.hi} stroke-width="0.8" opacity="0.8" />
      {stars === 1 && <path d="M12 7 15.5 10.5 12 14 8.5 10.5z" fill={c.lo} />}
      {stars === 2 && <path d="M9.3 7.8 12 10.5 9.3 13.2 6.6 10.5zM14.7 7.8l2.7 2.7-2.7 2.7L12 10.5z" fill={c.lo} />}
      {stars === 3 && <path d="m12 5.8 1.5 3.2 3.5.4-2.6 2.4.7 3.5L12 13.6l-3.1 1.7.7-3.5L7 9.4l3.5-.4z" fill="#fff8dc" />}
    </Svg>
  );
}

// ───────────────────────────────────────────────────────────── speakers
const SPEAKER_GLYPHS: Record<SpeakerId, () => VNode> = {
  // concentric iris
  vesta: () => (
    <>
      <circle cx="12" cy="12" r="9.5" {...T} stroke-width="1.3" stroke-dasharray="11 3.9" />
      <circle cx="12" cy="12" r="6" {...T} stroke-width="1.5" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  // angular schematic: a rook's crenellated tower
  rook: () => (
    <>
      <path d="M5 3h3.5v2.5h2V3h3v2.5h2V3H19v6l-2 2v6l2 2v2H5v-2l2-2v-6L5 9z" {...L} stroke-width="1.5" />
      <path d="M9.5 13h5M9.5 16h5" {...T} stroke-width="1.3" opacity="0.7" />
    </>
  ),
  // cartographic globe
  atlas: () => (
    <>
      <circle cx="12" cy="12" r="9.5" {...T} stroke-width="1.5" />
      <ellipse cx="12" cy="12" rx="4.3" ry="9.5" {...T} stroke-width="1.2" />
      <path d="M2.5 12h19M4.3 7h15.4M4.3 17h15.4" {...T} stroke-width="1.2" opacity="0.8" />
    </>
  ),
  // choir of shards
  cantor: () => (
    <path d="M12 1 13.3 9.2 19.5 3.5 14.3 10.5 23 12l-8.7 1.5 5.2 7-6.2-5.7L12 23l-1.3-8.2-6.2 5.7 5.2-7L1 12l8.7-1.5-5.2-7 6.2 5.7z" />
  ),
  system: () => (
    <>
      <path d="M12 2 3.5 7v10l8.5 5 8.5-5V7z" {...L} stroke-width="1.5" />
      <path d="M8 12h2l1.5-3 2 6 1.5-3h1.5" {...R} stroke-width="1.4" />
    </>
  ),
  warden: () => (
    <>
      <path d="M12 3 16 6.5v4L12 14l-4-3.5v-4z" />
      <path d="M4 21c.5-3.5 3.5-5.5 8-5.5s7.5 2 8 5.5" {...L} />
    </>
  ),
};

export function SpeakerIcon({ who, ...rest }: IconProps & { who: SpeakerId }): VNode {
  return <Svg {...rest}>{SPEAKER_GLYPHS[who]()}</Svg>;
}

// ───────────────────────────────────────────────────────────── speed
/** Game speed glyph: 0 = pause, 1 = play, 2 = fast, 4 = faster. */
export function SpeedIcon({ speed, ...rest }: IconProps & { speed: number }): VNode {
  return <Icon name={speed <= 0 ? 'pause' : speed < 2 ? 'play' : speed < 4 ? 'fast' : 'faster'} {...rest} />;
}
