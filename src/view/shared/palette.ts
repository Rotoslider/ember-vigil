/**
 * Colours that carry meaning on the battlefield, in two sets: the normal look and the colour-blind set
 * (`Settings.colorblind`). The colour-blind set is blue / white / yellow / orange with a lightness step between the states
 * of a group, so they stay apart in deuteranopia, protanopia, tritanopia and in greyscale (pinned by palette.test.ts).
 *
 * The core colours are repeated for the HUD pips in src/ui/theme (the UI does not import the view); the test keeps both
 * tables equal. Shapes for the same states: src/ui/README.md, "Colour and second cues".
 */
import type { Settings } from '../../core/types';

export interface StateColors {
  /** Ember cores: in the Hearth, on an enemy's back, loose, gone. */
  core: { home: string; carried: string; adrift: string; lost: string };
  /** Health bars: healthy hull, hull nearly gone, elite, the shield row. */
  hull: { healthy: string; critical: string; elite: string; shield: string };
  /** Building: accepted, refused. */
  build: { ok: string; refused: string };
  /** Marks above towers. */
  tower: { overclocked: string; jammed: string; hexed: string };
  /** Glyphs beside health bars. */
  status: { slowed: string; stunned: string; healing: string };
  /** Alarm waves, danger. */
  danger: string;
}

export const NORMAL_COLORS: StateColors = {
  core: { home: '#ffc56f', carried: '#ff5061', adrift: '#ffd58a', lost: '#8ea3b5' },
  // linear 0.72 0.03 0.42 / 0.80 0.02 0.03 / 0.95 0.30 0.02 / 0.06 0.55 0.95
  hull: { healthy: '#dd30ad', critical: '#e72730', elite: '#f99527', shield: '#45c4f9' },
  build: { ok: '#4fe3ff', refused: '#ff3b4e' },
  tower: { overclocked: '#ffb347', jammed: '#ff5061', hexed: '#ff4fd8' },
  status: { slowed: '#8fdcff', stunned: '#ffe08a', healing: '#8dffc0' },
  danger: '#ff3b4e',
};

export const SAFE_COLORS: StateColors = {
  core: { home: '#ecbd4e', carried: '#ef3f07', adrift: '#ffffff', lost: '#30415d' },
  hull: { healthy: '#fefeff', critical: '#f3791b', elite: '#f6d762', shield: '#245be7' },
  build: { ok: '#6cc4db', refused: '#ed6d12' },
  tower: { overclocked: '#f1e049', jammed: '#ed6d12', hexed: '#8742d6' },
  status: { slowed: '#6cc4db', stunned: '#f1e049', healing: '#feffff' },
  danger: '#ed6d12',
};

/** The set for the current settings. Read it every frame: the player can switch in a running battle. */
export const stateColors = (s: Pick<Settings, 'colorblind'>): StateColors => (s.colorblind ? SAFE_COLORS : NORMAL_COLORS);
