/**
 * Extra HUD states on top of the mock bridge (which this module does not own):
 *   node tools/shot.mjs "/dev/ui.html?screen=mission" out.png --eval "(await import('/src/ui/hud/dev/variants.ts')).applyVariant('aim')"
 */
import type { HudState, UiBridge } from '../../../core/ui';

const VARIANTS: Record<string, (h: HudState) => Partial<HudState>> = {
  aim: (h) => ({ aiming: 'overclock', selection: null, placing: null, cores: { total: 8, home: 8, loose: 0, carried: 0, lost: 0 }, abilities: h.abilities }),
  poor: (h) => ({ flux: 74, buildMenu: h.buildMenu.map((b) => ({ ...b, affordable: b.cost <= 74 })), selection: h.selection && { ...h.selection, screen: { x: innerWidth * 0.28, y: innerHeight * 0.62 } } }),
  max: (h) => ({ selection: h.selection && { ...h.selection, level: 2, upgradeCost: null, canUpgrade: false, stats: h.selection.stats.map(({ next: _n, ...r }) => r), screen: { x: innerWidth * 0.93, y: innerHeight * 0.9 } } }),
  building: (h) => ({ selection: h.selection && { ...h.selection, level: 0, busy: 'building', progress: 0.42, kills: 0, damage: 0 } }),
  upgrading: (h) => ({ selection: h.selection && { ...h.selection, level: 0, upgradeCost: null, canUpgrade: false, busy: 'upgrading', progress: 0.42 } }),
  offscreen: (h) => ({ selection: h.selection && { ...h.selection, screen: null } }),
  endless: (h) => ({ wave: { ...h.wave, index: 34, total: 0 }, cores: { total: 20, home: 12, loose: 2, carried: 3, lost: 3 } }),
  talk: () => ({ listening: true }),
  busy: () => ({ advisorBusy: true }),
  long: (h) => ({
    missionName: 'The Drowned Cartographer’s Last Meridian',
    flux: 128450, score: 12845000,
    wave: { ...h.wave, inProgress: false, countdown: 4.2, canCallEarly: true, earlyBonus: 245, preview: (['husk', 'warder', 'wisp', 'dart', 'brood', 'hexer', 'manta', 'mender', 'crusher', 'burrower'] as const).map((kind, i) => ({ kind, count: 4 + i * 13, elite: i % 3 === 0 })),
      intent: 'Everything at once: armour through the north gate under two domes, an air raid along the eastern lane, and burrowers timed to surface beside the housing while you look the other way.' },
  }),
};
export const VARIANT_NAMES = Object.keys(VARIANTS);

/** Patch the running mock's HUD with a named variant. */
export function applyVariant(name: string): void {
  const dev = (window as unknown as { __dev?: { bridge?: UiBridge } }).__dev;
  const hud = dev?.bridge?.state.hud;
  const v = VARIANTS[name];
  if (!hud || !v) throw new Error(`HUD variant "${name}" unavailable; known: ${VARIANT_NAMES.join(', ')}`);
  hud.value = { ...hud.value, ...v(hud.value) };
}
