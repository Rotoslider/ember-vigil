/** STUB — loading with ATLAS narration. */
import type { VNode } from 'preact';
import { Portrait, ProgressBar, TypeText } from '../components';
import { fmtPct, useBridge } from '../lib';

export function Loading(): VNode {
  const { state } = useBridge();
  const l = state.loading.value;
  const from = Math.max(0, l.log.length - 5);
  return (
    <div class="ev-loading ev-tone-green">
      <div class="ev-row ev-gap-5 ev-end">
        {l.log.length > 0 && <Portrait who="atlas" size={8} level={state.voiceLevel} />}
        <div class="ev-col ev-gap-1 ev-grow">
          {l.log.slice(from).map((line, i, a) => (
            <p key={from + i} class={`ev-t-mono ${i === a.length - 1 ? 'ev-t-hi' : 'ev-t-dim'}`}>{i === a.length - 1 ? <TypeText text={line} /> : line}</p>
          ))}
        </div>
      </div>
      <div class="ev-col ev-gap-1">
        <h1 class="ev-t-display">{l.title}</h1>
        <span class="ev-t-body ev-t-dim">{l.subtitle}</span>
      </div>
      <ProgressBar value={l.progress} size="md" striped tone="green" valueText={fmtPct(l.progress)} label="Survey" />
      <span class="ev-t-body-sm ev-t-dim">{l.tip}</span>
    </div>
  );
}
