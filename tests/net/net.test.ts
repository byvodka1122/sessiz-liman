import { GameSim, type Snapshot } from '../../src/sim/gamesim';
import { ISKELE } from '../../src/level/iskele';
import type { LevelDef } from '../../src/level/leveldef';
import { PhysicsWorld, type Vec3 } from '../../src/sim/physics';
import { PlayerController } from '../../src/sim/player';
import { Btn, emptyInput, type InputFrame } from '../../src/sim/input';
import { encodeSnapshot, decodeSnapshot } from '../../src/net/snapshot';
import { InterpBuffer } from '../../src/net/interp';
import { fakeLink, ManualClock } from '../../src/net/transport';
import { HostSession, GuestSession, buildLevelStatics } from '../../src/net/session';
import { DT } from '../../src/config';
import type { GameEvent } from '../../src/sim/events';

const QUIET: LevelDef = { ...ISKELE, enemies: [] };
const FRAME_MS = 1000 / 60;

async function guestWorld(level: LevelDef, spawn: Vec3) {
  const world = await PhysicsWorld.create();
  buildLevelStatics(world, level);
  world.step();
  return { world, ctrl: new PlayerController(world, spawn) };
}

/** Host ve katılanı aynı sanal saatle 60 Hz yürütür. */
function runPair(clock: ManualClock, host: HostSession, guest: GuestSession | null, seconds: number, guestInput?: (i: number) => InputFrame | null, each?: (i: number) => void) {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    const f = guestInput?.(i);
    if (guest && f) guest.onFrame(f);
    host.tick(null);
    clock.advance(FRAME_MS);
    each?.(i);
  }
}

describe('snapshot codec', () => {
  it('snapshot round-trips within 1 mm', async () => {
    const sim = await GameSim.create(ISKELE, 1);
    sim.addPlayer(0); sim.addPlayer(1);
    for (let i = 0; i < 30; i++) sim.tick();
    const s = sim.snapshot(true);
    const d = decodeSnapshot(encodeSnapshot(s));
    expect(d.tick).toBe(s.tick);
    expect(d.bodies.length).toBe(s.bodies.length);
    for (let i = 0; i < s.bodies.length; i++) {
      const a = s.bodies[i], b = d.bodies[i];
      expect(b.id).toBe(a.id);
      expect(Math.abs(b.p.x - a.p.x)).toBeLessThanOrEqual(0.0006);
      expect(Math.abs(b.p.y - a.p.y)).toBeLessThanOrEqual(0.0006);
      expect(Math.abs(b.p.z - a.p.z)).toBeLessThanOrEqual(0.0006);
      const dotq = Math.abs(a.q.x * b.q.x + a.q.y * b.q.y + a.q.z * b.q.z + a.q.w * b.q.w);
      expect(dotq).toBeGreaterThan(0.9999);
      expect(b.kind).toBe(a.kind);
      expect(b.shape?.kind).toBe(a.shape?.kind);
    }
    expect(d.players[1].move.p.x).toBeCloseTo(s.players[1].move.p.x, 4);
    expect(d.players[1].weapon).toBe(s.players[1].weapon);
    expect(d.enemies.length).toBe(25);
    expect(d.enemies[3].kind).toBe(s.enemies[3].kind);
    expect(d.mission.objective).toBe(s.mission.objective);
    expect(d.ackSeq).toEqual(s.ackSeq);
  });

  it('delta snapshot is < 30% of full for mostly sleeping world', async () => {
    const sim = await GameSim.create(QUIET, 2);
    sim.addPlayer(0);
    for (let i = 0; i < 400; i++) sim.tick(); // her şey yerine otursun
    sim.snapshot(false);
    sim.tick(); sim.tick();
    const full = encodeSnapshot(sim.snapshot(true)).byteLength;
    const delta = encodeSnapshot(sim.snapshot(false)).byteLength;
    expect(delta).toBeLessThan(full * 0.3);
  });
});

describe('InterpBuffer', () => {
  const snap = (tick: number, x: number): Snapshot => ({
    tick, bodies: [{ id: 1, p: { x, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } }], removed: [], players: [], enemies: [],
    mission: { step: 'landing', checkpoint: 'landing', objective: '', doorProgress: 0, timeS: 0 }, ackSeq: [0, 0],
  });

  it('drops stale snapshots', () => {
    const b = new InterpBuffer();
    b.push(snap(10, 1), 1000);
    b.push(snap(8, 99), 1010);
    const s = b.sample(2000)!;
    expect(s.bodies[0].p.x).toBe(1);
  });

  it('interpolates 100 ms behind and extrapolates at most 250 ms', () => {
    const b = new InterpBuffer();
    // tick başına 1 m hareket; 2 tick (33 ms) arayla gelir
    for (let t = 0; t <= 20; t += 2) b.push(snap(t, t), 1000 + t * FRAME_MS);
    const now = 1000 + 20 * FRAME_MS;
    const s = b.sample(now)!;
    expect(s.bodies[0].p.x).toBeCloseTo(20 - 6, 0); // 100 ms = 6 tick geriden
    const far = b.sample(now + 2000)!;
    expect(far.bodies[0].p.x).toBeLessThanOrEqual(20 + 15 + 0.01); // 250 ms = 15 tick
  });
});

describe('sessions over a fake link', () => {
  it('full snapshot on late join', async () => {
    const clock = new ManualClock();
    const [hostT, guestT] = fakeLink({ latencyMs: 60, lossPct: 0, jitterMs: 0, clock });
    const sim = await GameSim.create(ISKELE, 3);
    sim.addPlayer(0);
    const host = new HostSession(sim, hostT, { now: () => clock.now() });
    // 30 s oyna: bir sandık kır, bir düşman öldür, kapıyı aç
    const target = ISKELE.props.findIndex((p) => p.kind === 'crate');
    expect(target).toBeGreaterThanOrEqual(0);
    sim.jumpTo('warehouse'); // kapı açılır
    const e0 = sim.enemies[0];
    e0.health.damage(1000);
    sim.debugKill(e0);
    sim.debugBreakFirst('crate');
    runPair(clock, host, null, 30);
    const guestSpawn = ISKELE.checkpoints.warehouse[1];
    const { world, ctrl } = await guestWorld(ISKELE, guestSpawn);
    const guest = new GuestSession(guestT, ctrl, { world, now: () => clock.now() });
    runPair(clock, host, guest, 1, (i) => ({ ...emptyInput(i + 1) }));
    const hv = sim.snapshot(true);
    const gv = guest.view(clock.now())!;
    expect(gv).not.toBeNull();
    const hostIds = new Set(hv.bodies.map((b) => b.id));
    const guestIds = new Set(gv.bodies.map((b) => b.id));
    expect([...guestIds].sort()).toEqual([...hostIds].sort());
    const byId = new Map(gv.bodies.map((b) => [b.id, b]));
    let worst = 0;
    for (const b of hv.bodies) {
      const g = byId.get(b.id)!;
      worst = Math.max(worst, Math.hypot(g.p.x - b.p.x, g.p.y - b.p.y, g.p.z - b.p.z));
    }
    expect(worst).toBeLessThan(0.01 + 0.05); // uyuyan dünya ±1 cm; hâlâ yuvarlanan birkaç parça için küçük pay
    expect(gv.enemies.find((e) => e.id === e0.id)!.state).toBe('dead');
    expect(gv.mission.step).toBe('warehouse');
  }, 60_000);

  it('survives 2% loss at 150 ms', async () => {
    const clock = new ManualClock();
    const [hostT, guestT] = fakeLink({ latencyMs: 150, lossPct: 2, jitterMs: 20, clock, seed: 11 });
    const sim = await GameSim.create(QUIET, 4);
    sim.addPlayer(0);
    const host = new HostSession(sim, hostT, { now: () => clock.now() });
    const spawn = QUIET.checkpoints.landing[1];
    const { world, ctrl } = await guestWorld(QUIET, spawn);
    const guest = new GuestSession(guestT, ctrl, { world, now: () => clock.now() });
    runPair(clock, host, guest, 0.5); // bağlan
    let seq = 0, worstJump = 0;
    let last: Vec3 | null = null;
    const move = (i: number): InputFrame => {
      // iskelede kare çiz, ara ara koş; son 2 s dur
      if (i > 18 * 60) return { ...emptyInput(++seq) };
      const phase = Math.floor(i / 90) % 4;
      const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
      return { ...emptyInput(++seq), moveX: dirs[phase][0] * 0.9, moveZ: dirs[phase][1] * 0.9, buttons: i % 300 < 120 ? Btn.Run : 0 };
    };
    runPair(clock, host, guest, 20, move, () => {
      const v = guest.view(clock.now());
      const me = v?.players.find((p) => p.slot === 1);
      if (!me) return;
      if (last) worstJump = Math.max(worstJump, Math.hypot(me.move.p.x - last.x, me.move.p.z - last.z));
      last = { ...me.move.p };
    });
    expect(worstJump).toBeLessThan(0.3);
    const hp = sim.player(1)!.controller.position();
    const gp = guest.view(clock.now())!.players.find((p) => p.slot === 1)!.move.p;
    expect(Math.hypot(hp.x - gp.x, hp.z - gp.z)).toBeLessThan(0.1);
  }, 120_000);

  for (const lagComp of [true, false]) {
    it(`guest shot ${lagComp ? 'resolved with' : 'misses without'} lag compensation`, async () => {
      const level: LevelDef = {
        ...ISKELE,
        statics: [{ at: { x: 0, y: -0.5, z: 0 }, half: { x: 30, y: 0.5, z: 30 }, material: 'concrete', tag: 'ground' }],
        props: [], coverPoints: [],
        enemies: [{ kind: 'rifleman', zone: 'containers', at: { x: -8, y: 0, z: 10 }, patrol: [{ x: -8, y: 0, z: 10 }, { x: 12, y: 0, z: 10 }] }],
        checkpoints: { ...ISKELE.checkpoints, landing: [{ x: 20, y: 0, z: -20 }, { x: 0, y: 0, z: -5 }] },
      };
      const clock = new ManualClock();
      const [hostT, guestT] = fakeLink({ latencyMs: 150, lossPct: 0, jitterMs: 0, clock });
      const sim = await GameSim.create(level, 5);
      const host = new HostSession(sim, hostT, { now: () => clock.now(), lagCompensation: lagComp });
      const { world, ctrl } = await guestWorld(level, level.checkpoints.landing[1]);
      const guest = new GuestSession(guestT, ctrl, { world, now: () => clock.now() });
      let seq = 0, fired = false;
      const enemy = sim.enemies[0];
      runPair(clock, host, guest, 5, (i) => {
        const v = guest.view(clock.now());
        const ev = v?.enemies[0];
        const me = v?.players.find((p) => p.slot === 1);
        // düşman yolun ortasında koşarken tek atış
        if (!fired && i > 120 && ev && me && ev.p.x > -1 && ev.p.x < 1) {
          fired = true;
          return { ...emptyInput(++seq), aimX: ev.p.x - me.move.p.x, aimZ: ev.p.z - me.move.p.z, aimY: 1.2, buttons: Btn.Fire | Btn.Aim };
        }
        return { ...emptyInput(++seq), aimX: 0, aimZ: 1, buttons: Btn.Aim };
      });
      expect(fired).toBe(true);
      if (lagComp) expect(enemy.health.hp).toBeLessThan(100);
      else expect(enemy.health.hp).toBe(100);
    }, 60_000);
  }

  it('events arrive exactly once in order (break, explode, death)', async () => {
    const clock = new ManualClock();
    const [hostT, guestT] = fakeLink({ latencyMs: 120, lossPct: 5, jitterMs: 30, clock, seed: 3 });
    const sim = await GameSim.create(ISKELE, 6);
    sim.addPlayer(0);
    const host = new HostSession(sim, hostT, { now: () => clock.now() });
    const { world, ctrl } = await guestWorld(ISKELE, ISKELE.checkpoints.landing[1]);
    const guest = new GuestSession(guestT, ctrl, { world, now: () => clock.now() });
    runPair(clock, host, guest, 0.5);
    const hostSeen: GameEvent[] = [];
    const key = (e: GameEvent) => (e.t === 'break' ? `break:${e.id}` : e.t === 'death' ? `death:${e.id}` : e.t === 'explode' ? `explode:${e.at.x.toFixed(2)},${e.at.z.toFixed(2)}` : '');
    host.onLocalEvents((evs) => hostSeen.push(...evs.filter((e) => key(e))));
    // kırmızı varil zinciri ve birkaç düşman
    sim.debugBreakFirst('barrelRed');
    for (const e of sim.enemies.slice(4, 7)) sim.debugKill(e);
    sim.debugBreakFirst('crate');
    let seq = 0;
    runPair(clock, host, guest, 8, () => ({ ...emptyInput(++seq) }));
    const got = guest.events().filter((e) => key(e)).map(key);
    const want = hostSeen.map(key);
    expect(want.length, JSON.stringify(want)).toBeGreaterThanOrEqual(5);
    expect(got).toEqual(want);
    // kırılan nesnelerin parçaları katılanın dünyasında da var
    const hv = sim.snapshot(true);
    const gv = guest.view(clock.now())!;
    const gIds = new Set(gv.bodies.map((b) => b.id));
    expect(hv.bodies.filter((b) => !gIds.has(b.id))).toEqual([]);
  }, 60_000);
});

describe('host keeps the room when the guest drops', () => {
  it("host player's own bullets kill an enemy while lag compensation is on", async () => {
    const level: LevelDef = {
      ...ISKELE,
      statics: [{ at: { x: 0, y: -0.5, z: 0 }, half: { x: 30, y: 0.5, z: 30 }, material: 'concrete', tag: 'ground' }],
      props: [], coverPoints: [],
      enemies: [{ kind: 'rifleman', zone: 'containers', at: { x: 0, y: 0, z: 10 }, patrol: [] }],
      checkpoints: { ...ISKELE.checkpoints, landing: [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }] },
    };
    const clock = new ManualClock();
    const sim = await GameSim.create(level, 7);
    sim.addPlayer(0);
    const host = new HostSession(sim, null, { now: () => clock.now() }); // lagCompensation varsayılan: açık
    const enemy = sim.enemies[0];
    for (let i = 0; i < 120 && enemy.alive; i++) {
      const me = sim.player(0)!.controller.position(), ep = enemy.controller.position();
      host.tick({ ...emptyInput(i + 1), aimX: ep.x - me.x, aimZ: ep.z - me.z, aimY: 1.2, buttons: (i % 6 < 3 ? Btn.Fire : 0) | Btn.Aim });
      clock.advance(FRAME_MS);
    }
    expect(enemy.health.hp).toBeLessThan(100);
    expect(enemy.alive).toBe(false);
  });

  it('guest drops, host continues, a new guest can attach', async () => {
    const clock = new ManualClock();
    const sim = await GameSim.create(QUIET, 5);
    sim.addPlayer(0);
    const host = new HostSession(sim, null, { now: () => clock.now() });
    const joins: boolean[] = [];
    host.onGuest = (j) => joins.push(j);
    runPair(clock, host, null, 0.5); // kimse yokken de oynanır

    const [h1, g1] = fakeLink({ latencyMs: 50, lossPct: 0, jitterMs: 0, clock });
    host.attach(h1);
    const a = await guestWorld(QUIET, QUIET.checkpoints.landing[1]);
    const guest1 = new GuestSession(g1, a.ctrl, { world: a.world, now: () => clock.now() });
    runPair(clock, host, guest1, 1, (i) => emptyInput(i + 1));
    expect(host.guestConnected).toBe(true);
    expect(sim.player(1)).toBeTruthy();

    // bağlantı kopar (sekme kapandı)
    g1.close();
    runPair(clock, host, null, 0.5);
    expect(host.guestConnected).toBe(false);
    expect(sim.player(1)).toBeFalsy();

    // aynı odaya yeniden katıl
    const [h2, g2] = fakeLink({ latencyMs: 50, lossPct: 0, jitterMs: 0, clock });
    host.attach(h2);
    const b = await guestWorld(QUIET, QUIET.checkpoints.landing[1]);
    const guest2 = new GuestSession(g2, b.ctrl, { world: b.world, now: () => clock.now() });
    let seq = 0;
    runPair(clock, host, guest2, 1.5, () => ({ ...emptyInput(++seq), moveZ: -1 }));
    expect(guest2.connected).toBe(true);
    expect(joins).toEqual([true, false, true]);
    expect(sim.player(1)).toBeTruthy();
  }, 60_000);

  it('a third party is refused while a guest is connected', async () => {
    const clock = new ManualClock();
    const sim = await GameSim.create(QUIET, 5);
    sim.addPlayer(0);
    const host = new HostSession(sim, null, { now: () => clock.now() });
    const [h1, g1] = fakeLink({ latencyMs: 30, lossPct: 0, jitterMs: 0, clock });
    host.attach(h1);
    const a = await guestWorld(QUIET, QUIET.checkpoints.landing[1]);
    const guest1 = new GuestSession(g1, a.ctrl, { world: a.world, now: () => clock.now() });
    runPair(clock, host, guest1, 0.5, (i) => emptyInput(i + 1));

    const [h2, g2] = fakeLink({ latencyMs: 30, lossPct: 0, jitterMs: 0, clock });
    host.attach(h2);
    const b = await guestWorld(QUIET, QUIET.checkpoints.landing[1]);
    const intruder = new GuestSession(g2, b.ctrl, { world: b.world, now: () => clock.now() });
    let reason = '';
    intruder.onClosed = (r) => { reason = r; };
    runPair(clock, host, guest1, 0.5, (i) => emptyInput(i + 100));
    expect(reason).toBe('Oda dolu.');
    expect(guest1.connected).toBe(true);
    expect(host.guestConnected).toBe(true);
  }, 60_000);
});
