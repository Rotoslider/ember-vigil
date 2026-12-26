/**
 * The browser for the tools that drive one: Chrome where it is installed, otherwise Edge, which is the same engine and comes with every
 * Windows. Neither is downloaded; a computer with neither gets Playwright's own message about Chrome.
 */
import { chromium } from 'playwright';

/** `launch` is Playwright's, so that a test can stand in for it. Tells which browser it was in `channel`. */
export async function launchBrowser(options, launch = (o) => chromium.launch(o)) {
  let missing;
  for (const channel of ['chrome', 'msedge']) {
    try {
      return Object.assign(await launch({ ...options, channel }), { channel });
    } catch (e) {
      // Only "not installed" sends us on. A browser that is there and does not start is a fault to see.
      if (!/is not found at/.test(String(e?.message))) throw e;
      missing ??= e;
    }
  }
  throw missing;
}
