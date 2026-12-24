/** Battle feedback and interaction visuals (see README.md). */
import { compileForScene } from '../../render';
import type { SimEvent } from '../../sim';
import type { FrameInfo, InteractionState, ViewContext, ViewSystem } from '../types';
import { Economy } from './economy';
import { EnemyFx } from './enemyFx';
import { EnemyGlow } from './enemyGlow';
import { Interaction } from './interaction';
import { Schedule, ViewCull, type FeedbackPart } from './shared';
import { Stakes } from './stakes';
import { StateMarks } from './stateMarks';
import { WorldFx } from './worldFx';

export interface FeedbackApi {
  /** What the pointer is doing; the same object may be passed every frame. */
  setInteraction(state: InteractionState): void;
}

export function createFeedbackSystem(ctx: ViewContext): ViewSystem & FeedbackApi {
  const later = new Schedule();
  /** Beats that belong to a running vfx effect: they keep its pace at any game speed and in the slow motion of an ending. */
  const gameLater = new Schedule();
  const cull = new ViewCull(ctx);
  const world = new WorldFx(ctx, later);
  const stakes = new Stakes(ctx, world, later);
  const enemies = new EnemyFx(ctx, cull, later, gameLater);
  const economy = new Economy(ctx, cull, world, later);
  const interaction = new Interaction(ctx);
  const parts: FeedbackPart[] = [enemies, world, economy, stakes, new EnemyGlow(ctx), new StateMarks(ctx)];

  return {
    async init() {
      world.init();
      stakes.init();
      interaction.init();
      await compileForScene(ctx.engine, ctx.root);
    },
    setInteraction: (s) => interaction.set(s),
    onEvents(events: readonly SimEvent[], frame: FrameInfo) {
      cull.update();
      for (const e of events) for (const p of parts) p.onEvent?.(e, frame);
    },
    update(frame: FrameInfo) {
      cull.update();
      if (!frame.paused) later.update(frame.dt);
      gameLater.update(frame.gameDt);
      for (const p of parts) p.update(frame);
      interaction.update(frame);
    },
    resync() {
      later.clear();
      gameLater.clear();
      for (const p of parts) p.resync();
      interaction.resync();
    },
    dispose() {
      later.clear();
      gameLater.clear();
      for (const p of parts) p.dispose();
      interaction.dispose();
    },
  };
}
