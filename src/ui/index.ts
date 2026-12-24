/**
 * EMBER VIGIL UI — public surface. The game layer only needs `mountUi(root, bridge)`.
 * Everything else is re-exported for the HUD / screens (and for dev pages).
 */
export { mountUi } from './mount';
export type { MountOptions } from './mount';
export { App } from './App';
export type { AppProps } from './App';
export * from './components';
export * from './icons';
export * from './lib';
export { installTheme, setColorblind, setUiScale, fontsReady, TONES, PALETTE, INK, SPEAKERS, DAMAGE_TONE, MEDAL_COLORS, LEVEL_TONE, toneClass, speakerTone } from './theme';
export type { Tone, ToneRamp, SpeakerId, SpeakerMeta } from './theme';
