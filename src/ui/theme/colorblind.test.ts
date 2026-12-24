import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAFE_COLORS } from '../../view/shared/palette';
import { CORE_CVD, PALETTE_CVD } from './tokens';
import type { ToneRamp } from './tokens';

/**
 * The colour-blind colours of the states of one group must differ in lightness, not only in hue, for normal sight and for
 * every kind of colour deficiency. L* 8 is about four times the smallest step seen side by side; it still reads between two
 * small patches a few centimetres apart, and it is the most five colours that must also look like danger, warning, info,
 * success and Chorus can keep in all views at once. The cores get 13: nothing on the field matters more.
 */
const STEP = 8;
const CORE_STEP = 13;

type V3 = [number, number, number];
type M3 = readonly [V3, V3, V3];
/** Applied to sRGB values: the approximations the screenshots are checked with (docs/briefs/accessibility.md). */
const FILTER: Record<string, M3> = {
  deuteranopia: [[0.625, 0.375, 0], [0.7, 0.3, 0], [0, 0.3, 0.7]],
  protanopia: [[0.567, 0.433, 0], [0.558, 0.442, 0], [0, 0.242, 0.758]],
  tritanopia: [[0.95, 0.05, 0], [0, 0.433, 0.567], [0, 0.475, 0.525]],
};
/** Machado et al. 2009, severity 1, on linear light: also gets it right that red looks dark in protanopia. */
const MACHADO: Record<string, M3> = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const srgb = (hex: string): V3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as V3;
const mul = (m: M3, c: V3): V3 => m.map((r) => Math.min(1, Math.max(0, r[0] * c[0] + r[1] * c[1] + r[2] * c[2]))) as V3;
const lightness = (l: V3): number => {
  const y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
};
const VIEWS: Record<string, (hex: string) => number> = { 'normal sight': (h) => lightness(srgb(h).map(lin) as V3) };
for (const [k, m] of Object.entries(FILTER)) VIEWS[`${k} (filter)`] = (h) => lightness(mul(m, srgb(h)).map(lin) as V3);
for (const [k, m] of Object.entries(MACHADO)) VIEWS[`${k} (Machado)`] = (h) => lightness(mul(m, srgb(h).map(lin) as V3));

function tooClose(group: Record<string, string>, step: number): string[] {
  const out: string[] = [], keys = Object.keys(group);
  for (const [view, L] of Object.entries(VIEWS)) for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const d = Math.abs(L(group[keys[i]]) - L(group[keys[j]]));
    if (d < step) out.push(`${keys[i]} / ${keys[j]}: ${d.toFixed(1)} in ${view}`);
  }
  return out;
}

const css = readFileSync(new URL('./colorblind.css', import.meta.url), 'utf8');
const cssVar = (name: string): string | undefined => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)?.[1];

describe('colour-blind palette', () => {
  it('keeps the states of every group apart by lightness', () => {
    const { steel: _neutral, ...tones } = PALETTE_CVD;
    expect(tooClose(Object.fromEntries(Object.entries(tones).map(([k, r]) => [k, r.base])), STEP)).toEqual([]);
    for (const k of ['hull', 'build', 'tower', 'status'] as const) expect(tooClose(SAFE_COLORS[k], STEP), k).toEqual([]);
    expect(tooClose(SAFE_COLORS.core, CORE_STEP)).toEqual([]);
  });

  it('would fail for the red and green it replaces', () => {
    expect(tooClose({ red: '#ff5061', violet: '#d861ff' }, STEP).length).toBeGreaterThan(0);
  });

  it('is the same in the style sheet, the UI table and on the battlefield', () => {
    expect(SAFE_COLORS.core).toEqual(CORE_CVD);
    for (const [k, v] of Object.entries(CORE_CVD)) expect(cssVar(`core-${k}`), k).toBe(v);
    const stop: [string, keyof ToneRamp][] = [['300', 'hi'], ['400', 'base'], ['500', 'mid'], ['700', 'lo'], ['900', 'deep']];
    for (const [tone, ramp] of Object.entries(PALETTE_CVD)) {
      if (tone === 'steel') continue;
      for (const [n, key] of stop) expect(cssVar(`${tone}-${n}`), `${tone}-${n}`).toBe(ramp[key]);
    }
    expect(SAFE_COLORS.danger).toBe(PALETTE_CVD.red.base);
  });
});
