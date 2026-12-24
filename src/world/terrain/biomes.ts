/** Art direction per biome: default environment, palette, liquid, prop & ground-cover rules, ambient life. */
import type { BiomeId } from '../../core/types';
import type { BiomePreset, PropRule } from './types';

/** Shared landmarks/clutter — only placed when the GLB exists (no procedural stand-in). */
const SHARED_PROPS: PropRule[] = [
  { id: 'dropship', glb: ['prop_shared_crashed_dropship', 'prop_shared_dropship', 'prop_crashed_dropship', 'landmark_crashed_dropship'], fallback: 'none', variants: 1, count: 1, scale: [1, 1], range: [26, 70], maxSlope: 0.2, cluster: 0, sink: 0.04, align: 0.7 },
  { id: 'dish', glb: ['prop_shared_comms_dish', 'prop_shared_dish', 'prop_comms_dish', 'landmark_comms_dish'], fallback: 'none', variants: 1, count: 1, scale: [1, 1], range: [30, 80], maxSlope: 0.15, cluster: 0, align: 0.2 },
  { id: 'crate', glb: ['prop_shared_cargo_crate', 'prop_cargo_crate', 'prop_shared_crate'], fallback: 'none', variants: 2, count: 22, scale: [0.9, 1.1], range: [4, 40], maxSlope: 0.18, cluster: 0.9, align: 0.9 },
  { id: 'barrels', glb: ['prop_shared_barrel_cluster', 'prop_barrel_cluster', 'prop_shared_barrels'], fallback: 'none', variants: 1, count: 12, scale: [0.9, 1.1], range: [4, 36], maxSlope: 0.18, cluster: 0.9, align: 0.9 },
];

export const BIOME_PRESETS: Record<BiomeId, BiomePreset> = {
  verdant: {
    id: 'verdant',
    name: 'Verdant Reach',
    blurb: 'A bioluminescent jungle basin: misty river pools veined with glowing algae under karst towers.',
    env: { sky: 'clear', timeOfDay: 17.2, sunAzimuthDeg: 122, fogDensity: 0.0026, fogColor: '#86aaa6', exposure: 1, weather: 'spores', weatherIntensity: 0.3, windDir: { x: 0.8, z: 0.6 }, windStrength: 0.35 },
    palette: { rock: '#646b62', rockAlt: '#3d4744', soil: '#3b2f24', cover: '#235438', coverAlt: '#4a6c28', accent: '#7c3f8e', glow: '#35ffd0', liquidShallow: '#1f8576', liquidDeep: '#041c22', mist: '#b4dcd2' },
    water: 'water', liquidDrop: 7.1, basinDepth: 6.3,
    props: [
      { id: 'tree', glb: ['prop_verdant_glowcap_tree', 'prop_verdant_glow_cap_tree', 'prop_verdant_tree', 'prop_verdant_glowcap'], fallback: 'glowcap', variants: 2, count: 320, scale: [0.75, 1.9], range: [7, 330], maxSlope: 0.3, cluster: 0.75, shore: 'avoid', sway: 0.25, sink: 0.03 },
      { id: 'canopy', glb: [], fallback: 'canopy', variants: 2, count: 5200, scale: [0.7, 2.3], range: [80, 660], maxSlope: 0.45, cluster: 0.45, shore: 'avoid', sink: 0.12 },
      { id: 'fern', glb: ['prop_verdant_fern_cluster', 'prop_verdant_fern'], fallback: 'fern', variants: 2, count: 1100, scale: [0.7, 1.7], range: [1, 190], maxSlope: 0.4, cluster: 0.7, sway: 1, shore: 'avoid' },
      { id: 'arch', glb: ['prop_verdant_vine_arch'], fallback: 'vinearch', variants: 1, count: 12, scale: [0.9, 1.6], range: [14, 210], maxSlope: 0.22, cluster: 0.2, sink: 0.05, shore: 'avoid' },
      { id: 'pod', glb: ['prop_verdant_spore_pod'], fallback: 'sporepod', variants: 2, count: 260, scale: [0.6, 1.5], range: [1, 200], maxSlope: 0.4, cluster: 0.85, sway: 0.3 },
      { id: 'rock', glb: ['prop_verdant_mossy_rock', 'prop_verdant_rock'], fallback: 'rock', variants: 3, count: 620, scale: [0.4, 2.8], range: [0, 520], maxSlope: 0.75, cluster: 0.6, sink: 0.28, align: 0.5 },
      ...SHARED_PROPS,
    ],
    cover: [
      { kind: 'blade', count: 210000, radius: 170, color: '#1d4a2c', colorTip: '#5b953f', height: [0.45, 1.05], maxSlope: 0.42, cluster: 0.55 },
      { kind: 'fern', count: 16000, radius: 170, color: '#174232', colorTip: '#3fae86', height: [0.7, 1.5], maxSlope: 0.4, cluster: 0.8 },
      { kind: 'sprout', count: 9000, radius: 160, color: '#3a2a55', colorTip: '#49ffd8', height: [0.4, 1.0], maxSlope: 0.4, cluster: 0.9, glow: 1.9 },
      { kind: 'pebble', count: 9000, radius: 150, color: '#59605a', colorTip: '#7f8a80', height: [0.12, 0.5], maxSlope: 0.8, cluster: 0.6 },
    ],
    life: { motes: 'fireflies', moteColor: '#8dffd9', moteCount: 2600, fogBanks: 0.6, fogColor: '#a4d8cc', devils: 0, lightning: 0.25, lightningColor: '#bfe9ff' },
  },
  glacier: {
    id: 'glacier',
    name: 'Glacier Line',
    blurb: 'An ice shelf split by blue crevasses around a frozen lake, under glacier walls and nunataks.',
    env: { sky: 'clear', timeOfDay: 17.2, sunAzimuthDeg: 235, fogDensity: 0.0024, fogColor: '#a9b4c8', exposure: 0.92, weather: 'snow', weatherIntensity: 0.45, windDir: { x: -0.7, z: 0.7 }, windStrength: 0.6 },
    palette: { rock: '#4b5561', rockAlt: '#2f3842', soil: '#5f7d9e', cover: '#8ba7c4', coverAlt: '#6888ac', accent: '#3f9fd8', glow: '#7fe9ff', liquidShallow: '#7db6d2', liquidDeep: '#0b3550', mist: '#e3eef8' },
    water: 'ice', liquidDrop: 6.6, basinDepth: 5.8,
    props: [
      { id: 'spire', glb: ['prop_glacier_ice_spire', 'prop_glacier_spire'], fallback: 'icespire', variants: 3, count: 300, scale: [0.5, 2.6], range: [4, 480], maxSlope: 0.5, cluster: 0.8, sink: 0.12, align: 0.2 },
      { id: 'rock', glb: ['prop_glacier_snow_rock', 'prop_glacier_rock'], fallback: 'rock', variants: 3, count: 460, scale: [0.4, 2.6], range: [0, 520], maxSlope: 0.75, cluster: 0.65, sink: 0.3, align: 0.5 },
      { id: 'wreck', glb: ['prop_glacier_frozen_antenna_wreck', 'prop_glacier_antenna_wreck', 'prop_glacier_wreck'], fallback: 'wreck', variants: 1, count: 2, scale: [1, 1.2], range: [16, 60], maxSlope: 0.2, cluster: 0, sink: 0.06, align: 0.8 },
      { id: 'arch', glb: ['prop_glacier_ice_arch', 'prop_glacier_arch'], fallback: 'icearch', variants: 1, count: 6, scale: [0.9, 1.8], range: [20, 220], maxSlope: 0.25, cluster: 0.2, sink: 0.05 },
      ...SHARED_PROPS,
    ],
    cover: [
      { kind: 'drift', count: 3000, radius: 170, color: '#7f9bb9', colorTip: '#9cb5cf', height: [0.25, 0.9], maxSlope: 0.3, cluster: 0.6 },
      { kind: 'shard', count: 12000, radius: 160, color: '#5fb0dc', colorTip: '#d8f2ff', height: [0.2, 0.9], maxSlope: 0.6, cluster: 0.85, glow: 0.25 },
      { kind: 'pebble', count: 6000, radius: 150, color: '#3f4852', colorTip: '#66727e', height: [0.12, 0.5], maxSlope: 0.8, cluster: 0.8 },
      { kind: 'tuft', count: 14000, radius: 150, color: '#7c8088', colorTip: '#e9f1f8', height: [0.25, 0.55], maxSlope: 0.3, cluster: 0.9 },
    ],
    life: { motes: 'snow', moteColor: '#f4f9ff', moteCount: 3200, fogBanks: 0.5, fogColor: '#c6daf0', devils: 5, lightning: 0, lightningColor: '#bfe9ff' },
  },
  dunes: {
    id: 'dunes',
    name: 'Dune Sea',
    blurb: 'A canyon shelf of banded sandstone opening onto a sea of wind-cut dunes.',
    env: { sky: 'dusk', timeOfDay: 17.9, sunAzimuthDeg: 250, fogDensity: 0.0013, fogColor: '#c9a27a', exposure: 1.08, weather: 'dust', weatherIntensity: 0.35, windDir: { x: 0.9, z: 0.4 }, windStrength: 0.5 },
    palette: { rock: '#8f4f2e', rockAlt: '#bd8556', soil: '#8c5a35', cover: '#ad7540', coverAlt: '#c99559', accent: '#63301f', glow: '#ffb35a', liquidShallow: '#d6ac74', liquidDeep: '#8a5a34', mist: '#e6c79d' },
    water: 'none', liquidDrop: 8.4, basinDepth: 6.4,
    props: [
      { id: 'mesa', glb: ['prop_dunes_mesa_rock', 'prop_dunes_mesa', 'prop_dunes_rock'], fallback: 'mesarock', variants: 3, count: 300, scale: [0.5, 2.8], range: [1, 520], maxSlope: 0.6, cluster: 0.7, sink: 0.2, align: 0.15 },
      { id: 'ribs', glb: ['prop_dunes_rib_bone_arch', 'prop_dunes_rib_arch', 'prop_dunes_bone_arch'], fallback: 'ribarch', variants: 1, count: 8, scale: [0.9, 1.8], range: [14, 230], maxSlope: 0.2, cluster: 0.3, sink: 0.08 },
      { id: 'coral', glb: ['prop_dunes_dry_coral_tree', 'prop_dunes_coral_tree', 'prop_dunes_coral'], fallback: 'coraltree', variants: 2, count: 190, scale: [0.7, 1.8], range: [4, 300], maxSlope: 0.28, cluster: 0.8, sink: 0.04, sway: 0.08 },
      { id: 'pillar', glb: ['prop_dunes_wind_carved_pillar', 'prop_dunes_wind_pillar', 'prop_dunes_pillar'], fallback: 'windpillar', variants: 2, count: 60, scale: [0.8, 2.4], range: [10, 420], maxSlope: 0.3, cluster: 0.7, sink: 0.08 },
      ...SHARED_PROPS,
    ],
    cover: [
      { kind: 'tuft', count: 42000, radius: 170, color: '#7a6a3a', colorTip: '#d8c486', height: [0.3, 0.8], maxSlope: 0.3, cluster: 0.9 },
      { kind: 'pebble', count: 9000, radius: 160, color: '#9a6a48', colorTip: '#c99a6e', height: [0.1, 0.55], maxSlope: 0.85, cluster: 0.8 },
      { kind: 'shard', count: 5000, radius: 150, color: '#8c5232', colorTip: '#d9a877', height: [0.2, 0.7], maxSlope: 0.7, cluster: 0.9 },
    ],
    life: { motes: 'sand', moteColor: '#f1d3a0', moteCount: 3000, fogBanks: 0.55, fogColor: '#e8c9a0', devils: 4, lightning: 0.3, lightningColor: '#ffd9a8' },
  },
  caldera: {
    id: 'caldera',
    name: 'Caldera Forge',
    blurb: 'Black basalt plates over rivers of living lava inside a broken caldera rim.',
    env: { sky: 'ashfall', timeOfDay: 17.1, sunAzimuthDeg: 140, fogDensity: 0.0006, fogColor: '#3a1c16', exposure: 1.1, weather: 'embers', weatherIntensity: 0.6, windDir: { x: 0.5, z: -0.85 }, windStrength: 0.3 },
    palette: { rock: '#1d1c1f', rockAlt: '#2e2a29', soil: '#39302c', cover: '#393538', coverAlt: '#232024', accent: '#5a2214', glow: '#ff5a10', liquidShallow: '#ff9a2a', liquidDeep: '#c41e00', mist: '#6a4034' },
    water: 'lava', liquidDrop: 7.9, basinDepth: 6.2,
    props: [
      { id: 'columns', glb: ['prop_caldera_basalt_column_cluster', 'prop_caldera_basalt_columns', 'prop_caldera_basalt_column', 'prop_caldera_columns', 'prop_caldera_basalt'], fallback: 'basalt', variants: 3, count: 520, scale: [0.5, 2.4], range: [1, 480], maxSlope: 0.6, cluster: 0.8, sink: 0.18, align: 0.1 },
      { id: 'vent', glb: ['prop_caldera_lava_vent', 'prop_caldera_vent'], fallback: 'lavavent', variants: 1, count: 30, scale: [0.8, 1.9], range: [8, 280], maxSlope: 0.25, cluster: 0.4, sink: 0.06, shore: 'avoid' },
      { id: 'slag', glb: ['prop_caldera_slag_heap', 'prop_caldera_slag'], fallback: 'slag', variants: 2, count: 200, scale: [0.6, 2.2], range: [0, 420], maxSlope: 0.5, cluster: 0.6, sink: 0.2, align: 0.6 },
      { id: 'shard', glb: ['prop_caldera_obsidian_shard', 'prop_caldera_obsidian', 'prop_caldera_shard'], fallback: 'obsidian', variants: 2, count: 380, scale: [0.5, 2.2], range: [1, 400], maxSlope: 0.6, cluster: 0.85, sink: 0.1, align: 0.2 },
      ...SHARED_PROPS,
    ],
    cover: [
      { kind: 'pebble', count: 30000, radius: 170, color: '#222023', colorTip: '#3b3634', height: [0.12, 0.6], maxSlope: 0.85, cluster: 0.7 },
      { kind: 'tuft', count: 12000, radius: 150, color: '#1c1614', colorTip: '#ff7a2a', height: [0.25, 0.7], maxSlope: 0.3, cluster: 0.92, glow: 1.6 },
      { kind: 'shard', count: 9000, radius: 150, color: '#121116', colorTip: '#4a3a6a', height: [0.2, 0.8], maxSlope: 0.6, cluster: 0.9 },
    ],
    life: { motes: 'embers', moteColor: '#ff8a30', moteCount: 3200, fogBanks: 0.6, fogColor: '#7a4a3a', devils: 0, lightning: 0.6, lightningColor: '#ffb0d8' },
  },
  orbital: {
    id: 'orbital',
    name: 'Orbital Hearth',
    blurb: 'A station keel hung over a planet limb, flanked by solar wings and a slow drift of asteroids.',
    env: { sky: 'space', timeOfDay: 16.3, sunAzimuthDeg: 322, fogDensity: 0.0004, fogColor: '#05070c', exposure: 1.05, weather: 'none', weatherIntensity: 0, windDir: { x: 1, z: 0 }, windStrength: 0 },
    palette: { rock: '#5d5852', rockAlt: '#383532', soil: '#4a4744', cover: '#77726c', coverAlt: '#2c2a29', accent: '#b8793a', glow: '#7fe9ff', liquidShallow: '#3f8fd0', liquidDeep: '#061a3a', mist: '#6fa8ff' },
    water: 'none', liquidDrop: 0, basinDepth: 9,
    props: [
      { id: 'solar', glb: ['prop_orbital_solar_array', 'prop_orbital_solar'], fallback: 'solar', variants: 1, count: 6, scale: [1, 1], range: [0, 0], maxSlope: 1, cluster: 0 },
      { id: 'hull', glb: ['prop_orbital_hull_module', 'prop_orbital_hull'], fallback: 'hull', variants: 2, count: 8, scale: [1, 1], range: [0, 0], maxSlope: 1, cluster: 0 },
      { id: 'boom', glb: ['prop_orbital_antenna_boom', 'prop_orbital_antenna', 'prop_orbital_boom'], fallback: 'boom', variants: 1, count: 5, scale: [1, 1], range: [0, 0], maxSlope: 1, cluster: 0 },
      { id: 'asteroid', glb: ['prop_orbital_asteroid'], fallback: 'asteroid', variants: 3, count: 260, scale: [0.6, 9], range: [0, 0], maxSlope: 1, cluster: 0 },
      { id: 'clamp', glb: ['prop_orbital_docking_clamp', 'prop_orbital_clamp'], fallback: 'clamp', variants: 1, count: 6, scale: [1, 1], range: [0, 0], maxSlope: 1, cluster: 0 },
    ],
    cover: [],
    life: { motes: 'dust', moteColor: '#cfe4ff', moteCount: 1800, fogBanks: 0, fogColor: '#000000', devils: 0, lightning: 0, lightningColor: '#ffffff' },
  },
};
