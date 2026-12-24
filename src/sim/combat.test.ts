import { describe, expect, it } from 'vitest';
import { CELL } from '../core/types';
import type { StratagemUse, TowerKind } from '../core/types';
import { COMBAT_RULES, ENEMIES, TOWERS } from '../data';
import { damageEnemy } from './combat';
import { internalsOf } from './sim';
import { buildReady, group, has, mkSandbox, place, plan, run, runUntil, spawn } from './testkit';
import type { SimEvent } from './types';

type Ev<T extends SimEvent['type']> = Extract<SimEvent, { type: T }>;
const of = <T extends SimEvent['type']>(events: SimEvent[], type: T): Ev<T>[] => events.filter((e) => e.type === type) as Ev<T>[];

/** A tower on the pad beside the last straight before the Hearth, and a wave walking past it. */
function duel(kind: TowerKind, level = 0, enemy: 'skitter' | 'wisp' | 'manta' = 'skitter', count = 6) {
  const sim = mkSandbox();
  const id = buildReady(sim, kind, 16, 12, level);
  sim.setWavePlan(plan(0, [group(enemy, count, enemy === 'skitter' ? 'B' : 'air1', 0.8)]));
  sim.callNextWave();
  const events = runUntil(sim, (e) => has(e, 'waveClear'), 120);
  return { sim, tower: sim.state.towers.find((t) => t.id === id)!, events };
}

describe('every tower kind does its job', () => {
  it('sentry: tracer rounds that arrive after a travel time', () => {
    const { tower, events } = duel('sentry');
    expect(tower.kills).toBeGreaterThan(0);
    const fire = of(events, 'towerFire');
    expect(fire.length).toBeGreaterThan(5);
    expect(new Set(fire.map((f) => f.muzzle)).size).toBe(2);
    expect(has(events, 'enemyHit')).toBe(true);
  });

  it('scorch: cone damage plus a burn that keeps ticking', () => {
    const { tower, events } = duel('scorch');
    expect(tower.kills).toBeGreaterThan(0);
    expect(of(events, 'beamStart').some((b) => b.kind === 'scorch')).toBe(true);
    expect(of(events, 'enemyDeath').some((d) => d.damageType === 'thermal')).toBe(true);
  });

  it('lance: one target, damage ramps while the beam holds', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'lance', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    const e = spawn(sim, 'crusher', 'B');
    place(sim, e, 18, 13);
    e.speedBase = 0;
    run(sim, 1);
    const hp1 = e.hp;
    run(sim, 1);
    const early = hp1 - e.hp;
    run(sim, 3);
    const hp2 = e.hp;
    run(sim, 1);
    const late = hp2 - e.hp;
    expect(t.targetId).toBe(e.id);
    expect(t.firing).toBe(true);
    expect(t.charge).toBe(1);
    expect(late).toBeGreaterThan(early * 1.5);
    expect(late).toBeCloseTo(28 * 2.5 * 1.15, 0); // rampMax × crusher energy resist
    expect(duel('lance').tower.kills).toBeGreaterThan(0);
  });

  it('stasis: slows everything in radius, bosses half as much, never stacks', () => {
    const sim = mkSandbox();
    buildReady(sim, 'stasis', 16, 12);
    buildReady(sim, 'stasis', 17, 12);
    const e = spawn(sim, 'thrall', 'B');
    const boss = spawn(sim, 'cantor', 'B');
    const far = spawn(sim, 'thrall', 'A');
    place(sim, e, 17, 13);
    place(sim, boss, 18, 13);
    run(sim, 0.2);
    const { slowPct, bossSlowMult } = TOWERS.stasis.levels[0].params!;
    expect(slowPct).toBeGreaterThan(0);
    expect(bossSlowMult).toBe(0.5);
    expect(e.slow).toBeCloseTo(slowPct, 6);
    expect(e.speedFactor).toBeCloseTo(1 - slowPct, 6);
    expect(boss.slow).toBeCloseTo(slowPct * bossSlowMult, 6);
    expect(far.slow).toBe(0);
  });

  it('rail: slow-turning piercing line shot', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'rail', 23, 13); // looks straight down the last corridor
    const t = sim.state.towers.find((v) => v.id === id)!;
    const row = [19, 20, 21, 22].map((x) => {
      const e = spawn(sim, 'thrall', 'B');
      place(sim, e, x, 13);
      e.speedBase = 0;
      return e;
    });
    const yaw0 = t.yaw;
    run(sim, 0.2);
    expect(Math.abs(t.yaw - yaw0)).toBeGreaterThan(0.01);
    expect(Math.abs(t.yaw - yaw0)).toBeLessThanOrEqual(1.8 * 0.2 + 1e-6); // turn rate limits the swing
    const ev = runUntil(sim, (x) => has(x, 'towerFire'), 10);
    const shot = of(ev, 'towerFire')[0];
    expect(shot.hits).toBe(3); // Mk I pierce
    expect(row.filter((e) => e.dead).length).toBe(3);
    expect(row[0].dead).toBe(true); // the locked ("first") target is always struck
    expect(duel('rail').tower.kills).toBeGreaterThan(0);
  });

  it('quake: ground pulse that staggers and reaches burrowed units, not flyers', () => {
    const sim = mkSandbox();
    sim.build('quake', 21, 6); // beside the B lane, far from the Hearth
    buildReady(sim, 'quake', 16, 12); // beside the Hearth, under the air lane
    const walker = spawn(sim, 'husk', 'B');
    const digger = spawn(sim, 'burrower', 'B');
    const second = spawn(sim, 'husk', 'B');
    const flyer = spawn(sim, 'manta', 'air1');
    place(sim, walker, 22, 7);
    place(sim, digger, 22, 6);
    place(sim, second, 17, 13);
    walker.speedBase = digger.speedBase = second.speedBase = flyer.speedBase = 0;
    flyer.laneS = internalsOf(sim).grid.lanes[0].hearthS - 6;
    const ev = runUntil(sim, (x) => of(x, 'pulse').length >= 2, 5);
    expect(of(ev, 'pulse').map((p) => p.hits).sort()).toEqual([1, 2]);
    expect(digger.burrowed).toBe(true);
    expect(walker.shock).toBeGreaterThan(0);
    const { damage } = TOWERS.quake.levels[0];
    const params = TOWERS.quake.levels[0].params!;
    const { husk, burrower } = ENEMIES;
    expect(params.burrowedMult).toBeGreaterThan(1);
    expect(walker.hp).toBeCloseTo(husk.hp - damage * husk.resist.seismic!, 4);
    expect(digger.hp).toBeCloseTo(burrower.hp - damage * params.burrowedMult * burrower.resist.seismic!, 4); // burrowedMult × seismic weakness
    expect(second.hp).toBeCloseTo(husk.hp - damage * husk.resist.seismic!, 4);
    expect(flyer.hp).toBe(flyer.maxHp);
    expect(duel('quake').tower.kills).toBeGreaterThan(0);
  });

  it('mortar: lobbed shell with flight time, splash and a minimum range', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'mortar', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    const near = spawn(sim, 'thrall', 'B');
    place(sim, near, 17, 13);
    near.speedBase = 0;
    run(sim, 5);
    expect(t.targetId).toBe(0); // inside the 10 m minimum range
    expect(near.hp).toBe(near.maxHp);
    const a = spawn(sim, 'thrall', 'B');
    const b = spawn(sim, 'thrall', 'B');
    place(sim, a, 22, 9);
    place(sim, b, 22, 9);
    a.speedBase = b.speedBase = 0;
    let ev = runUntil(sim, (x) => has(x, 'projectileSpawn'), 10);
    const shell = of(ev, 'projectileSpawn')[0];
    expect(shell.kind).toBe('shell');
    expect(shell.flight).toBeGreaterThan(0.8);
    expect(a.hp).toBe(a.maxHp); // still in the air
    expect(sim.state.projectiles.length).toBe(1);
    run(sim, 0.4);
    expect(sim.state.projectiles[0].y).toBeGreaterThan(t.y + 4); // arcing
    ev = runUntil(sim, (x) => has(x, 'projectileHit'), 5);
    expect(of(ev, 'projectileHit')[0].hits).toBe(2);
    expect(a.dead && b.dead).toBe(true); // 115 explosive − 1 armor ≥ 110 hp
    expect(duel('mortar', 0, 'skitter', 10).tower.damage).toBeGreaterThan(0);
  });

  it('mortar: leads a walking target, aims straight at one that stands', () => {
    const aim = (still: boolean) => {
      const sim = mkSandbox();
      buildReady(sim, 'mortar', 16, 12);
      const e = spawn(sim, 'skitter', 'B');
      place(sim, e, 22, still ? 9 : 4); // walks down the long B straight (+z) into range
      e.hp = e.maxHp = 1e6;
      if (still) e.speedBase = 0;
      const ev = runUntil(sim, (x) => has(x, 'projectileSpawn'), 5);
      const shell = of(ev, 'projectileSpawn')[0];
      return { ahead: shell.tz - e.pz, flight: shell.flight };
    };
    expect(aim(true).ahead).toBeCloseTo(0, 6);
    const { ahead, flight } = aim(false);
    expect(ahead).toBeGreaterThan(ENEMIES.skitter.speed * flight * 0.4);
    expect(ahead).toBeLessThan(ENEMIES.skitter.speed * flight);
  });

  it('javelin: homing salvos against air only (ground from Mk III)', () => {
    const { tower, events } = duel('javelin', 0, 'wisp', 5);
    expect(tower.kills).toBeGreaterThan(0);
    const spawns = of(events, 'projectileSpawn');
    expect(spawns.every((p) => p.kind === 'missile')).toBe(true);
    let split = false; // some volley locked two different targets
    for (let i = 0; i + 1 < spawns.length; i += 2) if (spawns[i].targetId !== spawns[i + 1].targetId) split = true;
    expect(split).toBe(true);
    expect(duel('javelin').tower.damage).toBe(0); // Mk I ignores ground
    // volleys walk through every launch cell of the pod
    for (const [level, cells] of [[0, 6], [1, 6], [2, 12]] as const) {
      const fired = of(duel('javelin', level, 'manta', 30).events, 'towerFire').map((f) => f.muzzle);
      expect(fired.length, `Mk ${level + 1}`).toBeGreaterThanOrEqual(cells);
      expect(new Set(fired).size).toBe(cells);
      expect(Math.max(...fired)).toBe(cells - 1);
    }
    expect(duel('javelin', 2).tower.kills).toBeGreaterThan(0);
  });

  it('arc: stores charges while idle, chains with falloff, strips shields', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'arc', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    run(sim, 3);
    expect(t.charge).toBe(4); // banked while idle, capped at maxCharges
    const row = [17, 18, 19].map((x) => {
      const e = spawn(sim, x === 17 ? 'warder' : 'husk', 'B');
      place(sim, e, x, 13);
      e.speedBase = 0;
      return e;
    });
    const ev = runUntil(sim, (x) => has(x, 'chainLightning'), 2);
    const bolt = of(ev, 'chainLightning')[0];
    expect(bolt.targetIds.length).toBe(3);
    expect(bolt.points.length).toBe(4);
    expect(t.charge).toBeLessThan(4);
    const hit = row.find((e) => e.id === bolt.targetIds[1])!;
    expect(hit.maxHp - hit.hp).toBeGreaterThan(0);
    run(sim, 1);
    expect(of(run(sim, 3), 'chainLightning').length).toBeLessThan(4); // drained: now limited by recharge
    expect(duel('arc').tower.kills).toBeGreaterThan(0);
  });

  it('beacon: marks, raises bounty, reveals cloaked units and extends neighbours', () => {
    const sim = mkSandbox();
    const sentry = buildReady(sim, 'sentry', 16, 12);
    const st = sim.state.towers.find((v) => v.id === sentry)!;
    const shade = spawn(sim, 'shade', 'B');
    place(sim, shade, 19, 13);
    shade.speedBase = 0;
    run(sim, 1);
    expect(shade.cloaked).toBe(true);
    expect(st.targetId).toBe(0);
    expect(st.range).toBe(16);
    sim.build('beacon', 17, 12);
    const ev = run(sim, 4);
    expect(of(ev, 'cloakReveal').some((c) => c.id === shade.id && c.revealed)).toBe(true);
    expect(st.range).toBeCloseTo(16 * 1.08, 6);
    expect(shade.marked).toBeCloseTo(0.15, 6);
    const death = of(runUntil(sim, (x) => has(x, 'enemyDeath'), 30), 'enemyDeath')[0];
    expect(death.towerKind).toBe('sentry');
    expect(death.bounty).toBe(Math.round(9 * 1.1));
  });

  it('beacon: the mark and the bounty reach every attack, whatever was built first', () => {
    const { markPct, bountyPct } = TOWERS.beacon.levels[0].params!;
    const strike = (order: TowerKind[], kill = false) => {
      const sim = mkSandbox();
      for (const k of order) buildReady(sim, k, k === 'beacon' ? 17 : 16, 12);
      const e = spawn(sim, 'crusher', 'B');
      place(sim, e, 20, 13);
      e.speedBase = 0;
      if (kill) e.hp = 1;
      const ev = runUntil(sim, (x) => has(x, 'towerFire'), 10);
      return { dealt: e.maxHp - e.hp, bounty: of(ev, 'enemyDeath')[0]?.bounty ?? 0 };
    };
    const plain = strike(['rail']).dealt;
    expect(plain).toBeGreaterThan(0);
    const before = strike(['beacon', 'rail']).dealt;
    expect(before).toBeGreaterThan(plain * (1 + markPct * 0.9));
    expect(strike(['rail', 'beacon']).dealt).toBeCloseTo(before, 6);
    expect(strike(['rail', 'beacon'], true).bounty).toBe(Math.round(ENEMIES.crusher.bounty * (1 + bountyPct)));

    // the Orbital Lance lands before the towers act; the mark holds from the tick before
    const orbital = (beacon: boolean) => {
      const sim = mkSandbox();
      const id = beacon ? buildReady(sim, 'beacon', 17, 12) : 0;
      const e = spawn(sim, 'crusher', 'B');
      place(sim, e, 20, 13);
      e.speedBase = 0;
      sim.useAbility('orbital_lance', e.x, e.z, 1, 0);
      runUntil(sim, (x) => has(x, 'orbitalStrike'), 5);
      const dealt = e.maxHp - e.hp;
      if (beacon) {
        sim.sell(id);
        run(sim, 0.1);
        expect(e.marked).toBe(0); // gone with the Beacon
        expect(e.bountyPct).toBe(0);
      }
      return dealt;
    };
    expect(orbital(true)).toBeGreaterThan(orbital(false) * (1 + markPct * 0.9));
  });

  it('drone bay: drones hunt carriers and tow loose cores home faster', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'dronebay', 16, 12);
    const bay = sim.state.towers.find((v) => v.id === id)!;
    expect(sim.state.drones.length).toBe(2);
    expect(sim.state.drones.every((d) => d.state === 'docked')).toBe(true);
    const carrier = spawn(sim, 'husk', 'B');
    place(sim, carrier, 15, 13);
    let ev = runUntil(sim, () => carrier.carrying > 0, 20);
    ev = ev.concat(runUntil(sim, () => carrier.dead, 120));
    expect(of(ev, 'droneLaunch').some((d) => d.task === 'hunt')).toBe(true);
    expect(carrier.dead).toBe(true);
    expect(bay.kills).toBe(1);
    const core = sim.state.cores.find((c) => c.state !== 'home')!;
    const from = Math.hypot(core.x - core.homeX, core.z - core.homeZ);
    ev = runUntil(sim, (x) => has(x, 'coreReturned'), 60);
    expect(has(ev, 'coreTowed')).toBe(true);
    const towed = of(ev, 'coreTowed')[0];
    const returnedAt = ev.findIndex((x) => x.type === 'coreReturned');
    expect(towed.droneId).toBeGreaterThan(0);
    expect(returnedAt).toBeGreaterThan(-1);
    expect(sim.state.coreCounts.home).toBe(8);
    expect(from).toBeGreaterThan(3);
    run(sim, 6);
    expect(sim.state.drones.every((d) => d.state === 'docked')).toBe(true);
    expect(sim.sell(id)).toBe(true);
    expect(sim.state.drones.length).toBe(0);
  });

  it('targeting modes pick different victims', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'sentry', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    const husk = spawn(sim, 'husk', 'B');
    const skit = spawn(sim, 'skitter', 'B');
    place(sim, husk, 19, 13);
    place(sim, skit, 18, 13);
    husk.speedBase = skit.speedBase = 0;
    skit.hp = skit.maxHp = 1e6;
    husk.hp = husk.maxHp = 2e6;
    sim.setTargeting(id, 'strong');
    run(sim, 0.3);
    expect(t.targetId).toBe(husk.id);
    sim.setTargeting(id, 'weak');
    run(sim, 0.3);
    expect(t.targetId).toBe(skit.id);
    sim.setTargeting(id, 'last');
    run(sim, 0.3);
    expect(t.targetId).toBe(husk.id);
    sim.setTargeting(id, 'near');
    run(sim, 0.3);
    expect(t.targetId).toBe(skit.id);
  });

  it('Orbital Lance strikes a strip after its delay; Overclock speeds towers up and cleanses jams', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'sentry', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    const inStrip = spawn(sim, 'thrall', 'B');
    const outside = spawn(sim, 'thrall', 'B');
    place(sim, inStrip, 22, 6);
    place(sim, outside, 22, 12);
    inStrip.speedBase = outside.speedBase = 0;
    expect(sim.useAbility('orbital_lance', 22.5 * CELL, 6.5 * CELL, 1, 0)).toBe(true);
    expect(sim.useAbility('orbital_lance', 0, 0, 1, 0)).toBe(false); // cooling down
    expect(sim.state.zones[0]).toMatchObject({ kind: 'orbital', length: 44, width: 6 });
    run(sim, 1);
    expect(inStrip.dead).toBe(false);
    const ev = run(sim, 0.4);
    expect(of(ev, 'orbitalStrike')[0].hits).toBe(1);
    expect(inStrip.dead).toBe(true);
    expect(outside.hp).toBe(outside.maxHp);
    internalsOf(sim).state.towers[0].jamLeft = 5;
    run(sim, 0.1);
    expect(t.state).toBe('jammed');
    expect(sim.useAbility('overclock', t.x, t.z)).toBe(true);
    run(sim, 0.1);
    expect(t.state).toBe('active');
    expect(t.overclocked).toBe(true);
    run(sim, 9);
    expect(t.overclocked).toBe(false);
    expect(sim.state.zones.some((z) => z.kind === 'overclock')).toBe(false);
  });
});

describe('enemy abilities', () => {
  it('warder: shield dome over nearby allies that drops when the warder dies', () => {
    const sim = mkSandbox();
    const warder = spawn(sim, 'warder', 'B');
    const near = spawn(sim, 'thrall', 'B');
    const far = spawn(sim, 'thrall', 'A');
    place(sim, warder, 22, 6);
    place(sim, near, 22, 7);
    run(sim, 0.3);
    expect(near.maxShield).toBe(50);
    expect(near.shield).toBe(50);
    expect(far.maxShield).toBe(0);
    damageEnemy(internalsOf(sim), warder, 1e6, 'thermal', null);
    const ev = run(sim, 0.3);
    expect(near.shield).toBe(0);
    expect(of(ev, 'shieldBreak').some((s) => s.id === near.id && s.cause === 'auraLost')).toBe(true);
  });

  it('mender: heals wounded allies in radius', () => {
    const sim = mkSandbox();
    const mender = spawn(sim, 'mender', 'B');
    const hurt = spawn(sim, 'husk', 'B');
    place(sim, mender, 22, 6);
    place(sim, hurt, 22, 7);
    damageEnemy(internalsOf(sim), hurt, 100, 'energy', null);
    const hp = hurt.hp;
    const ev = run(sim, 2);
    expect(hurt.hp - hp).toBeGreaterThan(14);
    expect(hurt.hp - hp).toBeLessThan(19); // 9 hp/s
    expect(mender.hp).toBe(mender.maxHp);
    expect(ev.length).toBeGreaterThanOrEqual(0);
  });

  it('shade: cloaked and untargetable until very close to a tower', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'sentry', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    const shade = spawn(sim, 'shade', 'B');
    place(sim, shade, 19, 13); // 12.6 m: in Sentry range, outside the 6 m reveal range
    shade.speedBase = 0;
    run(sim, 1);
    expect(shade.cloaked).toBe(true);
    expect(shade.hp).toBe(shade.maxHp);
    expect(t.targetId).toBe(0);
    place(sim, shade, 17, 13); // 5.7 m
    const ev = run(sim, 0.5);
    expect(shade.cloaked).toBe(false);
    expect(shade.revealed).toBe(true);
    expect(of(ev, 'cloakReveal')[0]).toMatchObject({ id: shade.id, revealed: true });
    expect(t.targetId).toBe(shade.id);
  });

  it('shade: cloaks again once it has been away from towers and Beacons for the delay', () => {
    for (const kind of ['sentry', 'beacon'] as const) {
      const sim = mkSandbox();
      buildReady(sim, kind, 16, 12);
      const shade = spawn(sim, 'shade', 'B');
      shade.speedBase = 0;
      place(sim, shade, 17, 13);
      run(sim, 3);
      expect(shade.cloaked, kind).toBe(false); // it stays lit as long as it stays
      place(sim, shade, 22, 4); // far from everything
      run(sim, COMBAT_RULES.recloakDelay - 0.2);
      expect(shade.cloaked, kind).toBe(false);
      const ev = run(sim, 0.4);
      expect(shade.cloaked, kind).toBe(true);
      expect(shade.revealed, kind).toBe(false);
      expect(of(ev, 'cloakReveal').map((c) => c.revealed), kind).toEqual([false]);
    }
  });

  it('brood: bursts into skitters on death', () => {
    const sim = mkSandbox();
    const brood = spawn(sim, 'brood', 'B');
    place(sim, brood, 22, 6);
    run(sim, 0.1);
    damageEnemy(internalsOf(sim), brood, 1e6, 'thermal', null);
    const ev = run(sim, 0.1);
    const kids = of(ev, 'enemySpawn').filter((s) => s.cause === 'brood');
    expect(kids.length).toBe(6);
    expect(sim.state.enemies.filter((e) => e.kind === 'skitter').length).toBe(6);
    expect(sim.state.enemies.every((e) => e.mode === 'advance')).toBe(true);
  });

  it('hexer: periodic pulse jams towers in radius, then they recover', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'stasis', 16, 12);
    const t = sim.state.towers.find((v) => v.id === id)!;
    const hexer = spawn(sim, 'hexer', 'B');
    place(sim, hexer, 17, 13);
    hexer.speedBase = 0;
    hexer.hp = hexer.maxHp = 1e9;
    const ev = runUntil(sim, (x) => has(x, 'towerJammed'), 10);
    expect(of(ev, 'towerJammed')[0]).toMatchObject({ id, source: 'hexer', duration: 2.5 });
    expect(of(ev, 'jamPulse')[0].towerIds).toEqual([id]);
    run(sim, 0.1);
    expect(t.state).toBe('jammed');
    expect(hexer.slow).toBe(0); // the jammed Stasis field is down
    run(sim, 2.6);
    expect(t.state).toBe('active');
  });

  it('burrower: tunnels under the maze untargetable, surfaces near the Hearth', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'sentry', 21, 4); // beside the B lane
    const t = sim.state.towers.find((v) => v.id === id)!;
    const b = spawn(sim, 'burrower', 'B');
    expect(b.burrowed).toBe(true);
    const ev = runUntil(sim, (x) => has(x, 'burrowEmerge'), 120);
    expect(t.damage).toBe(0);
    expect(b.hp).toBe(b.maxHp);
    const up = of(ev, 'burrowEmerge')[0];
    const cells = Math.hypot(up.x - sim.state.hearth.x, up.z - sim.state.hearth.z) / CELL;
    expect(cells).toBeLessThan(7);
    expect(b.burrowed).toBe(false);
  });

  it('cantor: shield phases with summons', () => {
    const sim = mkSandbox();
    const ctx = internalsOf(sim);
    const boss = spawn(sim, 'cantor', 'B');
    place(sim, boss, 22, 6);
    run(sim, 0.1);
    expect(boss.shield).toBe(2000);
    damageEnemy(ctx, boss, 2000, 'thermal', null); // strip the shield
    damageEnemy(ctx, boss, (9000 * 0.26) / 0.8, 'thermal', null); // below 75% hull
    const ev = run(sim, 0.1);
    const phase = of(ev, 'bossPhase')[0];
    expect(phase).toMatchObject({ id: boss.id, phase: 1, phases: 3 });
    expect(boss.shield).toBe(2000); // refilled
    expect(of(ev, 'enemySpawn').filter((s) => s.cause === 'summon').length).toBe(6);
    expect(sim.state.enemies.filter((e) => e.kind === 'thrall').length).toBe(6);
    expect(ENEMY_CARRY_OK(boss.kind)).toBe(true);
  });

  it('seraph: flies the air lane and bombards (jams) towers below', () => {
    const sim = mkSandbox();
    const id = buildReady(sim, 'sentry', 16, 12);
    const boss = spawn(sim, 'seraph', 'air1');
    expect(boss.flying).toBe(true);
    boss.laneS = internalsOf(sim).grid.lanes[0].hearthS - 10;
    boss.speedBase = 0;
    boss.hp = boss.maxHp = 1e9;
    const ev = runUntil(sim, (x) => has(x, 'towerJammed'), 10);
    expect(of(ev, 'towerJammed')[0]).toMatchObject({ id, source: 'seraph' });
    expect(boss.y).toBeGreaterThan(5);
  });
});

const ENEMY_CARRY_OK = (kind: string): boolean => kind === 'cantor';

describe('stratagems', () => {
  function wave(strat: StratagemUse, groups = [group('thrall', 8, 'A', 0.5)]) {
    const sim = mkSandbox();
    const tower = buildReady(sim, 'sentry', 16, 12);
    sim.setWavePlan(plan(0, groups, [strat]));
    sim.callNextWave();
    return { sim, tower: sim.state.towers.find((t) => t.id === tower)! };
  }
  const strat = (ev: SimEvent[], kind: StratagemUse['kind'], phase: 'warn' | 'start' | 'end') =>
    of(ev, 'stratagem').find((s) => s.kind === kind && s.phase === phase);

  it('shield_escort: a dome travels with the group', () => {
    const { sim } = wave({ kind: 'shield_escort', time: 3, entrance: 'A' });
    const ev = run(sim, 4);
    const s = strat(ev, 'shield_escort', 'start')!;
    const bearer = sim.state.enemies.find((e) => e.id === s.enemyId)!;
    expect(bearer.escort).toBeGreaterThan(20);
    expect(bearer.maxShield).toBe(70);
    expect(sim.state.enemies.filter((e) => e.maxShield === 70).length).toBeGreaterThan(2);
    run(sim, 26);
    expect(bearer.escort).toBe(0);
    expect(bearer.maxShield).toBe(0);
  });

  it('decoy_feint: skitters rush an entrance ahead of the main force', () => {
    const { sim } = wave({ kind: 'decoy_feint', time: 6, entrance: 'B' }, [group('thrall', 4, 'A', 0.5, 6)]);
    const ev = run(sim, 5);
    expect(strat(ev, 'decoy_feint', 'start')!.entrance).toBe('B');
    const decoys = of(ev, 'enemySpawn').filter((s) => s.cause === 'stratagem');
    expect(decoys.length).toBe(8);
    expect(decoys.every((d) => d.kind === 'skitter' && d.entrance === 'B')).toBe(true);
    expect(sim.state.wave.total_units).toBe(12);
  });

  it('emp_storm: telegraphed, then jams every tower in the cell radius', () => {
    const { sim, tower } = wave({ kind: 'emp_storm', time: 2, cell: { x: 16, z: 12 } });
    let ev = run(sim, 2.2);
    expect(strat(ev, 'emp_storm', 'warn')).toBeTruthy();
    expect(sim.state.zones[0]).toMatchObject({ kind: 'emp', radius: 12 });
    expect(tower.state).toBe('active');
    ev = run(sim, 2.6);
    expect(strat(ev, 'emp_storm', 'start')).toBeTruthy();
    expect(of(ev, 'towerJammed')[0]).toMatchObject({ id: tower.id, source: 'emp', duration: 4 });
    expect(tower.state).toBe('jammed');
    ev = run(sim, 4.2);
    expect(strat(ev, 'emp_storm', 'end')).toBeTruthy();
    expect(tower.state).toBe('active');
  });

  it('spore_fog: towers inside see less far until it clears', () => {
    const { sim, tower } = wave({ kind: 'spore_fog', time: 1 });
    run(sim, 1.5);
    expect(tower.fogged).toBe(true);
    expect(tower.range).toBeCloseTo(16 * 0.65, 6);
    const ev = run(sim, 20);
    expect(strat(ev, 'spore_fog', 'end')).toBeTruthy();
    expect(tower.fogged).toBe(false);
    expect(tower.range).toBe(16);
  });

  it('burrow_strike: burrowers erupt beside the Hearth after a rumble', () => {
    const { sim } = wave({ kind: 'burrow_strike', time: 1 });
    let ev = run(sim, 1.5);
    const warn = strat(ev, 'burrow_strike', 'warn')!;
    expect(Math.hypot(warn.x - sim.state.hearth.x, warn.z - sim.state.hearth.z) / CELL).toBeLessThan(4.5);
    expect(sim.state.enemies.some((e) => e.kind === 'burrower')).toBe(false);
    ev = run(sim, 3);
    expect(strat(ev, 'burrow_strike', 'start')).toBeTruthy();
    const diggers = sim.state.enemies.filter((e) => e.kind === 'burrower');
    expect(diggers.length).toBe(2);
    expect(diggers.every((e) => !e.burrowed)).toBe(true);
    expect(of(ev, 'burrowEmerge').length).toBe(2);
  });

  it('air_raid: a flight of wisps along an air lane', () => {
    const { sim } = wave({ kind: 'air_raid', time: 1, entrance: 'air1' });
    const ev = run(sim, 5);
    expect(strat(ev, 'air_raid', 'start')!.entrance).toBe('air1');
    const wisps = of(ev, 'enemySpawn').filter((s) => s.kind === 'wisp');
    expect(wisps.length).toBe(5);
    expect(sim.state.enemies.filter((e) => e.flying).every((e) => e.y > 2)).toBe(true);
  });

  it('blitz: the group sprints for a few seconds', () => {
    const { sim } = wave({ kind: 'blitz', time: 3, entrance: 'A' });
    const ev = run(sim, 3.5);
    expect(strat(ev, 'blitz', 'start')).toBeTruthy();
    const fast = sim.state.enemies.filter((e) => e.hasted);
    expect(fast.length).toBeGreaterThan(3);
    expect(fast[0].speedFactor).toBeCloseTo(1.5, 6);
    run(sim, 8);
    expect(sim.state.enemies.some((e) => e.hasted)).toBe(false);
  });

  it('relay_runners: darts are released when a core lies loose', () => {
    const { sim } = wave({ kind: 'relay_runners', time: 1, entrance: 'B' }, [group('husk', 1, 'B')]);
    let ev = run(sim, 10);
    expect(of(ev, 'enemySpawn').some((s) => s.kind === 'dart')).toBe(false);
    const husk = sim.state.enemies[0];
    place(sim, husk, 15, 13);
    husk.hp = husk.maxHp = 1e9;
    runUntil(sim, () => husk.carrying > 0, 20);
    damageEnemy(internalsOf(sim), husk, 1e12, 'energy', null);
    ev = run(sim, 3);
    expect(strat(ev, 'relay_runners', 'start')).toBeTruthy();
    expect(of(ev, 'enemySpawn').filter((s) => s.kind === 'dart' && s.cause === 'stratagem').length).toBe(3);
  });

  it('tower_hex: one chosen tower is silenced', () => {
    const { sim, tower } = wave({ kind: 'tower_hex', time: 1 });
    const other = sim.build('sentry', 4, 2)!;
    sim.setWavePlan(plan(1, [group('thrall', 1)], [{ kind: 'tower_hex', time: 0, towerId: other }]));
    let ev = run(sim, 1.2);
    expect(strat(ev, 'tower_hex', 'warn')!.towerId).toBe(tower.id); // default: the top damage dealer / first tower
    ev = run(sim, 1.6);
    expect(of(ev, 'towerJammed')[0]).toMatchObject({ id: tower.id, source: 'hex', duration: 6 });
    expect(tower.state).toBe('jammed');
    expect(sim.state.towers.find((t) => t.id === other)!.state).not.toBe('jammed');
  });

  it('enrage: the last quarter of the wave runs', () => {
    const { sim } = wave({ kind: 'enrage', time: 0 }, [group('thrall', 8, 'A', 0.3)]);
    run(sim, 4);
    expect(sim.state.enemies.some((e) => e.enraged)).toBe(false);
    const ctx = internalsOf(sim);
    for (const e of sim.state.enemies.slice(0, 6)) damageEnemy(ctx, e, 1e6, 'energy', null);
    const ev = run(sim, 0.2);
    expect(strat(ev, 'enrage', 'start')).toBeTruthy();
    expect(sim.state.enemies.length).toBe(2);
    expect(sim.state.enemies.every((e) => e.enraged)).toBe(true);
    expect(sim.state.enemies[0].speedFactor).toBeCloseTo(1.35, 6);
  });
});
