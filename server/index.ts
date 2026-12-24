/** Local game server. Run with `npx tsx server/index.ts`, or `npm start` (tools/start.mjs). */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './app';
import { loadConfig } from './config';
import { errorText } from './http';

export { createGameServer, type GameServer } from './app';
export { loadConfig, type ServerConfig } from './config';

async function main(): Promise<void> {
  const cfg = loadConfig();
  try {
    const server = await createGameServer(cfg);
    console.log(`[server] listening on ${server.url}`);
    console.log(`[server] ${server.services}`);
    process.send?.({ type: 'listening', port: server.port, url: server.url });
    const stop = (): void => {
      void server.close().then(() => process.exit(0));
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (process.send) process.once('disconnect', stop); // the launcher died
  } catch (err) {
    const busy = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(busy ? `[server] port ${cfg.server.port} is in use, maybe by the game itself in another window. For another port: npm start -- --port ${cfg.server.port + 113}` : `[server] ${errorText(err)}`);
    process.exit(1);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
