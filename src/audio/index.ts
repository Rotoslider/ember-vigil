/** EMBER VIGIL audio module — everything synthesized with WebAudio, no samples. See README.md. */
export { createAudio, type AudioApiEx, type AudioDebugInfo, type CreateAudioOptions } from './createAudio';
export { SFX_IDS, SFX_LOOP_IDS, SFX_DEFS, CHORUS_MOTIF, renderSfx, BANK_SAMPLE_RATE, type SfxId, type SfxDef, type SfxCategory, type RenderedSfx } from './sfx/index';
export { analyze, envelopeCorrelation, spectrogram, type AudioMetrics } from './analysis';
export { createMixer, type Mixer, type Volumes } from './mixer';
export { MusicEngine, type MusicInfo } from './music/engine';
export { BIOMES_MUSIC, STATES as MUSIC_STATES } from './music/data';
export { buildVoiceChain, prepareVoiceBuffer } from './voicefx';
export { cantorLayers, pitchShift, prepareVoice, trimAndNormalize } from './voicedsp';
export { makeImpulse, type IrKind } from './impulses';
export { MAX_ONESHOT_VOICES, MAX_LOOP_VOICES } from './player';
