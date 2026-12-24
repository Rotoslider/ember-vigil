/** First steps for a Warden who has never held a Hearth: one hint at a time, gone as soon as it has been followed. */
import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../icons';
import { KeyHint } from '../components';
import { useBridge } from '../lib';
import { useHud } from './local';

type Lesson = 'pick' | 'place' | 'more' | 'field' | 'done';
/** The last hint has been read by then. */
const FIELD_MS = 20_000;

export function Coach(): VNode | null {
  const { state } = useBridge();
  const p = state.profile.value;
  const novice = p.completedMissions.length === 0 && (p.stats.battles ?? 0) === 0;
  const h = useHud((s) => ({ placing: s.placing !== null, live: s.wave.inProgress, wave: s.wave.index, open: s.selection !== null, first: s.buildMenu.find((b) => b.unlocked) ?? null, flux: s.flux }));
  const [at, setAt] = useState<Lesson>('pick');
  const [before, setBefore] = useState(0);
  useEffect(() => {
    if (at === 'pick' && h.placing) { setBefore(h.flux); setAt('place'); }
    // leaving the placing mode with less flux means that something was built
    else if (at === 'place' && !h.placing) setAt(h.flux < before ? 'more' : 'pick');
    else if (at === 'place' && h.flux < before - 1) setAt('more');
    else if ((at === 'more' || at === 'pick') && h.live) setAt('field');
    else if (at === 'field' && h.open) setAt('done');
  }, [at, h.placing, h.live, h.open, h.flux]);
  useEffect(() => {
    if (at !== 'field') return;
    const t = setTimeout(() => setAt('done'), FIELD_MS);
    return () => clearTimeout(t);
  }, [at]);
  if (!novice || at === 'done' || !h.first || h.wave > 1) return null;
  return (
    <div class="ev-h-coach ev-cb ev-tone-cyan" key={at} role="status">
      <Icon name="info" />
      {at === 'pick' && <><span>Choose a tower</span><KeyHint k={h.first.hotkey} label={h.first.name} /></>}
      {at === 'place' && <span>Click a lit pad beside the road</span>}
      {at === 'more' && <><span>Good. Raise two or three more along the road</span><KeyHint k="N" label="When you are ready" /></>}
      {at === 'field' && <><span>Click a tower to upgrade it</span><KeyHint k="W A S D" label="Move" /><KeyHint k="Q E" label="Turn" /></>}
    </div>
  );
}
