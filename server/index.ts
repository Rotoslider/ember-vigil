/** Local game server. Run with `npx tsx server/index.ts`, or `npm start` (tools/start.mjs). */
import { createGameServer } from './app';
import { loadConfig } from './config';
import { isProgram } from './files';
import { errorText } from './http';

export { createGameServer, type GameServer } from './app';
export { loadConfig, type ServerConfig } from './config';

async function main(): Promise<void> {
  const cfg = loadConfig();
  try {
    const server = await createGameServer(cfg);
    console.log(`[server] listening on ${server.url}`);
    console.log(`[server] ${server.services}`);
    const seats = Object.keys(cfg.crew?.crew ?? {});
    if (seats.length) console.log(`[server] a crew of your own holds ${seats.length === 1 ? 'the seat' : 'the seats'} ${seats.join(', ')} outside the campaign (docs/CREW.md)`);
    process.send?.({ type: 'listening', port: server.port, url: server.url });
    const stop = (): void => {
      void server.close().then(() => process.exit(0));
    };
    // Ctrl-C, a request to end, and a window that is closed. On Windows a closed window leaves Node a few seconds before it is ended;
    // without a listener the server would be gone at once on every system, and with it what it counted in its last two seconds.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, stop);
    if (process.send) process.once('disconnect', stop); // the launcher died, or asks in the way that works on Windows too
  } catch (err) {
    const busy = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(busy ? `[server] port ${cfg.server.port} is in use, maybe by the game itself in another window. For another port: npm start ${cfg.server.port + 113}` : `[server] ${errorText(err)}`);
    process.exit(1);
  }
}

if (isProgram(import.meta.url)) void main();
