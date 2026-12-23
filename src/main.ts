/** Game entry point. Replaced by the game-flow module (src/game) during integration. */
import { createEngine } from './render/Engine';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const engine = createEngine(canvas);
engine.start();
(window as unknown as { __ready: boolean }).__ready = true;
