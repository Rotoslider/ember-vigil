/** Loading: the ground is surveyed as you wait. Contours are revealed by progress, ATLAS narrates. */
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { NumberTicker, Portrait, ProgressBar, TypeText } from '../components';
import { cx, onFrame, useBridge } from '../lib';
import { BIOME, biomeStyle, hashStr } from './parts';
import './loading.css';

/** Marching-squares contour segments of a random height field; [x0,y0,x1,y1,level,reveal 0–1]. */
function contours(seed: number, cols: number, rows: number): Float32Array {
  const bumps = Array.from({ length: 26 }, (_, i) => {
    const r = (k: number): number => { const v = Math.sin(seed * 0.0001 + i * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
    return { x: r(1) * cols, y: r(2) * rows, s: 3.5 + r(3) * 14, a: (r(4) - 0.35) * 1.5 };
  });
  const H = new Float32Array((cols + 1) * (rows + 1));
  for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
    let h = 0;
    for (const b of bumps) h += b.a * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (2 * b.s * b.s));
    H[y * (cols + 1) + x] = h;
  }
  const out: number[] = [];
  for (let l = -6; l <= 14; l++) {
    const iso = l * 0.13 + 0.03;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const a = H[y * (cols + 1) + x], b = H[y * (cols + 1) + x + 1], c = H[(y + 1) * (cols + 1) + x + 1], d = H[(y + 1) * (cols + 1) + x];
      const pts: number[] = [];
      if (a > iso !== b > iso) pts.push(x + (iso - a) / (b - a), y);
      if (b > iso !== c > iso) pts.push(x + 1, y + (iso - b) / (c - b));
      if (d > iso !== c > iso) pts.push(x + (iso - d) / (c - d), y + 1);
      if (a > iso !== d > iso) pts.push(x, y + (iso - a) / (d - a));
      const reveal = Math.hypot((x - cols * 0.62) / cols, ((y - rows * 0.45) / rows) * 0.62) / 0.72;
      for (let k = 0; k + 3 < pts.length; k += 4) out.push(pts[k], pts[k + 1], pts[k + 2], pts[k + 3], l, reveal);
    }
  }
  return new Float32Array(out);
}

function SurveyScope({ seed, progress, rgb }: { seed: number; progress: number; rgb: string }): VNode {
  const ref = useRef<HTMLCanvasElement>(null);
  const goal = useRef(progress);
  goal.current = progress;
  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    const COLS = 128, ROWS = 72;
    const seg = contours(seed, COLS, ROWS);
    let p = 0;
    let t = 0;
    let acc = 1;
    const off = onFrame((dt) => {
      t += dt;
      p += (goal.current - p) * Math.min(1, dt * 2.2);
      acc += dt;
      if (acc < 1 / 40) return;
      acc = 0;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const s = Math.max(w / COLS, h / ROWS);
      g.clearRect(0, 0, w, h);
      const front = 0.06 + p * 1.02 + Math.sin(t * 1.3) * 0.008;
      // three brightness bands keep this to a few stroke() calls
      for (let band = 0; band < 3; band++) {
        g.beginPath();
        for (let i = 0; i < seg.length; i += 6) {
          const d = front - seg[i + 5];
          if (d < 0) continue;
          const b = d < 0.035 ? 2 : seg[i + 4] % 4 === 0 ? 1 : 0;
          if (b !== band) continue;
          g.moveTo(seg[i] * s, seg[i + 1] * s);
          g.lineTo(seg[i + 2] * s, seg[i + 3] * s);
        }
        g.lineWidth = Math.max(1, (h / 1080) * [1.3, 2.2, 3][band]);
        g.strokeStyle = `rgba(${rgb},${[0.36, 0.7, 1][band]})`;
        g.stroke();
      }
    });
    return off;
  }, [seed, rgb]);
  return <canvas ref={ref} class="ev-load__scope" aria-hidden="true" />;
}

const hexRgb = (h: string): string => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',');

export function Loading(): VNode {
  const { state } = useBridge();
  const l = state.loading.value;
  const atlas = l.log.length > 0;
  // the tip may stay the same for a whole load; keep it mounted, animate only on change
  const [t0] = useState(() => l.title);
  const biome = l.biome;
  const rgb = biome ? hexRgb(BIOME[biome].base) : atlas ? '96,240,170' : '255,176,84';
  const from = Math.max(0, l.log.length - 6);
  return (
    <div class={cx('ev-load', atlas ? 'ev-tone-green is-atlas' : 'ev-tone-amber', biome && 'has-biome')} style={biome ? biomeStyle(biome) : undefined}>
      <SurveyScope seed={hashStr(t0)} progress={l.progress} rgb={rgb} />
      <i class="ev-load__shade" />
      {atlas && (
        <div class="ev-load__atlas">
          <Portrait who="atlas" size={10} level={state.voiceLevel} />
          <ol>
            {l.log.slice(from).map((line, i, a) => <li key={from + i} style={{ '--age': a.length - 1 - i }}>{i === a.length - 1 ? <TypeText text={line} cps={75} /> : line}</li>)}
          </ol>
        </div>
      )}
      <div class="ev-load__foot">
        <div class="ev-row ev-between ev-end">
          <div class="ev-col ev-gap-2">
            <span class="ev-load__sub">{biome && <b>{BIOME[biome].name}</b>}{l.subtitle}</span>
            <h1 key={l.title} class="ev-load__title">{l.title}</h1>
          </div>
          <b class="ev-load__pct"><NumberTicker value={Math.round(l.progress * 100)} /><small>%</small></b>
        </div>
        <ProgressBar value={l.progress} size="md" tone={atlas ? 'green' : 'amber'} />
        <p key={l.tip} class="ev-load__tip">{l.tip}</p>
      </div>
    </div>
  );
}
