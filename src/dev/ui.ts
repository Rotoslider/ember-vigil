/**
 * UI dev page (no game needed):
 *   /dev/ui.html?screen=<Screen>&state=<variant>     any screen on the mock bridge
 *   /dev/ui.html?screen=gallery&tab=controls|data|icons|portraits|overlays
 *   &bg=fake (default, painted battlefield) | world (the real three.js world; &biome=…) | none
 *   &freeze=1 (no mock timers)  &fx=0 (no scanlines/grain)  &scale=1.2 (user UI scale)  &log=1 (log commands)
 * Variants are listed in src/ui/dev/mockBridge.ts. Automation: window.__dev.mock (bridge, say(), alert(), calls).
 */
import type { Screen } from '../core/ui';
import { fontsReady, mountUi, setUiScale } from '../ui';
import { paintBackdrop } from '../ui/dev/backdrop';
import { mountGallery } from '../ui/dev/Gallery';
import { createMockBridge } from '../ui/dev/mockBridge';

const q = new URLSearchParams(location.search);
const screen = q.get('screen') ?? 'title';
const bg = q.get('bg') ?? 'fake';
document.documentElement.style.cssText = 'margin:0;height:100%;background:#03060a;overflow:hidden';
document.body.style.cssText = 'margin:0;height:100%;overflow:hidden';

if (bg === 'world') await import('./world');
else if (bg === 'fake') paintBackdrop(document.body);
window.__ready = false;

const mock = createMockBridge({
  screen: screen === 'gallery' ? 'title' : (screen as Screen),
  variant: q.get('state') ?? undefined,
  animate: q.get('freeze') !== '1',
  log: q.get('log') === '1',
});
const root = document.createElement('div');
root.style.cssText = 'position:fixed;inset:0';
document.body.appendChild(root);
const unmount = screen === 'gallery' ? mountGallery(root, mock.bridge, q.get('tab') ?? undefined) : mountUi(root, mock.bridge, { fx: q.get('fx') !== '0' });
if (q.has('scale')) setUiScale(Number(q.get('scale')));
window.__dev = { ...(window.__dev ?? {}), mock, bridge: mock.bridge, unmount };
await fontsReady();
window.__ready = true;
