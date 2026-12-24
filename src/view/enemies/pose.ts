/**
 * Procedural animation: turns a unit's motion and status into world matrices for every rig node.
 * Walkers use a distance-driven gait with feet locked in world space and analytic two-bone IK; hoverers and flyers
 * lean, bank and flap; the burrower's body follows its own trail and waves through the deck. Allocation free.
 */
import { clamp, clamp01, damp, lerp, smoothstep } from '../../core/util';
import type { Rig, RigLeg } from './rig';
import { LEG, LIFE, TRAIL_N, TRAIL_STEP, type Unit } from './unit';

export interface PoseEnv {
  heightAt(x: number, z: number): number;
  hearthX: number;
  hearthZ: number;
  footfall(u: Unit, x: number, y: number, z: number, strength: number): void;
}

const TAU = Math.PI * 2;
export function wrapPi(a: number): number {
  a = (a + Math.PI) % TAU;
  return a < 0 ? a + Math.PI : a - Math.PI;
}
const frac = (v: number): number => v - Math.floor(v);

/** Critically-damped-ish spring step, stable for large dt. Returns the new value; velocity in `springV`. */
let springV = 0;
function spring(x: number, v: number, target: number, w: number, zeta: number, dt: number): number {
  const f = 1 + 2 * dt * zeta * w;
  const hh = dt * w * w;
  const det = 1 / (f + dt * hh);
  const nx = (f * x + dt * v + dt * hh * target) * det;
  springV = (v + hh * (target - x)) * det;
  return nx;
}

// scratch: local 3×3 (column major)
const R = new Float64Array(9);
const Q = new Float64Array(9);

function eulerYXZ(y: number, x: number, z: number): void {
  const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x), cz = Math.cos(z), sz = Math.sin(z);
  R[0] = cy * cz + sy * sx * sz; R[3] = sy * sx * cz - cy * sz; R[6] = sy * cx;
  R[1] = cx * sz; R[4] = cx * cz; R[7] = -sx;
  R[2] = cy * sx * sz - sy * cz; R[5] = sy * sz + cy * sx * cz; R[8] = cy * cx;
}
function axisAngle(ax: number, ay: number, az: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  R[0] = t * ax * ax + c; R[3] = t * ax * ay - s * az; R[6] = t * ax * az + s * ay;
  R[1] = t * ax * ay + s * az; R[4] = t * ay * ay + c; R[7] = t * ay * az - s * ax;
  R[2] = t * ax * az - s * ay; R[5] = t * ay * az + s * ax; R[8] = t * az * az + c;
}
function identity(): void {
  R[0] = R[4] = R[8] = 1;
  R[1] = R[2] = R[3] = R[5] = R[6] = R[7] = 0;
}
/** R := R × rest. */
function mulRest(m: Float64Array): void {
  for (let i = 0; i < 9; i++) Q[i] = R[i];
  for (let c = 0; c < 3; c++) {
    const a = m[c * 3], b = m[c * 3 + 1], d = m[c * 3 + 2];
    R[c * 3] = Q[0] * a + Q[3] * b + Q[6] * d;
    R[c * 3 + 1] = Q[1] * a + Q[4] * b + Q[7] * d;
    R[c * 3 + 2] = Q[2] * a + Q[5] * b + Q[8] * d;
  }
}
const ROOT = new Float64Array(16);
/** world[o] = parent × (R | p). */
function compose(W: Float32Array, o: number, P: Float32Array | Float64Array, q: number, px: number, py: number, pz: number): void {
  const a = P[q], b = P[q + 1], c = P[q + 2], d = P[q + 4], e = P[q + 5], f = P[q + 6], g = P[q + 8], h = P[q + 9], i = P[q + 10];
  for (let k = 0; k < 3; k++) {
    const x = R[k * 3], y = R[k * 3 + 1], z = R[k * 3 + 2];
    W[o + k * 4] = a * x + d * y + g * z;
    W[o + k * 4 + 1] = b * x + e * y + h * z;
    W[o + k * 4 + 2] = c * x + f * y + i * z;
    W[o + k * 4 + 3] = 0;
  }
  W[o + 12] = a * px + d * py + g * pz + P[q + 12];
  W[o + 13] = b * px + e * py + h * pz + P[q + 13];
  W[o + 14] = c * px + f * py + i * pz + P[q + 14];
  W[o + 15] = 1;
}

// ───────────────────────────────────────────────────────────── legs

/** Bend direction of a leg whose foot sits at (tx,ty,tz) in hip-parent space; writes both segment matrices. */
function solveLeg(W: Float32Array, L: RigLeg, P: Float32Array | Float64Array, q: number, tx: number, ty: number, tz: number): void {
  let dx = tx - L.hx, dy = ty - L.hy, dz = tz - L.hz;
  let d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1e-5) { dy = -1; d = 1e-5; dx = dz = 0; } else { dx /= d; dy /= d; dz /= d; }
  d = clamp(d, Math.abs(L.l1 - L.l2) * 1.03 + 1e-4, (L.l1 + L.l2) * 0.996);
  // splayed legs swing their bend plane with the foot; legs standing under the hip keep it
  const flat = Math.hypot(L.footX, L.footZ) > 0 ? clamp01((Math.hypot(dx, dz) * d) / (L.hipH * 0.4 + 1e-3)) : 0;
  const turn = wrapPi(Math.atan2(dx, dz) - L.dirYaw) * flat * flat;
  const ct = Math.cos(turn), st = Math.sin(turn);
  let px = L.poleX * ct + L.poleZ * st, py = L.poleY, pz = L.poleZ * ct - L.poleX * st;
  const k = px * dx + py * dy + pz * dz;
  px -= dx * k; py -= dy * k; pz -= dz * k;
  let pl = Math.sqrt(px * px + py * py + pz * pz);
  if (pl < 1e-4) { px = 0; py = dz; pz = -dy; pl = Math.sqrt(py * py + pz * pz) || 1; }
  px /= pl; py /= pl; pz /= pl;
  const a = (L.l1 * L.l1 - L.l2 * L.l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L.l1 * L.l1 - a * a));
  const kx = dx * a + px * h, ky = dy * a + py * h, kz = dz * a + pz * h; // knee − hip
  // plane normal, matches rest normal = thigh × shin
  const nx = py * dz - pz * dy, ny = pz * dx - px * dz, nz = px * dy - py * dx;
  frame(kx / L.l1, ky / L.l1, kz / L.l1, nx, ny, nz, L.invA);
  compose(W, L.a * 16, P, q, L.hx, L.hy, L.hz);
  frame((dx * d - kx) / L.l2, (dy * d - ky) / L.l2, (dz * d - kz) / L.l2, nx, ny, nz, L.invB);
  compose(W, L.b * 16, P, q, L.hx + kx, L.hy + ky, L.hz + kz);
}
/** R := [dir, n × dir, n] · inv(rest basis). */
function frame(dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, inv: Float64Array): void {
  const cx = ny * dz - nz * dy, cy = nz * dx - nx * dz, cz = nx * dy - ny * dx;
  for (let c = 0; c < 3; c++) {
    const a = inv[c], b = inv[3 + c], e = inv[6 + c];
    R[c * 3] = dx * a + cx * b + nx * e;
    R[c * 3 + 1] = dy * a + cy * b + ny * e;
    R[c * 3 + 2] = dz * a + cz * b + nz * e;
  }
}

function legOffset(L: RigLeg, pairs: number, wave: number): number {
  // alternate pairs and sides: biped L/R, quadruped trot, hexapod tripod; `wave` shears it toward a wave gait
  const base = pairs === 1 ? (L.side > 0 ? 0 : 0.5) : ((L.pair + (L.side > 0 ? 0 : 1)) & 1) * 0.5;
  return base - L.pair * wave;
}

/** Advance the gait: feet lock to the ground in stance and fly to their next landing point in swing. */
function stepLegs(u: Unit, env: PoseEnv, dt: number): void {
  const rig = u.rig, T = u.tune, legs = rig.legs;
  const s = u.baseScale;
  const c = Math.cos(u.yaw), sn = Math.sin(u.yaw);
  const travel = Math.min(rig.travel * T.stride, rig.footGap * 1.15) * s;
  const stride = travel / T.duty;
  const swing = 1 - T.duty;
  const len = rig.legLen * s;
  const v = u.speed;
  const moving = v > 0.06 * len;
  let rate = v / stride;
  if (!moving) {
    // standing: only finish steps or correct feet that ended up in odd places
    let need = false;
    for (let i = 0; i < legs.length && !need; i++) {
      const o = i * LEG, L = legs[i];
      if (u.legs[o + 6]) { need = true; break; }
      const hx = u.x + (L.footX * c + L.footZ * sn) * s, hz = u.z + (L.footZ * c - L.footX * sn) * s;
      if (Math.hypot(u.legs[o] - hx, u.legs[o + 2] - hz) > 0.14 * len) need = true;
    }
    rate = need ? 1.3 / Math.sqrt(Math.max(0.4, len)) : 0;
  }
  const max = 1.6 / Math.max(dt, 1e-3);
  if (rate > max) rate = max;
  u.phase += rate * dt;
  const dirx = v > 1e-3 ? u.vx / v : 0, dirz = v > 1e-3 ? u.vz / v : 0;
  const lead = moving ? (travel * 0.5) : 0;
  const maxErr = travel * 0.85 + 0.12 * len;
  const lift = T.lift * len * (moving ? 0.75 + 0.25 * Math.min(1, v / (stride + 0.01)) : 0.6);
  let front = 0, rear = 0, nf = 0, nr = 0;

  for (let i = 0; i < legs.length; i++) {
    const L = legs[i], o = i * LEG, D = u.legs;
    const ph = u.phase + legOffset(L, rig.pairs, T.wave);
    const f = frac(ph);
    const hx = u.x + (L.footX * c + L.footZ * sn) * s, hz = u.z + (L.footZ * c - L.footX * sn) * s;
    const td = Math.floor(ph - swing);
    if (f < swing && rate > 0) {
      if (!D[o + 6]) {
        D[o + 6] = 1;
        D[o + 3] = D[o]; D[o + 4] = D[o + 1]; D[o + 5] = D[o + 2];
      }
      const t = f / swing;
      const remain = Math.min((swing - f) / rate, 1.5);
      const gx = hx + u.vx * remain + dirx * lead, gz = hz + u.vz * remain + dirz * lead;
      const gy = footY(env, gx, gz, u.y);
      const e = t * t * (3 - 2 * t);
      D[o] = lerp(D[o + 3], gx, e);
      D[o + 2] = lerp(D[o + 5], gz, e);
      D[o + 1] = lerp(D[o + 4], gy, e) + Math.sin(Math.PI * Math.pow(t, 0.8)) * lift;
    } else {
      if (D[o + 6] || (rate > 0 && td !== D[o + 7])) {
        // touchdown happened `since` seconds ago: plant where the foot landed then
        const since = rate > 0 ? Math.min((f - swing) / rate, 1) : 0;
        D[o] = hx - u.vx * since + dirx * lead;
        D[o + 2] = hz - u.vz * since + dirz * lead;
        D[o + 1] = footY(env, D[o], D[o + 2], u.y);
        if (T.quake > 0 && u.life === LIFE.ALIVE) env.footfall(u, D[o], D[o + 1], D[o + 2], T.quake);
        u.bobV -= (0.35 + T.quake * 0.5) * len * T.bob * 14;
        D[o + 6] = 0;
      }
      // shoved aside or turning on the spot: never let a leg overstretch
      const ex = D[o] - hx, ez = D[o + 2] - hz, er = Math.hypot(ex, ez);
      if (er > maxErr) {
        D[o] = hx + (ex / er) * maxErr;
        D[o + 2] = hz + (ez / er) * maxErr;
        D[o + 1] = footY(env, D[o], D[o + 2], u.y);
      }
    }
    D[o + 7] = td;
    const g = D[o + 6] ? lerp(D[o + 4], footY(env, hx, hz, u.y), 0.5) : D[o + 1];
    if (L.footZ >= 0) { front += g; nf++; } else { rear += g; nr++; }
  }
  if (nf && nr) {
    const slope = Math.atan2(front / nf - rear / nr, Math.max(0.5, rig.length * 0.5 * s));
    u.slopeX = damp(u.slopeX, clamp(-slope, -0.5, 0.5), 6, dt);
  }
}

function footY(env: PoseEnv, x: number, z: number, y: number): number {
  const h = env.heightAt(x, z);
  return h > y + 0.9 || h < y - 0.9 ? y : h; // gaps and neighbouring decks: stay level with the body
}

// ───────────────────────────────────────────────────────────── worm

function pushTrail(u: Unit): void {
  const T = u.trail!;
  let guard = 0;
  for (;;) {
    const dx = u.x - T[0], dy = u.y - T[1], dz = u.z - T[2];
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < TRAIL_STEP) return;
    if (++guard > 24) { u.settle(); return; }
    T.copyWithin(3, 0, (TRAIL_N - 1) * 3);
    const k = TRAIL_STEP / d;
    T[0] = T[3] + dx * k; T[1] = T[4] + dy * k; T[2] = T[5] + dz * k;
  }
}
const tp = new Float64Array(3);
function trailAt(u: Unit, dist: number): void {
  const T = u.trail!;
  const lead = Math.hypot(u.x - T[0], u.z - T[2]);
  if (dist <= lead) {
    const k = lead > 1e-5 ? dist / lead : 0;
    tp[0] = lerp(u.x, T[0], k); tp[1] = lerp(u.y, T[1], k); tp[2] = lerp(u.z, T[2], k);
    return;
  }
  const f = Math.min((dist - lead) / TRAIL_STEP, TRAIL_N - 1.001);
  const i = Math.floor(f), k = f - i, o = i * 3;
  tp[0] = lerp(T[o], T[o + 3], k); tp[1] = lerp(T[o + 1], T[o + 4], k); tp[2] = lerp(T[o + 2], T[o + 5], k);
}

// ───────────────────────────────────────────────────────────── main

/** Advance and pose one unit. `dt` is game time; the caller has already updated x/y/z and the status flags. */
export function animate(u: Unit, dt: number, env: PoseEnv): void {
  const rig = u.rig, T = u.tune, W = u.world;
  const e = u.sim;
  const alive = u.life === LIFE.ALIVE;
  const shocked = alive && e !== null && e.shock > 0;
  const slow = e ? e.slow : 0;
  const urgent = e !== null && (e.hasted || e.enraged);
  // the unit's own clock: stasis drags it, shock almost stops it, frenzy speeds it up
  const tempo = (shocked ? 0.15 : 1 - slow * 0.75) * (urgent ? 1.45 : 1);
  if (alive) u.clock += dt * tempo;
  const clock = u.clock, seed = u.seed * TAU;

  u.shockK = damp(u.shockK, shocked ? 1 : 0, shocked ? 30 : 7, dt);
  u.grabK = damp(u.grabK, alive && e !== null && e.mode === 'grab' ? 1 : 0, 7, dt);
  u.carryK = damp(u.carryK, e !== null && e.carrying > 0 ? 1 : 0, 5, dt);
  u.burrowK = damp(u.burrowK, e !== null && e.burrowed ? 1 : 0, 3.2, dt);
  const speedK = clamp01(u.speed / 1.2);
  const S = u.scale;

  // ── gait
  let bodyY = 0, bodyX = 0, bodyZ = 0, pitch = 0, roll = 0, twist = 0;
  const legged = rig.legs.length > 0;
  if (legged && alive) {
    stepLegs(u, env, dt);
    const p = u.phase * TAU, len = rig.legLen;
    bodyY += len * (-T.crouch - u.carryK * 0.07 - u.shockK * 0.1 - (urgent ? 0.04 : 0) + T.bob * Math.sin(p * 2 + 0.6) * speedK);
    roll += T.roll * Math.sin(p + 0.4) * speedK;
    pitch += T.pitch * Math.sin(p * 2 + 1.4) * speedK + u.carryK * 0.09 + (urgent ? 0.05 : 0);
    twist += T.sway * Math.sin(p) * speedK;
    bodyX += T.sway * 0.35 * len * Math.sin(p + 1.2) * speedK;
    // breathing while standing
    bodyY += len * 0.008 * Math.sin(clock * 1.9 + seed) * (1 - speedK);
    pitch += u.slopeX;
    if (u.grabK > 0.01) {
      pitch -= u.grabK * (rig.pairs === 1 ? 0.35 : 0.3);
      bodyY += u.grabK * len * 0.1;
      bodyZ += u.grabK * len * 0.08 * (1 + Math.sin(clock * 7));
    }
  } else if (!legged && !u.worm && alive) {
    const w = clock * (u.fly ? 1.1 : 1.5) + seed;
    const amp = u.boss ? 0.35 : u.fly ? 0.12 : 0.13;
    bodyY += T.hover + amp * Math.sin(w) - u.shockK * 0.3 + u.grabK * (u.fly ? -0.6 : 0.3);
    bodyX += amp * 0.6 * Math.sin(w * 0.63 + 1.3);
    pitch += clamp(u.speed * T.lean, 0, 0.35) + 0.03 * Math.sin(w * 0.8) + clamp(-u.vy * 0.06, -0.35, 0.4) + u.carryK * 0.05;
    const bank = u.boss ? 0.32 : 0.75; // a boss does not throw its weight around
    roll += clamp(-u.yawRate * (u.fly ? 0.32 : 0.14), -bank, bank) + 0.025 * Math.sin(w * 0.7 + 2);
    if (T.flap > 0) {
      const glide = u.boss || rig.kind === 'manta' ? 0.55 + 0.45 * Math.sin(clock * 0.5 + seed) : 1;
      u.flapPhase += dt * tempo * TAU * T.flap * (0.8 + 0.35 * clamp01(u.speed / 5) + clamp(u.vy * 0.12, 0, 0.5) + u.grabK * 0.6);
      bodyY -= Math.sin(u.flapPhase + 0.7) * rig.width * (rig.kind === 'wisp' ? 0.012 : 0.022) * glide;
    }
  }

  // ── flinch springs
  u.bobY = spring(u.bobY, u.bobV, 0, 13 / Math.sqrt(Math.max(0.5, rig.legLen || 1)), 0.55, dt); u.bobV = springV;
  u.leanX = spring(u.leanX, u.leanVX, 0, 12, 0.45, dt); u.leanVX = springV;
  u.leanZ = spring(u.leanZ, u.leanVZ, 0, 12, 0.45, dt); u.leanVZ = springV;
  bodyY += clamp(u.bobY, -0.12 * rig.height, 0.12 * rig.height);
  pitch += clamp(u.leanX, -0.35, 0.35);
  roll += clamp(u.leanZ, -0.35, 0.35);
  if (u.shockK > 0.02) {
    const j = u.shockK * 0.05, q = clock * 260 + u.lifeT * 90 + u.spin * 31;
    pitch += j * Math.sin(q * 1.31); roll += j * 1.3 * Math.sin(q * 1.77 + 1); twist += j * Math.sin(q * 1.13 + 2);
    bodyX += j * 0.3 * Math.sin(q * 1.9);
  }
  u.spin += dt * tempo * (alive ? 1 : 0.35);

  // ── worm wave
  let waveK = 0, waveA = 0, waveP = 0;
  if (u.worm) {
    if (alive) { u.dist += u.speed * dt; pushTrail(u); }
    const H = rig.height;
    waveK = TAU / Math.max(2.5, rig.length * 0.62);
    waveP = u.dist * waveK * 0.8 + clock * 0.7;
    waveA = lerp(H * 0.09, H * 0.34, u.burrowK) * (alive ? 1 : 0);
    const depth = H * 1.02 * u.burrowK;
    bodyY += -depth + waveA * Math.sin(waveP);
    pitch += Math.atan(waveA * waveK * Math.cos(waveP)) * -1;
    pitch -= Math.sin(Math.PI * clamp01(u.burrowK)) * 0.5 * (e !== null && !e.burrowed ? 1 : -0.6);
    if (u.grabK > 0.01) { pitch -= 0.35 * u.grabK; bodyY += 0.25 * H * u.grabK; }
  }

  // ── death: ballistic body, tumbling, settling on the ground
  let curl = 0;
  if (u.life === LIFE.DYING) {
    curl = smoothstep(0.02, 0.4, u.lifeT / u.deathDur);
    bodyY += u.dropY;
    pitch += u.tumbleX;
    roll += u.tumbleZ;
  }
  u.bodyPitch = pitch;
  u.bodyRoll = roll;

  // ── root
  const cy = Math.cos(u.yaw) * S, sy = Math.sin(u.yaw) * S;
  ROOT[0] = cy; ROOT[1] = 0; ROOT[2] = -sy; ROOT[3] = 0;
  ROOT[4] = 0; ROOT[5] = S; ROOT[6] = 0; ROOT[7] = 0;
  ROOT[8] = sy; ROOT[9] = 0; ROOT[10] = cy; ROOT[11] = 0;
  ROOT[12] = u.x; ROOT[13] = u.y; ROOT[14] = u.z; ROOT[15] = 1;

  // ── nodes
  const nodes = rig.nodes;
  const look = alive ? headLook(u, env) : 0;
  u.headYaw = damp(u.headYaw, look, 6, dt);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    let px = n.px, py = n.py, pz = n.pz;
    const P = n.parent < 0 ? ROOT : W, q = n.parent < 0 ? 0 : n.parent * 16;
    switch (n.role) {
      case 'body':
        px += bodyX; py += bodyY; pz += bodyZ;
        eulerYXZ(twist, pitch, roll);
        break;
      case 'head': {
        const nod = -pitch * 0.55 + 0.03 * Math.sin(clock * 1.3 + seed) + u.carryK * 0.12 - u.grabK * 0.15 + (alive ? 0 : curl * 0.5);
        eulerYXZ(u.headYaw + 0.05 * Math.sin(clock * 0.83 + seed * 2), nod, -roll * 0.5);
        break;
      }
      case 'jaw': {
        const chew = 0.14 + 0.12 * Math.sin(clock * 2.6 + seed) + u.grabK * (0.45 + 0.4 * Math.sin(clock * 13)) + (urgent ? 0.3 + 0.2 * Math.sin(clock * 9) : 0) + (alive ? Math.abs(u.leanX) * 1.5 : curl * 0.9);
        axisAngle(n.ax, n.ay, n.az, n.amount * clamp(chew, 0, 1.15));
        break;
      }
      case 'tail':
        tailRotation(u, i, rig, dt, clock, seed, curl, waveK, waveA, waveP);
        break;
      case 'wing': {
        const w = u.flapPhase - n.depth * 0.6;
        const glide = u.boss || rig.kind === 'manta' ? 0.55 + 0.45 * Math.sin(clock * 0.5 + seed) : 1;
        // fast downstroke, slow recovery
        const beat = Math.sin(w + 0.35 * Math.sin(w));
        let a = n.amount * (beat * glide * (1 - u.shockK * 0.8) - 0.12) + Math.sign(n.amount) * T.wingBias;
        if (!alive) a = lerp(a, -n.amount * 1.3, curl) + 0.15 * Math.sin(u.lifeT * 24 + n.depth) * (1 - curl) * Math.sign(n.amount);
        axisAngle(n.ax, n.ay, n.az, a);
        break;
      }
      case 'spin':
        axisAngle(n.ax, n.ay, n.az, (u.spin * n.amount * (u.burrowK > 0.5 ? 2 : 1)) % TAU);
        break;
      case 'slide': {
        const k = n.amount * (0.5 + 0.5 * Math.sin(clock * 1.7 + seed + i * 0.9));
        px += n.ax * k; py += n.ay * k; pz += n.az * k;
        identity();
        break;
      }
      case 'hinge':
      case 'sway':
        axisAngle(n.ax, n.ay, n.az, n.amount * (0.5 * Math.sin(clock * 1.6 + seed + i * 0.8) + (alive ? 0 : curl)));
        break;
      case 'legA': {
        const li = legIndex(rig, i);
        if (li >= 0) poseLeg(u, li, P, q, curl, clock);
        continue;
      }
      case 'legB':
        continue;
      default:
        identity();
    }
    if (!n.identity) mulRest(n.rest);
    compose(W, i * 16, P, q, px, py, pz);
  }
}

function legIndex(rig: Rig, node: number): number {
  for (let i = 0; i < rig.legs.length; i++) if (rig.legs[i].a === node) return i;
  return -1;
}

function headLook(u: Unit, env: PoseEnv): number {
  if (u.grabK > 0.3) return clamp(wrapPi(Math.atan2(env.hearthX - u.x, env.hearthZ - u.z) - u.yaw), -0.9, 0.9);
  if (u.speed < 0.3) return 0.35 * Math.sin(u.clock * 0.6 + u.seed * 9);
  const h = u.sim ? u.sim.heading : u.yaw;
  return clamp(wrapPi(Math.atan2(u.vx, u.vz) - u.yaw) * 0.6 + wrapPi(h - u.yaw) * 0.8, -0.7, 0.7);
}

function poseLeg(u: Unit, li: number, P: Float32Array | Float64Array, q: number, curl: number, clock: number): void {
  const L = u.rig.legs[li], o = li * LEG, D = u.legs;
  // world foot → hip-parent space (rigid + uniform scale)
  const x = D[o] - P[q + 12], y = D[o + 1] - P[q + 13], z = D[o + 2] - P[q + 14];
  const s2 = 1 / (P[q] * P[q] + P[q + 1] * P[q + 1] + P[q + 2] * P[q + 2] || 1);
  let tx = (P[q] * x + P[q + 1] * y + P[q + 2] * z) * s2;
  let ty = (P[q + 4] * x + P[q + 5] * y + P[q + 6] * z) * s2;
  let tz = (P[q + 8] * x + P[q + 9] * y + P[q + 10] * z) * s2;
  const len = L.l1 + L.l2;
  if (u.grabK > 0.01 && L.pair === 0 && u.rig.pairs > 1) {
    // front limbs reach up for the cage and scrabble
    const w = clock * 8 + (L.side > 0 ? 0 : 2.1);
    const k = u.grabK;
    tx = lerp(tx, L.hx * 0.7 + L.side * len * 0.1 * Math.sin(w * 0.7), k);
    ty = lerp(ty, L.hy + len * (0.3 + 0.12 * Math.sin(w)), k);
    tz = lerp(tz, L.hz + len * (0.62 + 0.12 * Math.cos(w)), k);
  }
  if (curl > 0) {
    // dead arthropods fold their legs in under the thorax
    const tw = 0.06 * len * Math.sin(u.lifeT * 31 + li * 1.7) * (1 - curl);
    tx = lerp(tx, L.hx * 0.55 + L.side * len * 0.16 + tw, curl);
    ty = lerp(ty, L.hy - len * 0.34, curl);
    tz = lerp(tz, L.hz * 0.8 + tw, curl);
  }
  solveLeg(u.world, L, P, q, tx, ty, tz);
}

function tailRotation(u: Unit, i: number, rig: Rig, dt: number, clock: number, seed: number, curl: number, waveK: number, waveA: number, waveP: number): void {
  const n = rig.nodes[i], T = u.tune;
  if (u.trail) {
    // follow the path the head took, and the same vertical wave further along
    const back = rig.nodes[rig.body].rz - n.rz;
    const seg = 0.6;
    trailAt(u, back * u.scale);
    const ax = tp[0], ay = tp[1], az = tp[2];
    trailAt(u, (back + seg) * u.scale);
    const dx = ax - tp[0], dz = az - tp[2];
    const yaw = dx * dx + dz * dz > 1e-8 ? Math.atan2(dx, dz) : u.tailYaw[i];
    u.tailYaw[i] = yaw;
    const parentTail = n.depth > 0 ? u.tailYaw[n.parent] : u.yaw;
    const slope = Math.atan2(ay - tp[1], seg * u.scale);
    const wave = (d: number): number => -Math.atan(waveA * waveK * Math.cos(waveP - d * waveK));
    const pback = n.depth > 0 ? rig.nodes[rig.body].rz - rig.nodes[n.parent].rz : 0;
    const ripple = T.tailWave * (1 - u.burrowK) * Math.sin(clock * 3.4 - n.depth * 1.15 + seed);
    let px = n.depth > 0 ? wave(back) - wave(pback) : wave(back) - u.bodyPitch;
    if (n.depth === 0) px -= slope;
    eulerYXZ(clamp(wrapPi(yaw - parentTail), -0.45, 0.45) + ripple - (n.depth ? 0.6 * T.tailWave * (1 - u.burrowK) * Math.sin(clock * 3.4 - (n.depth - 1) * 1.15 + seed) : 0), clamp(px, -0.9, 0.9) + curl * 0.3, 0);
    return;
  }
  const w = clock * 2.1 + seed - n.depth * 0.85;
  if (n.hanging) {
    const drag = clamp(u.speed * 0.055, 0, 0.42) + clamp(u.vy * 0.05, -0.2, 0.2);
    const own = i * 1.7;
    const sway = T.tailWave * (0.7 + 0.3 * n.depth);
    const first = n.depth === 0 ? -u.bodyPitch : 0;
    eulerYXZ(0, first + drag * (n.depth === 0 ? 1 : 0.45) + sway * Math.sin(w + own) + curl * 0.35, (n.depth === 0 ? -u.bodyRoll : 0) + sway * 0.8 * Math.sin(w * 0.83 + own * 1.3 + 1) - clamp(u.yawRate * 0.1, -0.3, 0.3));
    return;
  }
  const parentYaw = n.depth > 0 ? u.tailYaw[n.parent] : u.yaw;
  const lag = wrapPi(u.tailYaw[i] - parentYaw) * Math.exp(-T.tailLag * dt);
  const clamped = clamp(lag, -0.55, 0.55);
  u.tailYaw[i] = parentYaw + clamped;
  const gait = rig.legs.length ? 0.05 * Math.sin(u.phase * TAU - n.depth * 0.9) * clamp01(u.speed) : 0;
  eulerYXZ(
    clamped + T.tailWave * (0.5 + 0.35 * n.depth) * Math.sin(w) + gait,
    0.45 * T.tailWave * Math.sin(w * 0.77 + 1.1) + (n.depth === 0 ? -u.bodyPitch * 0.6 : 0) - u.leanX * 0.4 + curl * 0.35,
    0,
  );
}
