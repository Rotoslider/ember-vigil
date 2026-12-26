/** Settings, Graphics: what to say about the graphics device, and how the performance report gets onto the clipboard. */
import type { GraphicsDevice, GraphicsKind, Settings } from '../../../core/types';

/** The device as one line: its name, and the drawing interface where the browser tells it. */
export function deviceLine(d: GraphicsDevice | null | undefined): string {
  if (!d) return 'Not known yet';
  if (!d.name) return 'Not named by the browser';
  return d.api ? `${d.name} · ${d.api}` : d.name;
}

/** Where the page runs, as far as the user agent tells, which is all a page has: the advice differs by system and by browser. */
export interface Where {
  system: 'windows' | 'linux' | 'other';
  /** The browser by the name a person knows it by, or "the browser". */
  browser: string;
  /** Chrome, Edge and their kin, which share one settings page. */
  chromium: boolean;
}

export function whereAmI(userAgent: string): Where {
  const system = /Windows/.test(userAgent) ? 'windows' : /Android|\bCrOS\b/.test(userAgent) ? 'other' : /Linux|X11/.test(userAgent) ? 'linux' : 'other';
  const firefox = /\bFirefox\//.test(userAgent);
  const chromium = !firefox && /\b(?:Chrome|Chromium|Edg|OPR)\//.test(userAgent);
  const browser = firefox ? 'Firefox' : /\bEdg\//.test(userAgent) ? 'Edge' : /\bOPR\//.test(userAgent) ? 'Opera' : chromium ? 'Chrome' : 'the browser';
  return { system, browser, chromium };
}

/**
 * What stands under a device that is slow by its kind: what it means and what to do, in the words of README, "If the game runs
 * slowly". Null for a separate card and for a device the game cannot place. The way to the fast card is told for Windows, where
 * Chrome and Edge choose the slow one by themselves, and for a laptop with Linux. The switch for graphics acceleration is named
 * where its name is known: in Chrome, Edge and their kin.
 */
export function deviceAdvice(kind: GraphicsKind, where: Where): string | null {
  if (kind === 'software') {
    const what = 'The browser is drawing without a graphics card, which is very slow.';
    return where.chromium
      ? `${what} In the browser's settings, under System, switch on "Use graphics acceleration when available". Then close the browser and start it again.`
      : `${what} Look in the browser's settings for graphics acceleration or hardware acceleration and switch it on. Then close the browser and start it again. The game is made for Chrome and Edge.`;
  }
  if (kind !== 'integrated') return null;
  const what = 'These are the graphics built into the processor, far slower than a separate graphics card.';
  if (where.system === 'windows') {
    return `${what} Many laptops have both, and Windows decides which one the browser gets. In the Settings of Windows, open System, then Display, then Graphics, add ${where.browser} there and choose High performance: Windows names the graphics it will use. Then close every window of the browser and start it again.`;
  }
  const unused = `${what} If this computer has such a card, the browser is not using it.`;
  const desktop = 'On a desktop computer, see that the monitor\'s cable goes into the graphics card and not into the socket on the motherboard.';
  return where.system === 'linux'
    ? `${unused} On a laptop, many Linux desktops offer "Launch using Discrete Graphics Card" when you right-click the browser's icon. ${desktop}`
    : `${unused} ${desktop}`;
}

const QUALITY_NAME: Record<Settings['quality'], string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

/**
 * A second line under such a device while the Quality is above Low: a Quality saved by an earlier version of the game, or chosen on
 * another graphics card, stays as it is, and nothing else would say that it is too much here.
 */
export function qualityAdvice(kind: GraphicsKind, quality: Settings['quality']): string | null {
  if ((kind !== 'software' && kind !== 'integrated') || quality === 'low') return null;
  return `Quality is on ${QUALITY_NAME[quality]} now. Low is much faster on this graphics device.`;
}

/** Where the longer way stands. */
export const ADVICE_MORE = 'The README says more under "If the game runs slowly".';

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
