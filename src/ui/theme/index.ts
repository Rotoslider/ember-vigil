/**
 * VIGIL OS theme entry: importing this module loads fonts + all global CSS.
 * `installTheme()` activates the tokens on <html> (class `ev-ui`) and generates the noise tile.
 */
import './fonts';
import './tokens.css';
import './colorblind.css';
import './base.css';
import './animations.css';
import './fx.css';

export * from './tokens';
export { fontsReady, FONT_FACES } from './fonts';

let installs = 0;
let noiseUrl: string | null = null;

/** 128×128 monochrome noise tile as a data URL (generated once; no downloaded textures). */
function makeNoiseTile(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(128, 128);
  let s = 0x2f6e2b1;
  for (let i = 0; i < img.data.length; i += 4) {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0;
    const v = (s >>> 24) & 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** Activate the design tokens on the document. Reference-counted; returns an uninstall function. */
export function installTheme(): () => void {
  const html = document.documentElement;
  if (installs++ === 0) {
    html.classList.add('ev-ui');
    noiseUrl ??= makeNoiseTile();
    if (noiseUrl) html.style.setProperty('--noise-url', `url(${noiseUrl})`);
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--installs === 0) {
      html.classList.remove('ev-ui');
      html.style.removeProperty('--noise-url');
    }
  };
}

/** Switch every tone to the colour-blind set (`Settings.colorblind`; App keeps it in step). */
export function setColorblind(on: boolean): void {
  document.documentElement.classList.toggle('ev-cvd', on);
}

/** Set the user UI scale multiplier (0.75–1.5). */
export function setUiScale(scale: number): void {
  document.documentElement.style.setProperty('--ui-scale', String(Math.min(1.5, Math.max(0.75, scale))));
}
