/**
 * TypeScript mirror of the palette in tokens.css — for canvas-drawn UI (portraits, charts) and for
 * choosing a tone from game data. Keep in sync with tokens.css.
 */
import { crewMember } from '../../core/crew';
import type { DamageType, Medal, Speaker } from '../../core/types';

export const TONES = ['cyan', 'amber', 'violet', 'red', 'green', 'steel'] as const;
/** Semantic colour family. cyan = Warden systems, amber = Ember/flux/warnings, violet = the Chorus,
 *  red = danger, green = success, steel = neutral chrome. */
export type Tone = (typeof TONES)[number];

export interface ToneRamp {
  /** Brightest tint (highlights, text on dark). */
  hi: string;
  /** The tone itself (edges, icons). */
  base: string;
  mid: string;
  /** Dim (inactive edges, fills). */
  lo: string;
  /** Near-black tint (backgrounds). */
  deep: string;
}

export const PALETTE: Record<Tone, ToneRamp> = {
  cyan: { hi: '#9aecff', base: '#52dcff', mid: '#18bfea', lo: '#0a6c8c', deep: '#06293a' },
  amber: { hi: '#ffd58a', base: '#ffb43c', mid: '#ff941c', lo: '#a2530c', deep: '#3a1d05' },
  violet: { hi: '#eda6ff', base: '#d861ff', mid: '#b13af0', lo: '#691f9c', deep: '#290b3f' },
  red: { hi: '#ff969f', base: '#ff5061', mid: '#ee263c', lo: '#8d1323', deep: '#35070d' },
  green: { hi: '#a0ffce', base: '#4cee9d', mid: '#1dcc7a', lo: '#0e7847', deep: '#052e1b' },
  steel: { hi: '#f0f6fa', base: '#d6e2eb', mid: '#a8b9c7', lo: '#41536a', deep: '#18232e' },
};

/** The same ramps in colour-blind mode. Mirror of colorblind.css (steel is neutral chrome in both). */
export const PALETTE_CVD: Record<Tone, ToneRamp> = {
  cyan: { hi: '#b4e6f3', base: '#6cc4db', mid: '#3ba6c4', lo: '#1b6479', deep: '#08262f' },
  amber: { hi: '#fbf1a0', base: '#f1e049', mid: '#e0c31c', lo: '#8a7308', deep: '#2e2703' },
  violet: { hi: '#bd93f2', base: '#8742d6', mid: '#7430c4', lo: '#46177f', deep: '#1d0a36' },
  red: { hi: '#ffab70', base: '#ed6d12', mid: '#d95a04', lo: '#8a3803', deep: '#331502' },
  green: { hi: '#ffffff', base: '#feffff', mid: '#d4e6ee', lo: '#6a7f8c', deep: '#1b242b' },
  steel: PALETTE.steel,
};
/** Ember core states in colour-blind mode; the same values as SAFE_COLORS.core in src/view/shared/palette.ts. */
export const CORE_CVD = { home: '#ecbd4e', adrift: '#ffffff', carried: '#ef3f07', lost: '#30415d' } as const;

export const INK = {
  void: '#03060a',
  900: '#0a1017',
  800: '#0f1721',
  700: '#15202c',
  600: '#1d2b39',
  500: '#2a3b4c',
  text: '#e9f3f8',
  textDim: '#a9bccb',
  textMute: '#6f8598',
} as const;

/** CSS class that sets the `--tone*` variables for a subtree. */
export const toneClass = (tone: Tone | undefined): string => (tone ? `ev-tone-${tone}` : '');

export type SpeakerId = Speaker | 'warden';

export interface SpeakerMeta {
  /** Display name, upper-case. */
  name: string;
  /** Role line shown under the name. */
  role: string;
  tone: Tone;
}

export const SPEAKERS: Record<SpeakerId, SpeakerMeta> = {
  vesta: { name: 'VESTA', role: 'Tactical intelligence', tone: 'cyan' },
  rook: { name: 'ROOK', role: 'Engineering & logistics', tone: 'amber' },
  atlas: { name: 'ATLAS', role: 'Survey intelligence', tone: 'green' },
  cantor: { name: 'THE CANTOR', role: 'Voice of the Chorus', tone: 'violet' },
  system: { name: 'HEARTH', role: 'Station systems', tone: 'steel' },
  warden: { name: 'WARDEN', role: 'You', tone: 'steel' },
};

export const speakerTone = (s: SpeakerId): Tone => SPEAKERS[s].tone;

/** Name, role and tone as they are shown now: a member of the player's own crew brings a name and a role to the seat. */
export function speakerMeta(who: SpeakerId): SpeakerMeta {
  const meta = SPEAKERS[who];
  const member = crewMember(who);
  return member ? { ...meta, name: member.name.toUpperCase(), role: member.role || meta.role } : meta;
}

export const DAMAGE_TONE: Record<DamageType, Tone> = {
  kinetic: 'steel',
  thermal: 'amber',
  energy: 'red',
  explosive: 'amber',
  electric: 'cyan',
  seismic: 'green',
};

export const MEDAL_COLORS: Record<Medal, { hi: string; base: string; lo: string }> = {
  none: { hi: '#5b6e80', base: '#3d4f61', lo: '#1c2835' },
  bronze: { hi: '#f1b98c', base: '#c97a45', lo: '#6a3716' },
  silver: { hi: '#f4fbff', base: '#b9c9d6', lo: '#586a7b' },
  gold: { hi: '#fff1b8', base: '#ffc53d', lo: '#9a5c07' },
};

/** Alert level → tone. */
export const LEVEL_TONE = { info: 'cyan', warn: 'amber', danger: 'red', good: 'green' } as const satisfies Record<string, Tone>;
