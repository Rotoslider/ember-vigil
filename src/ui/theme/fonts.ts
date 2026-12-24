/**
 * Fonts, bundled locally from npm (@fontsource/*, latin subsets only — no network fetches).
 *   display  Chakra Petch            — squared, chamfered terminals; titles, big numerals
 *   ui       Barlow                  — highly legible grotesque; body copy, controls
 *   label    Barlow Semi Condensed   — tracked small caps; field names, micro-labels
 *   mono     JetBrains Mono          — tabular figures; timers, ids, logs
 */
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-400-italic.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-700.css';

export const FONT_FACES = [
  '500 16px "Chakra Petch"', '600 16px "Chakra Petch"', '700 16px "Chakra Petch"',
  '400 16px "Barlow"', '500 16px "Barlow"', '600 16px "Barlow"',
  '500 16px "Barlow Semi Condensed"', '600 16px "Barlow Semi Condensed"',
  '400 16px "JetBrains Mono"', '500 16px "JetBrains Mono"', '700 16px "JetBrains Mono"',
] as const;

/** Resolves once every UI face is loaded (so canvas text and first paint use the right fonts). Never rejects. */
export async function fontsReady(timeoutMs = 4000): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const load = Promise.all(FONT_FACES.map((f) => document.fonts.load(f).catch(() => undefined)));
  await Promise.race([load, new Promise((r) => setTimeout(r, timeoutMs))]);
}
