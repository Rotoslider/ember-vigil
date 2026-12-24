/**
 * Portrait — canvas-based generative avatars for the game's AIs, alive when idle and reacting to a
 * 0–1 voice level:
 *   VESTA  cyan iris/sigil · ROOK  amber stepped schematic · ATLAS  green cartographic globe ·
 *   CANTOR magenta choir of shards that multiplies as it speaks · system / warden  steel sigils
 *
 *   const { voiceLevel, hud } = useUiState();
 *   <Portrait who="vesta" level={voiceLevel} speaking={hud.value.speaking === 'vesta'} size={5} />
 *
 * `level` may be a signal: it is sampled every frame WITHOUT re-rendering the component.
 */
import type { ReadonlySignal } from '@preact/signals';
import type { CSSProperties, VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { cx } from '../lib/cx';
import { onFrame } from '../lib/hooks';
import { SPEAKERS } from '../theme/tokens';
import type { SpeakerId } from '../theme/tokens';
import type { PortraitPainter } from './portraits/common';
import { createVesta } from './portraits/vesta';
import { createRook } from './portraits/rook';
import { createAtlas } from './portraits/atlas';
import { createCantor } from './portraits/cantor';
import { createSystem, createWarden } from './portraits/system';
import './portrait.css';

const PAINTERS: Record<SpeakerId, () => PortraitPainter> = {
  vesta: createVesta,
  rook: createRook,
  atlas: createAtlas,
  cantor: createCantor,
  system: createSystem,
  warden: createWarden,
};

export interface PortraitProps {
  who: SpeakerId;
  /** Voice level 0–1: a number, or a signal sampled per frame (e.g. `state.voiceLevel`). */
  level?: number | ReadonlySignal<number>;
  /** Is this character the one speaking? When false the level is ignored (idle animation only). Default true. */
  speaking?: boolean;
  /** Edge length in rem (default 5). */
  size?: number;
  /** Chamfered frame with corner ticks (default true). */
  frame?: boolean;
  /** Name plate under the portrait. */
  label?: boolean;
  class?: string;
  style?: CSSProperties;
}

export function Portrait({ who, level, speaking = true, size = 5, frame = true, label, class: cls, style }: PortraitProps): VNode {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ level, speaking });
  live.current = { level, speaking };

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const painter = PAINTERS[who]();
    let px = 0;
    let lvl = 0;
    let energy = 0;
    let t = 0;
    const fit = (): void => {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const want = Math.max(32, Math.round(cv.clientWidth * dpr));
      if (want !== px) {
        px = want;
        cv.width = cv.height = px;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    const off = onFrame((dt) => {
      if (!cv.isConnected || px === 0) return;
      const src = live.current;
      const raw = src.speaking === false || src.level == null ? 0 : typeof src.level === 'number' ? src.level : src.level.peek();
      const target = raw > 0 ? Math.min(1, raw) : 0;
      lvl += (target - lvl) * (1 - Math.exp(-dt * (target > lvl ? 22 : 9)));
      energy += (target - energy) * (1 - Math.exp(-dt * (target > energy ? 5 : 1.3)));
      t += dt;
      ctx.setTransform(px / 2, 0, 0, px / 2, px / 2, px / 2);
      ctx.globalAlpha = 1;
      ctx.clearRect(-1, -1, 2, 2);
      painter.draw(ctx, { t, dt, level: lvl, energy, px });
    });
    return () => {
      off();
      ro.disconnect();
    };
  }, [who]);

  const meta = SPEAKERS[who];
  return (
    <figure
      class={cx('ev-portrait', `ev-tone-${meta.tone}`, frame && 'ev-portrait--framed', speaking && level != null && 'is-live', cls)}
      style={{ '--ps': `${size}rem`, ...(style as Record<string, string> | undefined) } as CSSProperties}
      aria-label={meta.name}
    >
      <div class={cx('ev-portrait__box', frame && 'ev-cb')}>
        <canvas ref={canvas} class="ev-portrait__canvas" />
        {frame && <i class="ev-portrait__ticks" />}
      </div>
      {label && (
        <figcaption class="ev-portrait__label">
          <span class="ev-portrait__name">{meta.name}</span>
          <span class="ev-portrait__role">{meta.role}</span>
        </figcaption>
      )}
    </figure>
  );
}
