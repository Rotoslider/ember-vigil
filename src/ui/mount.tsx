import { render } from 'preact';
import type { UiBridge } from '../core/ui';
import { App } from './App';
import { installTheme } from './theme';

export interface MountOptions {
  /** Display dressing (scanlines, grain, vignette). Default true. */
  fx?: boolean;
}

/**
 * Mount the whole UI into `root` (a full-viewport element stacked above the game canvas).
 * The UI root is `pointer-events: none`; only interactive components capture input, so the 3D
 * canvas underneath receives everything else. Returns an unmount function.
 */
export function mountUi(root: HTMLElement, bridge: UiBridge, opts: MountOptions = {}): () => void {
  const uninstall = installTheme();
  const cs = getComputedStyle(root);
  const patched = cs.position === 'static';
  if (patched) {
    root.style.position = 'fixed';
    root.style.inset = '0';
  }
  const hadPointer = root.style.pointerEvents;
  root.style.pointerEvents = 'none';
  render(<App bridge={bridge} fx={opts.fx} />, root);
  return () => {
    render(null, root);
    root.style.pointerEvents = hadPointer;
    if (patched) {
      root.style.position = '';
      root.style.inset = '';
    }
    uninstall();
  };
}
