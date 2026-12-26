/** Settings, Graphics: what to say about the graphics device, and how the performance report gets onto the clipboard. */
import type { GraphicsDevice, GraphicsKind } from '../../../core/types';

/** The device as one line: its name, and the drawing interface where the browser tells it. */
export function deviceLine(d: GraphicsDevice | null | undefined): string {
  if (!d) return 'Not known yet';
  if (!d.name) return 'Not named by the browser';
  return d.api ? `${d.name} · ${d.api}` : d.name;
}

/**
 * What stands under a device that is slow by its kind: what it means and what to do, in the words of README, "If the game runs
 * slowly". Null for a separate card and for a device the game cannot place. The way to the fast card is told for Windows, where
 * Chrome and Edge choose the slow one by themselves.
 */
export function deviceAdvice(kind: GraphicsKind, onWindows: boolean): string | null {
  if (kind === 'software') {
    return 'The browser is drawing without a graphics card, which is very slow. In the browser\'s settings, under System, switch on "Use graphics acceleration when available". Then close the browser and start it again.';
  }
  if (kind !== 'integrated') return null;
  const what = 'These are the graphics built into the processor, far slower than a separate graphics card.';
  return onWindows
    ? `${what} If this computer has one, tell Windows to use it: Settings, System, Display, Graphics, add the browser, choose High performance. Then close every window of the browser and start it again.`
    : `${what} If this computer has one, the browser is not using it. On a desktop computer, see that the monitor's cable goes into the graphics card and not into the socket on the motherboard.`;
}

/** Is this Windows? From the user agent, which is all a page has. */
export const isWindows = (userAgent: string): boolean => /Windows/.test(userAgent);

/**
 * Put a text on the clipboard. Browsers hand out the clipboard only to pages from this computer or with https; elsewhere the older
 * way through a selection is tried. False when neither worked: the caller then shows the text to be copied by hand.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* refused: the older way may still work */
  }
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.readOnly = true;
    box.style.cssText = 'position:fixed;left:-200vw;top:0';
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    return done;
  } catch {
    return false;
  }
}
