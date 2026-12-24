/** The place itself: portals and Hearth breathing, vents, creep, storms, gusts and the biome's soundscape. */
import * as THREE from 'three';
import type { FxHandle, SfxLoopHandle } from '../../core/engine';
import type { BiomeId, EnvSettings } from '../../core/types';
import { CELL } from '../../core/types';
import { clamp01, damp } from '../../core/util';
import type { SimEvent } from '../../sim';
import type { FrameInfo, ViewContext } from '../types';
import { shakeAt, type FeedbackPart, type Schedule } from './shared';

/** Optional extras some implementations offer on top of the frozen contracts. */
interface WorldExtras { platform?: { fxAnchors?: { vents: THREE.Vector3[] } } }
interface EngineExtras { lightning?(strength?: number): void }

const AMBIENCE: Record<BiomeId, { id: string; gain: number }[]> = {
  verdant: [{ id: 'jungle_ambience', gain: 0.9 }, { id: 'wind_loop', gain: 0.3 }],
  glacier: [{ id: 'wind_loop', gain: 0.9 }],
  dunes: [{ id: 'wind_loop', gain: 0.75 }],
  caldera: [{ id: 'lava_loop', gain: 0.8 }, { id: 'wind_loop', gain: 0.3 }],
  orbital: [{ id: 'space_drone', gain: 0.8 }],
};
const MAX_VENTS = 6;

export class WorldFx implements FeedbackPart {
  private readonly loops: FxHandle[] = [];
  private readonly portals = new Map<string, { fx: FxHandle; pos: THREE.Vector3; surge: number }>();
  private hearth: FxHandle | null = null;
  private readonly ambience: { id: string; base: number; loop: SfxLoopHandle }[] = [];
  private rain: SfxLoopHandle | null = null;
  private env: EnvSettings;
  private envT = 0;
  private readonly creep = new Map<string, number>();
  private strikeIn = 6;
  private gustIn = 9;
  private gust = 0;
  private gustSpan = 0;
  private gustX = 0;
  private gustZ = 0;
  private gustStep = 0;
  private creakIn = 8;
  private power = 1;
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();

  constructor(private readonly ctx: ViewContext, private readonly later: Schedule) {
    this.env = ctx.engine.getEnvironment();
  }

  init(): void {
    const { vfx, world, audio, sim } = this.ctx;
    // Rings, splats, burns and bouncing sparks need to know where the deck is; past its edge they land on the terrain below.
    const w = world as typeof world & { platform?: { isOnPlatform?(x: number, z: number): boolean }; terrain?: { heightAt?(x: number, z: number): number } };
    const groundAt = (x: number, z: number): number => (w.platform?.isOnPlatform?.(x, z) === false ? w.terrain?.heightAt?.(x, z) : undefined) ?? world.heightAt(x, z);
    (vfx as { setGroundSampler?(fn: (x: number, z: number) => number): void }).setGroundSampler?.(groundAt);
    // the gates stand a little outside the deck: half a step inwards, or their ground glow lies on the terrain far below
    const inside = (a: THREE.Vector3, gate: { x: number; z: number } | undefined): THREE.Vector3 => {
      if (!gate) return a.clone();
      const dx = (gate.x + 0.5) * CELL - a.x, dz = (gate.z + 0.5) * CELL - a.z, l = Math.hypot(dx, dz) || 1;
      return new THREE.Vector3(a.x + (dx / l) * 0.5, a.y, a.z + (dz / l) * 0.5);
    };
    const { entrances, exits } = sim.options.map;
    for (const [id, a] of Object.entries(world.anchors.entrances)) {
      const pos = inside(a, entrances.find((g) => g.id === id));
      this.portals.set(id, { fx: vfx.loop('portal_idle', pos), pos, surge: 0 });
    }
    for (const [id, a] of Object.entries(world.anchors.exits)) {
      if (this.portals.has(id)) continue;
      const pos = inside(a, exits.find((g) => g.id === id));
      this.portals.set(id, { fx: vfx.loop('portal_idle', pos, { color: '#ff6a4a' }), pos, surge: 0 });
    }
    this.hearth = vfx.loop('hearth_idle', world.anchors.hearth);
    const vents = (world as WorldExtras).platform?.fxAnchors?.vents ?? [];
    const step = Math.max(1, Math.ceil(vents.length / MAX_VENTS));
    for (let i = 0; i < vents.length; i += step) {
      const l = vfx.loop('steam_vent', vents[i], { scale: 0.8 });
      l.setIntensity?.(0.45);
      this.loops.push(l);
    }
    for (const a of AMBIENCE[sim.options.map.biome]) this.ambience.push({ id: a.id, base: a.gain, loop: audio.loop(a.id, { gain: a.gain }) });
    this.growCreep();
  }

  /** The Hearth's flame and its glow follow the power level. */
  setPower(level: number): void {
    this.power = level;
  }

  /** The rift flares (wave start, boss arrival, a stolen core passing through). */
  surge(portalId: string, amount = 1): void {
    const p = this.portals.get(portalId);
    if (p) p.surge = Math.max(p.surge, amount);
  }
  portalPos(id: string): THREE.Vector3 | null {
    return this.portals.get(id)?.pos ?? null;
  }

  onEvent(e: SimEvent): void {
    if (e.type === 'waveStart') this.growCreep();
    else if (e.type === 'enemySpawn' && e.cause !== 'brood') this.surge(e.entrance, 0.6);
    else if (e.type === 'enemyExit') this.surge(e.exitId, e.carrying > 0 ? 1.6 : 0.6);
  }

  /** Creep spreads in coarse steps: each one lays permanent decals, so it must not run every frame. */
  private growCreep(): void {
    const { sim, world } = this.ctx;
    const w = sim.state.wave;
    if (w.index < 0) return;
    const amount = clamp01(0.12 + ((w.index + 1) / (w.total > 0 ? w.total : 25)) * 0.88);
    for (const e of sim.options.map.entrances) {
      const have = this.creep.get(e.id) ?? 0;
      if (amount - have < 0.09 && !(amount >= 1 && have < 1)) continue;
      this.creep.set(e.id, amount);
      world.setCreep(e.id, amount);
    }
  }

  update(f: FrameInfo): void {
    for (const p of this.portals.values()) {
      if (p.surge > 0.001) p.surge = damp(p.surge, 0, 1.4, f.dt);
      p.fx.setIntensity?.(0.35 + p.surge * 0.45);
    }
    this.hearth?.setIntensity?.(0.25 + 0.75 * this.power);
    if ((this.envT -= f.dt) <= 0) {
      this.envT = 1;
      this.env = this.ctx.engine.getEnvironment();
      this.weatherAudio();
    }
    if (f.paused) return;
    this.storm(f.dt);
    this.gusts(f.dt);
    if (this.ctx.sim.options.map.biome === 'glacier' && (this.creakIn -= f.dt) <= 0) {
      this.creakIn = 9 + Math.random() * 16;
      this.randomEdgePoint(this.p);
      this.ctx.audio.sfx('ice_creak', { pos: this.p, gain: 0.7 });
    }
  }

  private weatherAudio(): void {
    const raining = this.env.weather === 'rain' && this.env.weatherIntensity > 0.05;
    if (raining && !this.rain) this.rain = this.ctx.audio.loop('rain_loop', { gain: 0 });
    if (!raining && this.rain) {
      this.rain.stop(2);
      this.rain = null;
    }
    this.rain?.setGain(0.3 + 0.7 * this.env.weatherIntensity);
  }

  private stormLevel(): number {
    const e = this.env;
    if (e.sky === 'storm') return 0.5 + 0.5 * e.weatherIntensity;
    if (e.sky === 'ashfall') return 0.25 * e.weatherIntensity; // dirty lightning over the caldera
    return 0;
  }

  private storm(dt: number): void {
    const level = this.stormLevel();
    if (level <= 0.02) return;
    if ((this.strikeIn -= dt * level) > 0) return;
    this.strikeIn = 5 + Math.random() * 9;
    const { vfx, audio, world, engine } = this.ctx;
    this.randomEdgePoint(this.p);
    vfx.burst('lightning_strike', this.p, { scale: 1.2 });
    (engine as EngineExtras).lightning?.(0.8);
    world.scorch(this.p, 3, 0.8);
    world.impulse(this.p, 16, 1.2);
    shakeAt(this.ctx, this.p.x, this.p.z, 0.2);
    const at = this.p.clone();
    const d = at.distanceTo(engine.cameraRig.target);
    this.later.after(Math.min(1.2, d / 340 + 0.05), () => audio.sfx('storm_thunder', { pos: at, pitch: 0.9 + Math.random() * 0.2 }));
  }

  /** Somewhere on the natural ground just outside the deck. */
  private randomEdgePoint(out: THREE.Vector3): void {
    const m = this.ctx.sim.options.map;
    const w = m.width * CELL, h = m.height * CELL;
    for (let i = 0; i < 12; i++) {
      out.set(Math.random() * (w + 30) - 15, 0, Math.random() * (h + 30) - 15);
      const c = m.cells[Math.floor(out.z / CELL)]?.[Math.floor(out.x / CELL)] ?? '.';
      if (c === '.') break;
    }
    // Terrain height is not part of WorldApi; the natural ground lies a few metres under the lowest deck.
    const terrain = (this.ctx.world as { terrain?: { heightAt?(x: number, z: number): number } }).terrain;
    out.y = terrain?.heightAt?.(out.x, out.z) ?? this.ctx.world.heightAt(out.x, out.z) - 4;
  }

  /** A gust front rolls across the map: foliage bends in its path and the wind swells. */
  private gusts(dt: number): void {
    const wind = this.env.windStrength;
    if (this.gust > 0) {
      const wx = this.env.windDir.x, wz = this.env.windDir.z;
      const len = Math.hypot(wx, wz) || 1;
      this.gust -= dt;
      this.gustX += (wx / len) * dt * 26;
      this.gustZ += (wz / len) * dt * 26;
      if ((this.gustStep -= dt) <= 0) {
        this.gustStep = 0.35;
        this.q.set(this.gustX, 0, this.gustZ);
        this.ctx.world.impulse(this.q, 22, 0.35 + 0.5 * wind);
      }
      const swell = Math.sin(clamp01(this.gust / this.gustSpan) * Math.PI);
      for (const a of this.ambience) if (a.id === 'wind_loop') { a.loop.setGain(a.base * (1 + swell * 1.3)); a.loop.setPitch(1 + swell * 0.12); }
      return;
    }
    if (wind < 0.1 || (this.gustIn -= dt) > 0) return;
    this.gustIn = 10 + Math.random() * 16;
    const m = this.ctx.sim.options.map;
    const w = m.width * CELL, h = m.height * CELL;
    this.gust = this.gustSpan = 4 + Math.random() * 2;
    this.gustX = w / 2 - this.env.windDir.x * w * 0.6 + (Math.random() - 0.5) * w * 0.5;
    this.gustZ = h / 2 - this.env.windDir.z * h * 0.6 + (Math.random() - 0.5) * h * 0.5;
    this.gustStep = 0;
  }

  resync(): void {
    for (const p of this.portals.values()) p.surge = 0;
    this.growCreep();
  }
  dispose(): void {
    for (const p of this.portals.values()) p.fx.stop();
    this.portals.clear();
    this.hearth?.stop();
    this.hearth = null;
    for (const l of this.loops) l.stop();
    this.loops.length = 0;
    for (const a of this.ambience) a.loop.stop(0.6);
    this.ambience.length = 0;
    this.rain?.stop(0.6);
    this.rain = null;
  }
}
