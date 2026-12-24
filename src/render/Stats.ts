/** Debug overlay (?stats=1): frame time, CPU render time, GPU time (timer query), draw calls, triangles. */
import type * as THREE from 'three';

export interface FrameStats {
  fps: number;
  /** Wall-clock frame interval, ms (smoothed) and worst of the last second. */
  frameMs: number;
  frameMsMax: number;
  /** CPU time spent inside renderFrame, ms (smoothed). */
  cpuMs: number;
  /** GPU time of the whole frame, ms (smoothed); −1 when timer queries are unavailable. */
  gpuMs: number;
  drawCalls: number;
  sceneDrawCalls: number;
  triangles: number;
  programs: number;
  geometries: number;
  textures: number;
  width: number;
  height: number;
  quality: string;
}

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export class StatsOverlay {
  readonly stats: FrameStats = {
    fps: 0, frameMs: 0, frameMsMax: 0, cpuMs: 0, gpuMs: -1, drawCalls: 0, sceneDrawCalls: 0, triangles: 0, programs: 0, geometries: 0, textures: 0, width: 0, height: 0, quality: '',
  };
  private el: HTMLDivElement | null = null;
  private gl: WebGL2RenderingContext;
  private ext: TimerExt | null;
  private pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  private lastNow = 0;
  private t0 = 0;
  private worst = 0;
  private worstT = 0;
  private textT = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
  }

  setVisible(on: boolean, parent: HTMLElement = document.body): void {
    if (on && !this.el) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;left:8px;top:8px;z-index:9999;pointer-events:none;white-space:pre;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;' +
        'color:#bfe9ff;background:rgba(6,10,16,.72);border:1px solid rgba(120,200,255,.25);border-radius:4px;padding:6px 8px;min-width:168px';
      parent.appendChild(el);
      this.el = el;
    } else if (!on && this.el) {
      this.el.remove();
      this.el = null;
    }
  }

  begin(): void {
    this.t0 = performance.now();
    if (this.ext && !this.active && this.pending.length < 4) {
      const q = this.gl.createQuery();
      if (q) {
        this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
        this.active = q;
      }
    }
  }

  end(sceneCalls: number, width: number, height: number, quality: string): void {
    const gl = this.gl;
    const s = this.stats;
    if (this.ext && this.active) {
      gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push(this.active);
      this.active = null;
    }
    if (this.ext && this.pending.length) {
      const q = this.pending[0];
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
        if (!disjoint) {
          const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
          s.gpuMs = s.gpuMs < 0 ? ms : s.gpuMs + (ms - s.gpuMs) * 0.12;
        }
        gl.deleteQuery(q);
        this.pending.shift();
      }
    }
    const now = performance.now();
    const cpu = now - this.t0;
    s.cpuMs += (cpu - s.cpuMs) * 0.1;
    if (this.lastNow > 0) {
      const dt = now - this.lastNow;
      s.frameMs += (dt - s.frameMs) * 0.1;
      s.fps = s.frameMs > 0 ? 1000 / s.frameMs : 0;
      this.worst = Math.max(this.worst, dt);
      if (now - this.worstT > 1000) {
        s.frameMsMax = this.worst;
        this.worst = 0;
        this.worstT = now;
      }
    }
    this.lastNow = now;
    const info = this.renderer.info;
    s.drawCalls = info.render.calls;
    s.sceneDrawCalls = sceneCalls;
    s.triangles = info.render.triangles;
    s.programs = info.programs?.length ?? 0;
    s.geometries = info.memory.geometries;
    s.textures = info.memory.textures;
    s.width = width;
    s.height = height;
    s.quality = quality;
    if (this.el && now - this.textT > 200) {
      this.textT = now;
      this.el.textContent =
        `${s.fps.toFixed(0).padStart(3)} fps   ${s.frameMs.toFixed(2)} ms  (max ${s.frameMsMax.toFixed(1)})\n` +
        `cpu ${s.cpuMs.toFixed(2)} ms   gpu ${s.gpuMs < 0 ? 'n/a' : s.gpuMs.toFixed(2) + ' ms'}\n` +
        `draws ${s.drawCalls}  (scene ${s.sceneDrawCalls})\n` +
        `tris  ${(s.triangles / 1e6).toFixed(2)} M\n` +
        `prog ${s.programs}  geo ${s.geometries}  tex ${s.textures}\n` +
        `${s.width}x${s.height}  ${s.quality}`;
    }
  }

  dispose(): void {
    this.setVisible(false);
    for (const q of this.pending) this.gl.deleteQuery(q);
    this.pending.length = 0;
  }
}
