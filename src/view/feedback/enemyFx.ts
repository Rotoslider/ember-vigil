/** Everything the battle does TO the Chorus: spawns, hits, shields, deaths, pulses, burrowing, boss phases, footsteps. */
import * as THREE from 'three';
import type { SfxLoopHandle } from '../../core/engine';
import type { DamageType, EnemySize } from '../../core/types';
import { clamp, clamp01 } from '../../core/util';
import { ENEMIES } from '../../data';
import type { EnemyState, HitRecord, SimEvent, SimEventOf } from '../../sim';
import { FX_RADIUS } from '../../vfx';
import type { FrameInfo, ViewContext } from '../types';
import { Budget, Cooldowns, impactScale } from './budget';
import { COLOR, shakeAt, type FeedbackPart, type Schedule, type ViewCull } from './shared';

const IMPACT: Record<DamageType, string> = {
  kinetic: 'impact_kinetic', thermal: 'impact_thermal', energy: 'impact_energy',
  explosive: 'impact_thermal', electric: 'impact_electric', seismic: 'impact_kinetic',
};
const HIT_SFX: Partial<Record<DamageType, string>> = { kinetic: 'hit_kinetic', explosive: 'hit_kinetic', energy: 'hit_energy', electric: 'hit_energy' };

interface DeathLook { fx: string; sfx: string; impulse: number; shake: number; scorch: number; splat: number }
const DEATH: Record<EnemySize, DeathLook> = {
  small: { fx: 'enemy_death_small', sfx: 'death_small', impulse: 3, shake: 0, scorch: 0.9, splat: 0 },
  medium: { fx: 'enemy_death_medium', sfx: 'death_medium', impulse: 5, shake: 0.03, scorch: 1.5, splat: 0 },
  large: { fx: 'enemy_death_large', sfx: 'death_large', impulse: 8, shake: 0.16, scorch: 2.6, splat: 3 },
  huge: { fx: 'enemy_death_large', sfx: 'death_large', impulse: 13, shake: 0.38, scorch: 4, splat: 5 },
  boss: { fx: 'enemy_death_boss', sfx: 'death_boss', impulse: 24, shake: 0.5, scorch: 6, splat: 0 },
};

/** Footfall stream the enemy system offers next to its EnemyQuery (strength 0–1, 1 = the Cantor). */
interface FootfallSource { onFootfall?(cb: (e: Readonly<{ id: number; x: number; y: number; z: number; strength: number }>) => void): () => void }

/** Fallback when no footfall stream exists: stride length (m) and strength. */
const HEAVY: Partial<Record<string, { stride: number; strength: number }>> = {
  husk: { stride: 3.2, strength: 0.2 },
  brood: { stride: 3, strength: 0.2 },
  crusher: { stride: 3.6, strength: 0.6 },
  cantor: { stride: 4.4, strength: 1 },
};

const MAX_VOICES = 20;
const VOICE_CAPS = { skitter_steps: 7, wing_loop: 6, burrow_loop: 4, chorus_chant: 2 } as const;
type VoiceId = keyof typeof VOICE_CAPS;
interface EnemyVoice { enemyId: number; id: VoiceId; loop: SfxLoopHandle }

function voiceFor(e: EnemyState): VoiceId | null {
  if (e.burrowed) return 'burrow_loop';
  if (e.kind === 'cantor' || e.kind === 'seraph') return 'chorus_chant';
  if (e.flying) return 'wing_loop';
  if (ENEMIES[e.kind].size === 'small') return 'skitter_steps';
  return null;
}

export class EnemyFx implements FeedbackPart {
  private readonly spawnBudget = new Budget(12, 14);
  private readonly hitBudget = new Budget(70, 45);
  private readonly hitSound = new Budget(16, 8);
  private readonly deathBudget = new Budget(26, 34);
  private readonly smallDeaths = new Budget(40, 40);
  private readonly pulseBudget = new Budget(8, 10);
  private readonly stepBudget = new Budget(14, 10);
  private readonly stepCd = new Cooldowns();
  private readonly offFootfall: (() => void) | null;
  private readonly numberBudget = new Budget(30, 24);
  private readonly hitCd = new Cooldowns();
  private readonly healCd = new Cooldowns();
  private readonly strideAt = new Map<number, { x: number; z: number }>();
  private readonly voices: EnemyVoice[] = [];
  private readonly byId = new Map<number, EnemyState>();
  private voiceT = 0;
  private strideSweep = 6;
  private trailCursor = 0;
  private dirtyIndex = true;
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(private readonly ctx: ViewContext, private readonly cull: ViewCull, private readonly later: Schedule, private readonly gameLater: Schedule) {
    const src = ctx.query.enemies as FootfallSource;
    this.offFootfall = src.onFootfall?.((e) => this.step(e.id, e.x, e.y, e.z, e.strength)) ?? null;
  }

  onEvent(e: SimEvent): void {
    switch (e.type) {
      case 'enemySpawn': return this.spawn(e);
      case 'enemyHit': return this.hits(e.hits);
      case 'enemyDeath': return this.death(e);
      case 'enemyExit': return this.exit(e);
      case 'shieldBreak': return this.shieldBreak(e);
      case 'cloakReveal': return this.cloak(e);
      case 'burrowDive': return this.burrow(e, false);
      case 'burrowEmerge': return this.burrow(e, true);
      case 'bossPhase': return this.bossPhase(e);
      case 'jamPulse': return this.jamPulse(e);
      case 'heal': return this.heal(e);
      default:
    }
  }

  private spawn(e: SimEventOf<'enemySpawn'>): void {
    const { vfx, audio } = this.ctx;
    const def = ENEMIES[e.kind];
    const boss = def.size === 'boss';
    if (boss) {
      vfx.burst('enemy_spawn', e, { scale: 3.4 });
      vfx.shockwave(e, 16, { color: COLOR.magenta, duration: 1.1, distortion: 1.6 });
      audio.sfx('boss_roar', { pos: e });
      this.ctx.engine.postfx.pulse(0.6);
      this.ctx.engine.postfx.flash('#ff4fd8', 0.12, 0.5);
      shakeAt(this.ctx, e.x, e.z, 0.6);
      this.ctx.world.impulse(e, 20, 1.3);
      return;
    }
    if (!this.spawnBudget.take() || !this.cull.visible(e.x, e.y, e.z)) return;
    const scale = clamp(def.radius / 0.9, 0.55, 2.2) * (e.cause === 'brood' ? 0.6 : 1);
    vfx.burst('enemy_spawn', e, { scale, color: e.elite ? COLOR.gold : undefined });
    audio.sfx('spawn', { pos: e, gain: 0.6 + 0.25 * scale, pitch: clamp(1.25 - scale * 0.2, 0.7, 1.2) });
  }

  private hits(hits: readonly HitRecord[]): void {
    const { vfx, audio, query, settings } = this.ctx;
    const n = hits.length;
    // Start anywhere in the list so a spent budget does not always starve the same units.
    const start = n > 1 ? Math.floor(Math.random() * n) : 0;
    for (let k = 0; k < n; k++) {
      const h = hits[(start + k) % n];
      if (h.amount + h.shield <= 0) continue;
      const total = h.amount + h.shield;
      const heavy = total > 90;
      if (settings.showDamageNumbers && total >= 1 && this.numberBudget.take() && this.cull.visible(h.x, h.y, h.z)) {
        this.p.set(h.x + (Math.random() - 0.5) * 0.8, h.y + 2, h.z);
        vfx.text(String(Math.round(total)), this.p, { color: h.shield > h.amount ? '#9fd8ff' : heavy ? COLOR.amber : '#ffffff', size: heavy ? 0.85 : 0.6 });
      }
      if (!this.hitCd.take(h.id, heavy ? 0.06 : 0.14)) continue;
      if (!this.cull.visible(h.x, h.y, h.z)) continue;
      if (!this.hitBudget.take()) break;
      if (!query.enemies.anchor(h.id, 'hit_center', this.p)) this.p.set(h.x, h.y + 0.8, h.z);
      const en = this.enemy(h.id);
      const r = en ? en.radius : 0.8;
      // Sparks fly off the side the camera can see.
      this.dir.copy(this.ctx.engine.camera.position).sub(this.p).normalize();
      this.dir.x += (Math.random() - 0.5) * 1.4;
      this.dir.y += Math.random() * 0.8;
      this.dir.z += (Math.random() - 0.5) * 1.4;
      this.dir.normalize();
      this.p.addScaledVector(this.dir, r * 0.6);
      if (h.shield > h.amount) {
        vfx.burst('shield_hit', this.p, { dir: this.dir, scale: clamp(0.5 + r * 0.55, 0.6, 1.8) });
        if (this.hitSound.take()) audio.sfx('hit_shield', { pos: this.p });
        continue;
      }
      const slug = heavy && h.damageType === 'kinetic';
      vfx.burst(slug ? 'rail_impact' : IMPACT[h.damageType], this.p, {
        dir: this.dir, scale: impactScale(h.amount) * (slug ? 0.55 : 1), color: h.damageType === 'seismic' ? COLOR.dust : undefined,
      });
      const s = HIT_SFX[h.damageType];
      if (s && this.hitSound.take()) audio.sfx(s, { pos: this.p, gain: heavy ? 1.2 : 0.8, pitch: clamp(1.1 - r * 0.12, 0.7, 1.1) });
    }
  }

  private death(e: SimEventOf<'enemyDeath'>): void {
    const { vfx, audio, world } = this.ctx;
    const def = ENEMIES[e.kind];
    const look = DEATH[def.size];
    this.strideAt.delete(e.id);
    this.p.set(e.x, e.y + def.radius * 0.7, e.z);
    const seen = this.cull.visible(e.x, e.y, e.z, 8);
    const big = def.size === 'large' || def.size === 'huge' || def.size === 'boss';
    audio.sfx(look.sfx, { pos: this.p, pitch: def.size === 'huge' ? 0.78 : 1 });
    if (seen) {
      if (big || this.deathBudget.take()) {
        const nominal = FX_RADIUS[look.fx] || 1;
        const scale = def.size === 'boss' ? 1 : clamp((def.radius * 1.25) / nominal, 0.75, 1.7);
        vfx.burst(look.fx, this.p, { scale, color: e.elite ? COLOR.gold : undefined });
      } else if (this.smallDeaths.take()) {
        vfx.burst('impact_energy', this.p, { scale: 1.3, color: COLOR.magenta });
      }
      if (e.elite) vfx.shockwave(this.p, 5, { color: COLOR.gold, duration: 0.5, distortion: 0.7 });
    }
    if (!e.flying) {
      this.q.set(e.x, e.y, e.z);
      if (e.damageType === 'explosive' || e.damageType === 'thermal') {
        if (big || this.pulseBudget.take(0.5)) world.scorch(this.q, look.scorch, big ? 0.9 : 0.5);
      }
      if (look.splat > 0 && this.pulseBudget.take(0.5)) {
        this.q.y += 0.04;
        vfx.decal('creep', this.q, look.splat, { life: 9, color: '#b03aa0' });
      }
    }
    world.impulse(e, look.impulse, clamp(look.impulse / 10, 0.3, 1.6));
    if (look.shake > 0) shakeAt(this.ctx, e.x, e.z, look.shake);
    if (def.size === 'huge') this.ctx.engine.postfx.pulse(0.3);
    if (def.size === 'boss') {
      // The vfx detonates 1.15 s in, in game time like every effect: hit the camera and the trees again with it.
      const at = this.p.clone();
      this.gameLater.after(1.15, () => {
        shakeAt(this.ctx, at.x, at.z, 0.9);
        world.impulse(at, 34, 1.8);
        world.scorch(at, 7, 1);
        audio.sfx('explosion_large', { pos: at, pitch: 0.7 });
      });
    }
  }

  private exit(e: SimEventOf<'enemyExit'>): void {
    this.strideAt.delete(e.id);
    if (e.carrying > 0) return; // the stakes director owns that moment
    this.ctx.vfx.burst('enemy_spawn', e, { scale: 0.8, color: COLOR.violet });
    this.ctx.audio.sfx('spawn', { pos: e, pitch: 0.7, gain: 0.5 });
  }

  private shieldBreak(e: SimEventOf<'shieldBreak'>): void {
    if (e.cause !== 'damage' || !this.cull.visible(e.x, e.y, e.z) || !this.pulseBudget.take()) return;
    const r = this.enemy(e.id)?.radius ?? 1;
    if (!this.ctx.query.enemies.anchor(e.id, 'hit_center', this.p)) this.p.set(e.x, e.y + r, e.z);
    this.ctx.vfx.burst('shield_break', this.p, { scale: clamp((r * 1.7) / 2.5, 0.5, 2) });
    this.ctx.audio.sfx('shield_break', { pos: this.p, pitch: clamp(1.15 - r * 0.12, 0.7, 1.15) });
    if (r > 1.6) shakeAt(this.ctx, e.x, e.z, 0.12);
  }

  private cloak(e: SimEventOf<'cloakReveal'>): void {
    if (!this.pulseBudget.take() || !this.cull.visible(e.x, e.y, e.z)) return;
    this.p.set(e.x, e.y + 0.8, e.z);
    this.ctx.vfx.burst('cloak_shimmer', this.p, { scale: e.revealed ? 1.3 : 0.9 });
    if (e.revealed) this.ctx.vfx.shockwave(e, 3, { color: COLOR.violet, duration: 0.45, distortion: 0.8 });
    this.ctx.audio.sfx('cloak', { pos: this.p, pitch: e.revealed ? 1.15 : 0.9 });
  }

  private burrow(e: { id: number; x: number; y: number; z: number }, emerge: boolean): void {
    this.p.set(e.x, this.ctx.world.heightAt(e.x, e.z), e.z);
    this.ctx.vfx.burst('burrow_emerge', this.p, { scale: emerge ? 1.1 : 0.65 });
    this.ctx.audio.sfx('burrow_emerge', { pos: this.p, gain: emerge ? 1 : 0.6, pitch: emerge ? 1 : 0.8 });
    this.ctx.world.impulse(this.p, emerge ? 9 : 5, emerge ? 1 : 0.5);
    this.q.copy(this.p);
    this.q.y += 0.03;
    this.ctx.vfx.decal('crater', this.q, emerge ? 4.6 : 3.2, { life: 40 });
    shakeAt(this.ctx, e.x, e.z, emerge ? 0.3 : 0.12);
  }

  private bossPhase(e: SimEventOf<'bossPhase'>): void {
    const { vfx, audio, engine, world } = this.ctx;
    this.p.set(e.x, e.y, e.z);
    const at = this.p.clone();
    engine.postfx.flash('#ff3fcf', 0.22, 0.6);
    engine.postfx.pulse(1);
    shakeAt(this.ctx, e.x, e.z, 0.85);
    audio.sfx('boss_roar', { pos: at, pitch: 1 - 0.06 * e.phase });
    audio.sfx('quake_slam', { pos: at, pitch: 0.6, gain: 1.2 });
    vfx.burst('shield_break', at, { scale: 2, color: COLOR.magenta });
    for (let i = 0; i < 3; i++) {
      this.later.after(i * 0.22, () => {
        vfx.shockwave(at, 12 + i * 9, { color: i === 1 ? '#ffffff' : COLOR.magenta, duration: 0.9 + i * 0.2, distortion: 1.6 });
        world.impulse(at, 14 + i * 8, 1.2);
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random();
      this.q.set(e.x + Math.cos(a) * 9, e.y, e.z + Math.sin(a) * 9);
      this.dir.set(e.x, e.y + 3.5, e.z);
      vfx.lightning(this.dir, this.q, { color: COLOR.magenta, width: 0.2, duration: 0.5 });
    }
  }

  private jamPulse(e: SimEventOf<'jamPulse'>): void {
    const { vfx, audio, query } = this.ctx;
    if (!query.enemies.anchor(e.id, 'fx_main', this.p)) this.p.set(e.x, e.y + 1.4, e.z);
    vfx.burst('jam_pulse', this.p, { scale: e.radius / 7 });
    audio.sfx('jam_pulse', { pos: this.p });
    for (let i = 0; i < e.towerIds.length && i < 8; i++) {
      if (query.towers.anchor(e.towerIds[i], 'fx_main', this.q)) vfx.lightning(this.p, this.q, { color: COLOR.jam, width: 0.13, duration: 0.4, branches: 2 });
    }
    shakeAt(this.ctx, e.x, e.z, 0.12);
  }

  private heal(e: SimEventOf<'heal'>): void {
    if (e.targets < 1 || !this.healCd.take(e.id, 0.9) || !this.cull.visible(e.x, e.y, e.z) || !this.pulseBudget.take()) return;
    if (!this.ctx.query.enemies.anchor(e.id, 'fx_main', this.p)) this.p.set(e.x, e.y + 1, e.z);
    this.ctx.vfx.burst('heal_pulse', this.p, { scale: e.radius / 5 });
    this.ctx.audio.sfx('heal_pulse', { pos: this.p, gain: 0.8 });
  }

  update(f: FrameInfo): void {
    this.dirtyIndex = true;
    this.spawnBudget.update(f.dt);
    this.hitBudget.update(f.dt);
    this.hitSound.update(f.dt);
    this.deathBudget.update(f.dt);
    this.smallDeaths.update(f.dt);
    this.pulseBudget.update(f.dt);
    this.numberBudget.update(f.dt);
    this.hitCd.update(f.dt);
    this.healCd.update(f.dt);
    this.stepCd.update(f.dt);
    this.stepBudget.update(f.dt);
    if (f.gameDt > 0) {
      this.trails();
      if (!this.offFootfall) this.footsteps(f);
    }
    this.updateVoices(f);
  }

  /** Lazily built id → enemy index, valid until the next update. */
  private enemy(id: number): EnemyState | undefined {
    if (this.dirtyIndex) {
      this.dirtyIndex = false;
      this.byId.clear();
      for (const e of this.ctx.sim.state.enemies) this.byId.set(e.id, e);
    }
    return this.byId.get(id);
  }

  /** Tracks pressed into snow / sand by heavy units; a few stamps per frame, round robin. */
  private trails(): void {
    const list = this.ctx.sim.state.enemies;
    if (list.length === 0) return;
    let stamps = 0;
    for (let k = 0; k < 40 && k < list.length && stamps < 10; k++) {
      this.trailCursor = (this.trailCursor + 1) % list.length;
      const e = list[this.trailCursor];
      if (e.flying || e.radius < 1.1 || e.speedFactor <= 0.05) continue;
      this.ctx.world.trail(e, e.radius * (e.burrowed ? 1.1 : 0.8));
      stamps++;
    }
  }

  /** Weight you can feel: a heavy foot lands with a thud, and huge units add dust and a tremor. */
  private step(id: number, x: number, y: number, z: number, strength: number): void {
    if (!this.stepCd.take(id, 0.11) || !this.stepBudget.take()) return;
    this.p.set(x, y, z);
    this.ctx.audio.sfx('heavy_step', { pos: this.p, gain: 0.45 + strength * 0.75, pitch: 1.2 - strength * 0.45 });
    if (strength < 0.35) return;
    shakeAt(this.ctx, x, z, strength * 0.09);
    if (!this.cull.visible(x, y, z)) return;
    this.ctx.vfx.shockwave(this.p, 1.4 + strength * 2.4, { color: '#8a6a86', duration: 0.4, distortion: strength * 0.7 });
    this.ctx.world.impulse(this.p, 3 + strength * 5, strength * 0.6);
  }

  /** Without a footfall stream: one step per stride travelled. */
  private footsteps(f: FrameInfo): void {
    const list = this.ctx.sim.state.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const h = HEAVY[e.kind];
      if (!h || e.burrowed) continue;
      const last = this.strideAt.get(e.id);
      if (!last) {
        this.strideAt.set(e.id, { x: e.x, z: e.z });
        continue;
      }
      if ((e.x - last.x) ** 2 + (e.z - last.z) ** 2 < h.stride * h.stride) continue;
      last.x = e.x;
      last.z = e.z;
      this.step(e.id, e.x, e.y, e.z, h.strength);
    }
    if ((this.strideSweep -= f.dt) <= 0) {
      this.strideSweep = 6;
      for (const id of this.strideAt.keys()) if (!this.enemy(id)) this.strideAt.delete(id);
    }
  }

  /** A handful of positional movement loops (claws, wings, tunnelling, the boss's chant) handed to the closest units. */
  private updateVoices(f: FrameInfo): void {
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i];
      const e = this.enemy(v.enemyId);
      if (!e || voiceFor(e) !== v.id) {
        v.loop.stop(0.25);
        this.voices.splice(i, 1);
        continue;
      }
      v.loop.setPosition(e);
      v.loop.setGain(f.paused ? 0 : clamp01(0.25 + e.speedFactor * 0.75));
    }
    if ((this.voiceT -= f.dt) > 0) return;
    this.voiceT = 0.3;
    if (this.voices.length >= MAX_VOICES) return;
    const t = this.ctx.engine.cameraRig.target;
    const list = this.ctx.sim.state.enemies;
    for (const id of Object.keys(VOICE_CAPS) as VoiceId[]) {
      let have = 0;
      for (const v of this.voices) if (v.id === id) have++;
      if (have >= VOICE_CAPS[id]) continue;
      let best: EnemyState | null = null;
      let bestD = Infinity;
      for (const e of list) {
        if (e.cloaked || voiceFor(e) !== id) continue;
        const d = (e.x - t.x) ** 2 + (e.z - t.z) ** 2;
        if (d >= bestD) continue;
        let taken = false;
        for (const v of this.voices) if (v.enemyId === e.id) taken = true;
        if (!taken) { best = e; bestD = d; }
      }
      if (best) this.voices.push({ enemyId: best.id, id, loop: this.ctx.audio.loop(id, { pos: best, gain: 0.6, pitch: 0.92 + Math.random() * 0.16 }) });
    }
  }

  resync(): void {
    for (const v of this.voices) v.loop.stop(0.1);
    this.voices.length = 0;
    this.strideAt.clear();
    this.hitCd.clear();
    this.healCd.clear();
    this.dirtyIndex = true;
  }
  dispose(): void {
    this.offFootfall?.();
    this.resync();
  }
}
