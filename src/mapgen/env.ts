/**
 * Environment defaults per biome (several moods each, so two maps of one biome rarely look alike)
 * and air-lane planning.
 */
import type { AirLane, BiomeId, EnvSettings, MapPortal, SkyPreset, Vec2, WeatherKind } from '../core/types';
import type { Rng } from '../core/util';

interface Mood {
  label: string;
  sky: SkyPreset;
  time: [number, number];
  weather: WeatherKind[];
  intensity: [number, number];
  /** Density range; absent = the biome's own preset (caldera: anything on top of its ash turns the map milky). */
  fog?: [number, number];
  fogColors: string[];
  exposure: [number, number];
  wind: [number, number];
  weight: number;
}

const MOODS: Record<BiomeId, Mood[]> = {
  verdant: [
    { label: 'bright afternoon, drifting spores', sky: 'clear', time: [14, 17.5], weather: ['spores', 'none'], intensity: [0.2, 0.45], fog: [0.003, 0.005], fogColors: ['#a8c4b0', '#b6cfae'], exposure: [0.95, 1.1], wind: [0.15, 0.4], weight: 3 },
    { label: 'grey rain over the canopy', sky: 'overcast', time: [9, 15], weather: ['rain'], intensity: [0.4, 0.8], fog: [0.006, 0.01], fogColors: ['#8fa3a0', '#7f9690'], exposure: [0.9, 1.0], wind: [0.3, 0.6], weight: 2 },
    { label: 'gold dusk through the mist', sky: 'dusk', time: [18.2, 19.4], weather: ['spores', 'none'], intensity: [0.15, 0.4], fog: [0.006, 0.011], fogColors: ['#c9a27f', '#b89a86'], exposure: [0.95, 1.1], wind: [0.1, 0.3], weight: 2 },
    { label: 'thunderstorm front', sky: 'storm', time: [15, 19], weather: ['rain'], intensity: [0.7, 1], fog: [0.008, 0.013], fogColors: ['#5d6f72', '#52656c'], exposure: [0.85, 0.95], wind: [0.6, 0.95], weight: 1.5 },
    { label: 'glowing spore night', sky: 'night', time: [22, 26], weather: ['spores'], intensity: [0.4, 0.7], fog: [0.005, 0.009], fogColors: ['#22343a', '#1d2f3c'], exposure: [1.05, 1.25], wind: [0.1, 0.3], weight: 1.5 },
  ],
  glacier: [
    { label: 'aurora night, slow snow', sky: 'aurora', time: [20, 25], weather: ['snow'], intensity: [0.25, 0.55], fog: [0.004, 0.007], fogColors: ['#9fb4c8', '#8aa5c2'], exposure: [1.05, 1.25], wind: [0.15, 0.4], weight: 3 },
    { label: 'hard blue noon', sky: 'clear', time: [11, 14], weather: ['none', 'snow'], intensity: [0, 0.2], fog: [0.002, 0.004], fogColors: ['#c4d8ea', '#b7cfe6'], exposure: [0.9, 1.0], wind: [0.2, 0.45], weight: 2 },
    { label: 'whiteout blizzard', sky: 'overcast', time: [9, 16], weather: ['snow'], intensity: [0.75, 1], fog: [0.011, 0.017], fogColors: ['#c9d3dc', '#bcc8d4'], exposure: [0.95, 1.05], wind: [0.7, 1], weight: 1.5 },
    { label: 'rose dusk on the ice', sky: 'dusk', time: [17.5, 19], weather: ['snow', 'none'], intensity: [0.1, 0.35], fog: [0.004, 0.008], fogColors: ['#c6a9b8', '#b9a3bd'], exposure: [0.95, 1.1], wind: [0.2, 0.5], weight: 2 },
    { label: 'ice storm', sky: 'storm', time: [14, 20], weather: ['snow'], intensity: [0.6, 0.9], fog: [0.009, 0.014], fogColors: ['#7f93a8', '#73889f'], exposure: [0.9, 1.0], wind: [0.7, 1], weight: 1 },
  ],
  dunes: [
    { label: 'long dusk, dust in the air', sky: 'dusk', time: [17.8, 19.2], weather: ['dust'], intensity: [0.25, 0.5], fog: [0.005, 0.009], fogColors: ['#c9a27a', '#d1a06c'], exposure: [0.95, 1.1], wind: [0.3, 0.6], weight: 3 },
    { label: 'white-hot noon', sky: 'clear', time: [11.5, 14.5], weather: ['none', 'dust'], intensity: [0, 0.2], fog: [0.002, 0.004], fogColors: ['#e3cfa8', '#dcc69c'], exposure: [0.85, 0.95], wind: [0.15, 0.35], weight: 2 },
    { label: 'sandstorm wall', sky: 'storm', time: [13, 18], weather: ['dust'], intensity: [0.75, 1], fog: [0.012, 0.018], fogColors: ['#b98a55', '#a97c4c'], exposure: [0.9, 1.0], wind: [0.8, 1], weight: 1.5 },
    { label: 'cold desert night', sky: 'night', time: [22.5, 27], weather: ['none', 'dust'], intensity: [0, 0.25], fog: [0.003, 0.006], fogColors: ['#2c3148', '#262d44'], exposure: [1.1, 1.3], wind: [0.2, 0.45], weight: 2 },
    { label: 'hazy morning', sky: 'overcast', time: [7, 10], weather: ['dust'], intensity: [0.2, 0.45], fog: [0.007, 0.011], fogColors: ['#c8b79a', '#bfae94'], exposure: [0.95, 1.05], wind: [0.25, 0.5], weight: 1 },
  ],
  caldera: [
    { label: 'ashfall under a red sky', sky: 'ashfall', time: [12, 16], weather: ['ash', 'embers'], intensity: [0.4, 0.75], fogColors: ['#4a2a22', '#55302a'], exposure: [0.95, 1.1], wind: [0.2, 0.5], weight: 3 },
    { label: 'ember night', sky: 'night', time: [21.5, 27], weather: ['embers'], intensity: [0.45, 0.8], fogColors: ['#2b1614', '#31181a'], exposure: [1.1, 1.3], wind: [0.15, 0.4], weight: 2.5 },
    { label: 'eruption storm', sky: 'storm', time: [14, 20], weather: ['ash'], intensity: [0.7, 1], fogColors: ['#3b2a2c', '#40282a'], exposure: [0.9, 1.0], wind: [0.6, 0.95], weight: 1.5 },
    { label: 'sulphur dusk', sky: 'dusk', time: [17.5, 19.2], weather: ['embers', 'ash'], intensity: [0.25, 0.55], fogColors: ['#7a4a2c', '#86522e'], exposure: [0.95, 1.1], wind: [0.2, 0.5], weight: 2 },
    { label: 'a rare clear day over the rim', sky: 'clear', time: [10, 15], weather: ['embers', 'none'], intensity: [0.1, 0.3], fogColors: ['#8a6a5c', '#93705e'], exposure: [0.9, 1.0], wind: [0.2, 0.4], weight: 1 },
  ],
  orbital: [
    { label: 'hard sunlight, deep shadow', sky: 'space', time: [10, 14], weather: ['none'], intensity: [0, 0], fog: [0.0004, 0.0008], fogColors: ['#0b1220', '#0d1424'], exposure: [0.95, 1.1], wind: [0, 0.05], weight: 3 },
    { label: 'terminator line: low raking light', sky: 'space', time: [6.2, 7.5], weather: ['none'], intensity: [0, 0], fog: [0.0004, 0.0009], fogColors: ['#141024', '#170f22'], exposure: [1.0, 1.2], wind: [0, 0.05], weight: 2 },
    { label: 'night side, station lights only', sky: 'space', time: [23, 27], weather: ['none', 'embers'], intensity: [0, 0.25], fog: [0.0005, 0.001], fogColors: ['#060a14', '#080c18'], exposure: [1.15, 1.35], wind: [0, 0.05], weight: 2 },
    { label: 'debris drift', sky: 'space', time: [15, 18], weather: ['embers'], intensity: [0.2, 0.45], fog: [0.0006, 0.0012], fogColors: ['#100f1c', '#120e1a'], exposure: [1.0, 1.15], wind: [0.05, 0.15], weight: 1.5 },
  ],
};

const round = (v: number, step: number): number => Number((Math.round(v / step) * step).toFixed(4));

/** Names of the biome's moods (ATLAS picks one by name). */
export const moodNames = (biome: BiomeId): string[] => (MOODS[biome] ?? MOODS.verdant).map((m) => m.label);

/** The mood of a biome that comes closest to a plain word for the sky; undefined leaves it to the seed. */
export function moodFor(biome: BiomeId, sky: 'calm' | 'storm' | 'dusk' | 'night' | undefined): string | undefined {
  const moods = MOODS[biome] ?? MOODS.verdant;
  const words = { calm: /noon|afternoon|sunlight|clear day/, storm: /storm|blizzard|drift/, dusk: /dusk|terminator/, night: /night/ };
  return sky && moods.find((m) => words[sky].test(m.label))?.label;
}

/** An environment without a density leaves the fog to the biome preset. */
export type MapEnv = Omit<EnvSettings, 'fogDensity'> & Partial<Pick<EnvSettings, 'fogDensity'>>;

/** The environment of the biome, picked from its moods with the seed (or the named mood). */
export function pickEnv(biome: BiomeId, rng: Rng, moodName?: string): MapEnv & { mood: string } {
  const moods = MOODS[biome] ?? MOODS.verdant;
  let total = 0;
  for (const m of moods) total += m.weight;
  let r = rng.next() * total;
  let mood = moods[0];
  for (const m of moods) { r -= m.weight; if (r < 0) { mood = m; break; } }
  mood = moods.find((m) => m.label === moodName) ?? mood;
  const weather = rng.pick(mood.weather);
  const windAng = rng.range(0, Math.PI * 2);
  const timeOfDay = round(rng.range(mood.time[0], mood.time[1]) % 24, 0.1);
  const sunAzimuthDeg = Math.round(rng.range(0, 360));
  const haze = rng.next(); // always drawn, so a seed gives the same weather with or without fog
  const fog = mood.fog && round(mood.fog[0] + (mood.fog[1] - mood.fog[0]) * haze, 0.0001);
  return {
    mood: mood.label,
    sky: mood.sky,
    timeOfDay,
    sunAzimuthDeg,
    ...(fog === undefined ? {} : { fogDensity: fog }),
    fogColor: rng.pick(mood.fogColors),
    exposure: round(rng.range(mood.exposure[0], mood.exposure[1]), 0.01),
    weather,
    weatherIntensity: weather === 'none' ? 0 : round(Math.max(0.1, rng.range(mood.intensity[0], mood.intensity[1])), 0.01),
    windDir: { x: round(Math.cos(windAng), 0.01), z: round(Math.sin(windAng), 0.01) },
    windStrength: round(rng.range(mood.wind[0], mood.wind[1]), 0.01),
  };
}

/** Weather kinds that make sense in a biome (ATLAS requests are filtered through this). */
export const BIOME_WEATHER: Record<BiomeId, WeatherKind[]> = {
  verdant: ['none', 'rain', 'spores'],
  glacier: ['none', 'snow'],
  dunes: ['none', 'dust'],
  caldera: ['none', 'ash', 'embers'],
  orbital: ['none', 'embers'],
};

export const BIOME_SKIES: Record<BiomeId, SkyPreset[]> = {
  verdant: ['clear', 'overcast', 'storm', 'dusk', 'night', 'aurora'],
  glacier: ['clear', 'overcast', 'storm', 'dusk', 'night', 'aurora'],
  dunes: ['clear', 'overcast', 'storm', 'dusk', 'night'],
  caldera: ['ashfall', 'storm', 'dusk', 'night', 'clear', 'overcast'],
  orbital: ['space'],
};

// ───────────────────────────────────────────────────────────── air lanes
const half = (v: number): number => Math.round(v * 2) / 2;

/**
 * Air lanes: rim → (optional bend) → over the Hearth → rim. Flyers skip the maze, so lanes start
 * as far from the Hearth as the map allows and away from the ground gates, giving anti-air a fair
 * stretch of sky to work with. Points are in cell-index coordinates, inside [0, w−1] × [0, h−1].
 */
export function planAirLanes(
  w: number, h: number, hearth: Vec2, entrances: readonly MapPortal[], count: number, rng: Rng,
): AirLane[] {
  const centre: Vec2 = { x: hearth.x + 0.5, z: hearth.z + 0.5 };
  const rim: Vec2[] = [];
  const stepsX = 8;
  const stepsZ = 6;
  for (let k = 0; k <= stepsX; k++) {
    rim.push({ x: ((w - 1) * k) / stepsX, z: 0 }, { x: ((w - 1) * k) / stepsX, z: h - 1 });
  }
  for (let k = 1; k < stepsZ; k++) {
    rim.push({ x: 0, z: ((h - 1) * k) / stepsZ }, { x: w - 1, z: ((h - 1) * k) / stepsZ });
  }
  const lanes: AirLane[] = [];
  const starts: Vec2[] = [];
  const diag = Math.hypot(w, h);
  for (let n = 0; n < count; n++) {
    let best: Vec2 | null = null;
    let bestScore = -Infinity;
    for (const p of rim) {
      const dHearth = Math.hypot(p.x - centre.x, p.z - centre.z);
      let dGate = diag;
      for (const e of entrances) dGate = Math.min(dGate, Math.hypot(p.x - e.x, p.z - e.z));
      let dLane = diag;
      for (const s of starts) dLane = Math.min(dLane, Math.hypot(p.x - s.x, p.z - s.z));
      const score = dHearth + 0.5 * Math.min(dGate, 10) + 0.8 * Math.min(dLane, 16) + rng.next() * 5;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) break;
    const start = best;
    starts.push(start);
    // leave roughly straight on, never doubling back
    const inAng = Math.atan2(centre.z - start.z, centre.x - start.x);
    let end: Vec2 | null = null;
    let endScore = -Infinity;
    for (const p of rim) {
      const outAng = Math.atan2(p.z - centre.z, p.x - centre.x);
      let turn = Math.abs(outAng - inAng);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (turn > 1.25) continue;
      const score = Math.hypot(p.x - centre.x, p.z - centre.z) - turn * 4 + rng.next() * 4;
      if (score > endScore) { endScore = score; end = p; }
    }
    if (!end) end = { x: w - 1 - start.x, z: h - 1 - start.z };
    const points: Vec2[] = [{ x: half(start.x), z: half(start.z) }];
    const dIn = Math.hypot(centre.x - start.x, centre.z - start.z);
    if (dIn > 8 && rng.chance(0.7)) {
      // a bend on the way in so the approach is not a ruler line
      const t = rng.range(0.4, 0.6);
      const off = rng.range(2, 4.5) * (rng.chance(0.5) ? 1 : -1);
      const nx = -(centre.z - start.z) / dIn;
      const nz = (centre.x - start.x) / dIn;
      points.push({
        x: half(Math.min(w - 2, Math.max(1, start.x + (centre.x - start.x) * t + nx * off))),
        z: half(Math.min(h - 2, Math.max(1, start.z + (centre.z - start.z) * t + nz * off))),
      });
    }
    points.push({ x: centre.x, z: centre.z });
    points.push({ x: half(end.x), z: half(end.z) });
    lanes.push({ id: `air${n + 1}`, points });
  }
  return lanes;
}
