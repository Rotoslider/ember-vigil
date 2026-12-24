/** Flux, waves and abilities: the small rewards and the big announcements. */
import * as THREE from 'three';
import type { SimEvent } from '../../sim';
import type { FrameInfo, ViewContext } from '../types';
import { Budget } from './budget';
import { COLOR, shakeAt, type FeedbackPart, type Schedule, type ViewCull } from './shared';
import type { WorldFx } from './worldFx';

/** Kills close together in space and time share one "+N" so late waves stay readable. */
interface Tally { x: number; y: number; z: number; sum: number; age: number; live: boolean }
const MERGE_RADIUS2 = 5 * 5;
const MERGE_TIME = 0.22;

export class Economy implements FeedbackPart {
  private readonly tallies: Tally[] = Array.from({ length: 24 }, () => ({ x: 0, y: 0, z: 0, sum: 0, age: 0, live: false }));
  private readonly textBudget = new Budget(14, 16);
  private readonly tick = new Budget(9, 6);
  private readonly ready: Record<string, boolean> = {};
  private readonly p = new THREE.Vector3();

  constructor(private readonly ctx: ViewContext, private readonly cull: ViewCull, private readonly world: WorldFx, private readonly later: Schedule) {
    this.resync();
  }

  onEvent(e: SimEvent): void {
    const { vfx, audio, world, engine, sim } = this.ctx;
    switch (e.type) {
      case 'fluxChanged':
        if (e.reason === 'bounty' && e.x !== undefined && e.z !== undefined) this.bounty(e.x, e.y ?? 0, e.z, e.delta);
        else if (e.reason === 'earlyCall' && e.delta > 0) this.hearthText(`+${Math.round(e.delta)}`, COLOR.cyan, 1.2);
        break;
      case 'waveStart': {
        audio.sfx('wave_horn');
        engine.postfx.pulse(0.25);
        const used = new Set<string>();
        for (const g of sim.getWavePlan(e.wave)?.groups ?? []) used.add(g.entrance);
        for (const id of used) {
          const at = this.world.portalPos(id);
          if (!at) continue;
          this.world.surge(id, 1.8);
          vfx.shockwave(at, 13, { color: COLOR.magenta, duration: 1, distortion: 1.4 });
          world.impulse(at, 16, 1);
          shakeAt(this.ctx, at.x, at.z, 0.18);
        }
        break;
      }
      case 'waveClear': {
        audio.sfx('wave_clear');
        const h = world.anchors.hearth.clone();
        const color = e.flawless ? COLOR.gold : COLOR.cyan;
        vfx.shockwave(h, 18, { color, duration: 1.2, distortion: 0.5 });
        this.later.after(0.18, () => vfx.shockwave(h, 34, { color, duration: 1.6, distortion: 0.3 }));
        if (e.bonus > 0) this.hearthText(`+${Math.round(e.bonus)}`, COLOR.gold, 1.5);
        break;
      }
      case 'interest':
        if (e.amount > 0) this.interest(e.amount);
        break;
      case 'abilityUsed':
        if (e.kind === 'recall_pulse') {
          // The actor system plays the pulse; here every loose core answers the call.
          for (const c of sim.state.cores) {
            if (c.state === 'home' || c.state === 'carried' || c.state === 'lost') continue;
            vfx.lightning(c, world.anchors.hearth, { color: COLOR.cyan, width: 0.1, branches: 1, duration: 0.45 });
          }
        }
        this.ready[e.kind] = false;
        break;
      case 'stratagem':
        if (e.phase !== 'end' && e.entrance) this.world.surge(e.entrance, 1.4);
        break;
      default:
    }
  }

  private bounty(x: number, y: number, z: number, n: number): void {
    let free: Tally | null = null;
    for (const t of this.tallies) {
      if (!t.live) {
        free ??= t;
        continue;
      }
      if ((t.x - x) ** 2 + (t.z - z) ** 2 < MERGE_RADIUS2) {
        t.sum += n;
        t.x += (x - t.x) * 0.4;
        t.z += (z - t.z) * 0.4;
        return;
      }
    }
    if (!free) return;
    free.live = true;
    free.age = 0;
    free.sum = n;
    free.x = x;
    free.y = y;
    free.z = z;
  }

  private hearthText(text: string, color: string, size: number): void {
    this.p.copy(this.ctx.world.anchors.hearth);
    this.p.y += 5.5;
    this.ctx.vfx.text(text, this.p, { color, size });
  }

  private interest(amount: number): void {
    const h = this.ctx.world.anchors.hearth;
    this.hearthText(`+${Math.max(1, Math.round(amount))}`, COLOR.amber, 0.8);
    this.ctx.audio.sfx('flux_tick', { gain: 0.6, pitch: 1.2 });
    for (let i = 0; i < 5; i++) {
      this.later.after(i * 0.07, () => {
        const a = Math.random() * Math.PI * 2;
        this.p.set(h.x + Math.cos(a) * 2.4, h.y + 1.5 + Math.random() * 2.5, h.z + Math.sin(a) * 2.4);
        this.ctx.vfx.burst('ember_spark', this.p, { color: COLOR.gold });
      });
    }
  }

  update(f: FrameInfo): void {
    this.textBudget.update(f.dt);
    this.tick.update(f.dt);
    for (const t of this.tallies) {
      if (!t.live || (t.age += f.dt) < MERGE_TIME) continue;
      t.live = false;
      if (this.tick.take()) this.ctx.audio.sfx('flux_tick', { gain: 0.5 });
      if (t.sum < 0.5 || !this.cull.visible(t.x, t.y, t.z) || !this.textBudget.take()) continue;
      this.p.set(t.x, t.y + 1.6, t.z);
      this.ctx.vfx.text(`+${Math.round(t.sum)}`, this.p, { color: COLOR.gold, size: Math.min(1.5, 0.75 + t.sum * 0.006) });
    }
    for (const a of this.ctx.sim.state.abilities) {
      if (!a.unlocked) continue;
      if (a.ready && this.ready[a.kind] === false) this.ctx.audio.sfx('ability_ready');
      this.ready[a.kind] = a.ready;
    }
  }

  resync(): void {
    for (const t of this.tallies) t.live = false;
    for (const a of this.ctx.sim.state.abilities) this.ready[a.kind] = a.ready;
  }
  dispose(): void {
    /* nothing owned */
  }
}
