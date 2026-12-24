/** Stand-ins that keep the battle behind the menus from shaking, flashing or making noise. */
import type { AudioApi, EngineApi, PostFxApi, SfxLoopHandle, VfxApi } from '../../core/engine';

/** Of the music in menus, on briefings and while loading: enough for the Vigil theme to be heard. */
export const MENU_INTENSITY = 0.4;

/** Music without a battle. What the last one left behind (its pressure, the choir of cores in danger) goes with it. */
export function menuMusic(music: AudioApi['music'], state: 'menu' | 'briefing'): void {
  music.setState(state);
  music.setIntensity(MENU_INTENSITY);
  music.setThreat(0);
}

const noop = (): void => undefined;

export function silentAudio(): AudioApi {
  const loop: SfxLoopHandle = { stop: noop, setPosition: noop, setGain: noop, setPitch: noop };
  return {
    resume: () => Promise.resolve(),
    setVolumes: noop, sfx: noop, loop: () => loop, cue: () => loop, setListener: noop,
    music: { setState: noop, setIntensity: noop, setBiome: noop, setThreat: noop },
    voice: { play: () => ({ done: Promise.resolve(), stop: noop }), level: () => 0, current: () => null, stopAll: noop },
    setGameSpeed: noop, stopAllSfx: noop, whenReady: () => Promise.resolve(), dispose: noop,
  };
}

/** `target` with some properties replaced. Everything else, methods included, still runs on the original object. */
function override<T extends object>(target: T, extra: Partial<T>): T {
  const bound = new Map<PropertyKey, unknown>();
  return new Proxy(target, {
    get(t, key) {
      if (Object.hasOwn(extra, key)) return extra[key as keyof T];
      const v: unknown = Reflect.get(t, key, t);
      if (typeof v !== 'function') return v;
      let f = bound.get(key);
      if (!f) bound.set(key, (f = v.bind(t)));
      return f;
    },
  });
}

/** The engine without camera shake and full-screen effects while `quiet()` is true. */
export function calmEngine(engine: EngineApi, quiet: () => boolean): EngineApi {
  const { postfx, cameraRig } = engine;
  const post: PostFxApi = {
    flash: (c, i, d) => { if (!quiet()) postfx.flash(c, i, d); },
    setDanger: (v) => { if (!quiet()) postfx.setDanger(v); },
    setPowerLoss: (v) => { if (!quiet()) postfx.setPowerLoss(v); },
    pulse: (s) => { if (!quiet()) postfx.pulse(s); },
    setBloom: (s) => postfx.setBloom(s),
    setDof: (a) => postfx.setDof(a),
  };
  const rig = override(cameraRig, { shake: (a: number) => { if (!quiet()) cameraRig.shake(a); } });
  return override(engine, { postfx: post, cameraRig: rig });
}

/** No floating numbers behind the menus. */
export const wordless = (vfx: VfxApi): VfxApi => override(vfx, { text: noop });
