/** ATLAS — survey AI. A green-white cartographic globe: graticule, survey points, pings, an orbiting surveyor. */
import { TAU, backdrop, bloom, clamp01, glowStroke, prng, rgba } from './common';
import type { PortraitFrame, PortraitPainter } from './common';

const C: [number, number, number] = [76, 238, 157];
const HI: [number, number, number] = [222, 255, 238];
const DEEP: [number, number, number] = [16, 140, 96];
const R = 0.6;
const TILT = 0.42;
const CT = Math.cos(TILT);
const ST = Math.sin(TILT);

interface Ping { lat: number; lon: number; age: number }

/** Sphere point (lat, lon) → screen (x, y) and depth z (z > 0 faces the viewer). */
function project(lat: number, lon: number, yaw: number, r: number, out: Float32Array): void {
  const cl = Math.cos(lat);
  const x = cl * Math.sin(lon + yaw);
  const y = Math.sin(lat);
  const z = cl * Math.cos(lon + yaw);
  out[0] = x * r;
  out[1] = -(y * CT - z * ST) * r;
  out[2] = y * ST + z * CT;
}

export function createAtlas(): PortraitPainter {
  const rnd = prng(0xa71a5);
  // clustered survey points suggest landmasses
  const pts: [number, number, number][] = [];
  for (let c = 0; c < 7; c++) {
    const clat = (rnd() - 0.5) * 2.2;
    const clon = rnd() * TAU;
    const n = 14 + Math.floor(rnd() * 18);
    for (let i = 0; i < n; i++) {
      const d = Math.pow(rnd(), 0.7) * 0.52;
      const a = rnd() * TAU;
      pts.push([Math.max(-1.45, Math.min(1.45, clat + Math.sin(a) * d)), clon + (Math.cos(a) * d) / Math.max(0.3, Math.cos(clat)), 0.5 + rnd() * 0.5]);
    }
  }
  const pings: Ping[] = [];
  let pingIn = 0.6;
  const v = new Float32Array(3);
  return {
    draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void {
      const { t, dt, level, energy } = f;
      backdrop(ctx, C, energy);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const yaw = t * 0.28;
      bloom(ctx, 0, 0, 0.98, DEEP, 0.15 + energy * 0.18);

      // compass ring
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * TAU;
        const major = i % 12 === 0;
        const r0 = major ? 0.8 : i % 4 === 0 ? 0.845 : 0.865;
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * 0.89, Math.sin(a) * 0.89);
      }
      ctx.lineWidth = 0.008;
      ctx.strokeStyle = rgba(C, 0.45);
      ctx.stroke();
      // bearing needle sweeping the ring
      const na = -t * 0.6;
      ctx.beginPath();
      ctx.arc(0, 0, 0.93, na, na + 0.5);
      glowStroke(ctx, HI, 0.012, 0.7, 4);

      // globe limb
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      glowStroke(ctx, C, 0.014, 0.9, 5);

      // graticule: parallels ripple with the voice
      const seg = 40;
      for (let li = -3; li <= 3; li++) {
        const lat = (li / 4) * (Math.PI / 2);
        const ripple = 1 + Math.sin(li * 1.3 - t * 9) * level * 0.07;
        for (let pass = 0; pass < 2; pass++) {
          // pass 0 = far side (dim), pass 1 = near side
          ctx.beginPath();
          let pen = false;
          for (let i = 0; i <= seg; i++) {
            project(lat, (i / seg) * TAU, 0, R * ripple, v);
            const front = v[2] >= 0;
            if (front === (pass === 1)) {
              if (pen) ctx.lineTo(v[0], v[1]);
              else ctx.moveTo(v[0], v[1]);
              pen = true;
            } else pen = false;
          }
          ctx.lineWidth = pass ? 0.009 : 0.005;
          ctx.strokeStyle = rgba(C, pass ? 0.5 + level * 0.3 : 0.14);
          ctx.stroke();
        }
      }
      // meridians rotate with the globe
      for (let mi = 0; mi < 8; mi++) {
        const lon = (mi / 8) * TAU;
        for (let pass = 0; pass < 2; pass++) {
          ctx.beginPath();
          let pen = false;
          for (let i = 0; i <= seg; i++) {
            project((i / seg - 0.5) * Math.PI, lon, yaw, R, v);
            const front = v[2] >= 0;
            if (front === (pass === 1)) {
              if (pen) ctx.lineTo(v[0], v[1]);
              else ctx.moveTo(v[0], v[1]);
              pen = true;
            } else pen = false;
          }
          ctx.lineWidth = pass ? 0.008 : 0.005;
          ctx.strokeStyle = rgba(C, pass ? 0.42 : 0.12);
          ctx.stroke();
        }
      }

      // survey points (landmasses)
      for (const [lat, lon, w] of pts) {
        project(lat, lon, yaw, R, v);
        if (v[2] < 0.05) continue;
        const a = clamp01(v[2] * 1.6) * (0.55 + 0.45 * w);
        const s = 0.012 + w * 0.012;
        ctx.fillStyle = rgba(HI, a * (0.7 + level * 0.3));
        ctx.fillRect(v[0] - s / 2, v[1] - s / 2, s, s);
      }

      // pings: new survey fixes, more frequent while speaking
      pingIn -= dt * (1 + energy * 3.5);
      if (pingIn <= 0 && pings.length < 6) {
        const p = pts[Math.floor(Math.abs(Math.sin(t * 91.7)) * pts.length) % pts.length];
        pings.push({ lat: p[0], lon: p[1], age: 0 });
        pingIn = 1.5;
      }
      for (let i = pings.length - 1; i >= 0; i--) {
        const p = pings[i];
        p.age += dt;
        const k = p.age / 1.6;
        if (k >= 1) {
          pings.splice(i, 1);
          continue;
        }
        project(p.lat, p.lon, yaw, R, v);
        if (v[2] < 0) continue;
        ctx.beginPath();
        ctx.arc(v[0], v[1], 0.03 + k * 0.17, 0, TAU);
        ctx.lineWidth = 0.011 * (1 - k);
        ctx.strokeStyle = rgba(HI, (1 - k) * 0.9);
        ctx.stroke();
        bloom(ctx, v[0], v[1], 0.06, [255, 255, 255], (1 - k) * 0.9);
        // leader line to a callout tick
        ctx.beginPath();
        ctx.moveTo(v[0], v[1]);
        ctx.lineTo(v[0] + 0.1, v[1] - 0.1);
        ctx.lineTo(v[0] + 0.2, v[1] - 0.1);
        ctx.lineWidth = 0.006;
        ctx.strokeStyle = rgba(C, (1 - k) * 0.8);
        ctx.stroke();
      }

      // scan band: a bright parallel travelling pole to pole
      const sl = Math.sin(t * 0.8) * 1.2;
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= seg; i++) {
        project(sl, (i / seg) * TAU, 0, R * 1.005, v);
        if (v[2] >= 0) {
          if (pen) ctx.lineTo(v[0], v[1]);
          else ctx.moveTo(v[0], v[1]);
          pen = true;
        } else pen = false;
      }
      glowStroke(ctx, HI, 0.011, 0.55 + level * 0.45, 5);

      // orbiting surveyor on an inclined ellipse (drawn behind/in front by phase)
      const oa = t * 0.9;
      const ox = Math.cos(oa) * 0.8;
      const oy = Math.sin(oa) * 0.24;
      const cr = Math.cos(-0.5);
      const sr = Math.sin(-0.5);
      ctx.save();
      ctx.rotate(-0.5);
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.8, 0.24, 0, 0, TAU);
      ctx.setLineDash([0.03, 0.035]);
      ctx.lineWidth = 0.006;
      ctx.strokeStyle = rgba(C, 0.38);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      const behind = Math.sin(oa) < 0 && Math.abs(ox) < R * 0.92;
      if (!behind) bloom(ctx, ox * cr - oy * sr, ox * sr + oy * cr, 0.06, HI, 1);
    },
  };
}
