/**
 * What `npm start` was given. Plain words come through npm in every shell: "npm start 8900", "npm start dev". The forms with dashes
 * ("npm start -- --port 8900") still work where the two dashes reach npm. Where PowerShell loses them, npm takes the options for its
 * own: npm 12 stops at "--port", which it does not know, and every npm keeps "--dev", which it has itself, and starts the game
 * without it (README, "For developers"; tools/args.ts).
 */
export const USAGE = 'Use: npm start (the game), npm start 8900 (on another port), npm start dev (with hot reload).';

/** `{ dev, port }`, or `{ error }` with a sentence for the person who typed it. */
export function readArgs(args) {
  let dev = false;
  let port;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    // A note copied along with the line ("npm start 8900   # on another port"). bash and PowerShell cut it off; the Command Prompt has
    // no notes and passes it on as words.
    if (a.startsWith('#')) break;
    if (a === '--') continue; // left over where the separator had to be typed twice
    if (a === 'dev' || a === '--dev') dev = true;
    else if (a === '--port') port = args[++i] ?? '';
    else if (a.startsWith('--port=')) port = a.slice('--port='.length);
    else if (/^\d+$/.test(a)) port = a;
    else return { error: `"${a}" is not something npm start knows. ${USAGE}` };
  }
  if (port !== undefined && !(/^\d+$/.test(port) && Number(port) < 65536)) return { error: `The port has to be a number below 65536. ${USAGE}` };
  return { dev, port };
}
