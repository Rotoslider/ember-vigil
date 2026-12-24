/**
 * The EMBER VIGIL logotype. Hand-drawn stencil letterforms (no font): the G of VIGIL is the cage of
 * a Hearth and holds a burning Ember core, which lights the letters around it.
 *   <Logo width={34} />            width in rem; `ignite` plays the strike-up animation
 */
import type { CSSProperties, VNode } from 'preact';
import { cx, useUid } from '../../lib';
import './logo.css';

/** [advance width, path data]. Cap height 100, stroke 16. */
const E: [number, string] = [78, 'M78 8H22L8 22V78L22 92H78M27 50H66'];
const GLYPHS: Record<string, [number, string]> = {
  E,
  M: [92, 'M8 104V4L46 56 84 4V104'],
  B: [82, 'M8 92V8H60L74 22V37L61 50 74 63V78L60 92ZM27 50H61'],
  R: [82, 'M8 104V8H60L74 22V41L61 55H27M45 55 80 106'],
  V: [92, 'M6-6 46 95 86-6'],
  I: [16, 'M8-4V104'],
  G: [108, 'M100 24 84 8H27L8 27V73L27 92H81L100 73V50H84'],
  L: [74, 'M8-4V78L22 92H74'],
};
function word(text: string, width: number): { d: string; x: number; w: number }[] {
  const gl = [...text].map((c) => GLYPHS[c]);
  const gap = (width - gl.reduce((s, g) => s + g[0], 0)) / (gl.length - 1);
  let x = 0;
  return gl.map(([w, d]) => {
    const o = { d, x, w };
    x += w + gap;
    return o;
  });
}
const W = 520;
const EMBER = word('EMBER', W);
const VIGIL = word('VIGIL', W);
const ROW = 134;
const CX = VIGIL[2].x + 54;
const CY = ROW + 50;

export function EmberCore({ size = 6, class: cls, style }: { size?: number; class?: string; style?: Record<string, string> }): VNode {
  return (
    <span class={cx('ev-core', cls)} style={{ width: `${size}rem`, height: `${size}rem`, ...style } as CSSProperties} aria-hidden="true">
      <i class="ev-core__halo" /><i class="ev-core__sun" /><i class="ev-core__ring" /><i class="ev-core__ring ev-core__ring--b" />
    </span>
  );
}

export function Logo({ width = 34, ignite, class: cls }: { width?: number; ignite?: boolean; class?: string }): VNode {
  const id = useUid('lg');
  return (
    <div class={cx('ev-logotype', ignite && 'is-ignite', cls)} style={{ width: `${width}rem`, '--lw': `${width}rem` } as CSSProperties} role="img" aria-label="Ember Vigil">
      <i class="ev-logotype__glow" style={{ left: `${(CX / W) * 100}%`, top: `${(CY / (ROW + 100)) * 100}%` }} />
      <svg viewBox={`0 0 ${W} ${ROW + 100}`} overflow="visible" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}-e`} gradientUnits="userSpaceOnUse" cx={CX} cy={CY} r="330">
            <stop offset="0.2" stop-color="#fff4d2" /><stop offset="0.38" stop-color="#ffd06a" /><stop offset="0.62" stop-color="#ff8a2a" /><stop offset="1" stop-color="#d4400f" />
          </radialGradient>
          <radialGradient id={`${id}-v`} gradientUnits="userSpaceOnUse" cx={CX} cy={CY} r="250">
            <stop offset="0.12" stop-color="#ffd98f" /><stop offset="0.27" stop-color="#ffe9c9" /><stop offset="0.5" stop-color="#e8f1f6" /><stop offset="1" stop-color="#93a9ba" />
          </radialGradient>
          <linearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#5a0f00" stop-opacity="0.34" /><stop offset="0.55" stop-color="#5a0f00" stop-opacity="0.04" /><stop offset="1" stop-color="#fff" stop-opacity="0.12" />
          </linearGradient>
          <clipPath id={`${id}-c1`}><rect x="-4" y="0" width={W + 8} height="100" /></clipPath>
          <clipPath id={`${id}-c2`}><rect x="-4" y={ROW} width={W + 8} height="100" /></clipPath>
          <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="-4" y="0" width={W + 8} height={ROW + 100}>
            <g fill="none" stroke="#fff" stroke-width="16" stroke-miterlimit="8">
              {EMBER.map((g, i) => <path key={i} d={g.d} transform={`translate(${g.x} 0)`} />)}
            </g>
          </mask>
        </defs>
        <g clip-path={`url(#${id}-c1)`} fill="none" stroke={`url(#${id}-e)`} stroke-width="16" stroke-miterlimit="8">
          {EMBER.map((g, i) => <path key={i} class="ev-logotype__g" style={{ '--i': i } as CSSProperties} d={shift(g.d, g.x, 0)} />)}
        </g>
        <rect x="-4" y="0" width={W + 8} height="100" fill={`url(#${id}-s)`} mask={`url(#${id}-m)`} class="ev-logotype__sheen" />
        <g clip-path={`url(#${id}-c2)`} fill="none" stroke={`url(#${id}-v)`} stroke-width="16" stroke-miterlimit="8">
          {VIGIL.map((g, i) => <path key={i} class="ev-logotype__g" style={{ '--i': i + 4 } as CSSProperties} d={shift(g.d, g.x, ROW)} />)}
        </g>
        <g class="ev-logotype__rule" stroke="#ffb65a" stroke-width="1.5">
          <path d={`M0 ${ROW - 17}H${CX - 26}M${CX + 26} ${ROW - 17}H${W}`} opacity="0.55" />
          <path d={`M${CX - 7} ${ROW - 17}l7-7 7 7-7 7z`} fill="#ffcf7d" stroke="none" />
        </g>
      </svg>
      <EmberCore class="ev-logotype__core" size={width * 0.12} style={{ left: `${(CX / W) * 100}%`, top: `${(CY / (ROW + 100)) * 100}%` }} />
    </div>
  );
}

/** Translate absolute path data (so the shared user-space gradients line up across letters). */
function shift(d: string, dx: number, dy: number): string {
  let out = '';
  for (const seg of d.match(/[MLHVZ][^MLHVZ]*/g) ?? []) {
    const c = seg[0];
    const n = (seg.slice(1).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    out += c + n.map((v, i) => (c === 'H' ? v + dx : c === 'V' ? v + dy : i % 2 ? v + dy : v + dx).toFixed(1)).join(' ');
  }
  return out;
}
export const LOGO_CORE = { x: CX / W, y: CY / (ROW + 100) };
