import type { VNode } from 'preact';
import { ThinkingDots } from '../../components';

/** Stands where the words will be: dots for a moment, then a note that the voice is still on its way. */
export function Incoming({ on }: { on: boolean }): VNode {
  return <span class="ev-incoming" role="status">{on && <span class="ev-t-label ev-t-tone">Incoming transmission</span>}<ThinkingDots /></span>;
}
