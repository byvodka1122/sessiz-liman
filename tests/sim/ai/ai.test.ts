import { PhysicsWorld, type Vec3 } from '../../../src/sim/physics';
import { canSee, hears } from '../../../src/sim/ai/perception';
import { scoreCover } from '../../../src/sim/ai/cover';
import { Enemy, type AiContext, type AiTarget } from '../../../src/sim/ai/enemy';
import { PlayerController } from '../../../src/sim/player';
import { spawnProp } from '../../../src/level/props';
import { mulberry32 } from '../../../src/core/rng';
import { DT } from '../../../src/config';
import type { GameEvent } from '../../../src/sim/events';

const ground = (w: PhysicsWorld) =>
  w.add({ shape: { kind: 'box', half: { x: 60, y: 0.5, z: 60 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
const wall = (w: PhysicsWorld, at: Vec3, half: Vec3, material: 'concrete' | 'wood' = 'concrete') =>
  w.add({ shape: { kind: 'box', half }, position: at, material, dynamic: false });
const dist2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

function target(p: PlayerController, idx = 0): AiTarget {
  return { index: idx, entity: p.id, pos: p.position(), eye: p.eye(), alive: true };
}

function run(enemies: Enemy[], ctx: () => AiContext, seconds: number, each?: (t: number, out: ReturnType<Enemy['tick']>[]) => void) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const c = ctx();
    const outs = enemies.map((e) => e.tick(DT, { ...c, allies: enemies }));
    each?.((i + 1) * DT, outs);
    c.world.step();
  }
}

describe('perception', () => {
  it('wall blocks sight', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const eye = { x: 0, y: 1.55, z: 0 };
    expect(canSee(w, eye, 0, { x: 0, y: 1.5, z: 10 })).toBe(true);
    expect(canSee(w, eye, Math.PI, { x: 0, y: 1.5, z: 10 })).toBe(false); // arkasında
    expect(canSee(w, eye, 0, { x: 0, y: 1.5, z: 40 })).toBe(false); // menzil dışı
    wall(w, { x: 0, y: 1.5, z: 5 }, { x: 2, y: 1.5, z: 0.2 });
    w.step(); // ışın sorguları yeni gövdeyi ilk fizik adımından sonra görür
    expect(canSee(w, eye, 0, { x: 0, y: 1.5, z: 10 })).toBe(false);
  });

  it('suppressed shot heard only within 8 m', () => {
    const shot = (z: number, suppressed: boolean): GameEvent => ({ t: 'shot', shooter: 1, origin: { x: 0, y: 1.4, z }, dir: { x: 1, y: 0, z: 0 }, suppressed, weapon: 'rifle' });
    const me = { x: 0, y: 1.5, z: 0 };
    expect(hears(shot(7, true), me)).toBe(true);
    expect(hears(shot(9, true), me)).toBe(false);
    expect(hears(shot(39, false), me)).toBe(true);
    expect(hears(shot(41, false), me)).toBe(false);
    expect(hears({ t: 'explode', at: { x: 59, y: 0, z: 0 } }, me)).toBe(true);
    expect(hears({ t: 'explode', at: { x: 61, y: 0, z: 0 } }, me)).toBe(false);
    const glass = (x: number): GameEvent => ({ t: 'break', id: 3, kind: 'glassPane', pieces: [{ id: 4, points: new Float32Array(), p: { x, y: 1, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, material: 'glass' }] });
    expect(hears(glass(19), me)).toBe(true);
    expect(hears(glass(21), me)).toBe(false);
  });
});

describe('cover', () => {
  it('cover behind barrier scores higher than open ground', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    spawnProp(w, 'concreteBarrier', { x: 0, y: 0.45, z: 8 }, 0);
    const behind = { x: 0, y: 0, z: 8.65 }, open = { x: 5, y: 0, z: 8 };
    const r = scoreCover(w, [open, behind], { x: 2, y: 0, z: 10 }, [{ x: 0, y: 1.5, z: 0 }]);
    expect(r[0].point).toEqual(behind);
    expect(r[0].score).toBeGreaterThan(r[1].score);
  });
});

describe('Enemy', () => {
  it('enemy takes cover when shot at', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    spawnProp(w, 'concreteBarrier', { x: 4, y: 0.45, z: 14 }, 0);
    const cover = { x: 4, y: 0, z: 14.65 };
    const player = new PlayerController(w, { x: 0, y: 0, z: 0 });
    const e = new Enemy('rifleman', w, { x: 0, y: 0, z: 18 }, []);
    let noises: GameEvent[] = [{ t: 'shot', shooter: player.id, origin: player.eye(), dir: { x: 0, y: 0, z: 1 }, suppressed: true, weapon: 'rifle' }];
    run([e], () => {
      const c: AiContext = { world: w, time: 0, players: [target(player)], noises, coverPoints: [cover, { x: -6, y: 0, z: 16 }], allies: [], rng: mulberry32(1) };
      noises = [];
      return c;
    }, 3);
    expect(e.underFireRecently || e.state === 'cover' || e.state === 'suppress').toBe(true);
    expect(dist2(e.controller.position(), cover)).toBeLessThan(1);
  });

  it('cover destroyed → enemy relocates', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const crate = wall(w, { x: 0, y: 0.6, z: 10 }, { x: 1, y: 0.6, z: 0.4 }, 'wood');
    spawnProp(w, 'concreteBarrier', { x: 8, y: 0.45, z: 12 }, 0);
    const a = { x: 0, y: 0, z: 11 }, b = { x: 8, y: 0, z: 12.65 };
    const player = new PlayerController(w, { x: 0, y: 0, z: 0 });
    const e = new Enemy('rifleman', w, { x: 0, y: 0, z: 11.2 }, []);
    e.alertTo(0, player.position());
    const ctx = (): AiContext => ({ world: w, time: 0, players: [target(player)], noises: [], coverPoints: [a, b], allies: [], rng: mulberry32(2) });
    run([e], ctx, 1);
    expect(e.coverPoint).toEqual(a);
    w.remove(crate); // sandık parçalandı
    run([e], ctx, 4);
    expect(e.coverPoint).toEqual(b);
    expect(dist2(e.controller.position(), b)).toBeLessThan(1.5);
  });

  it('two enemies on one target → one flanks', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const player = new PlayerController(w, { x: 0, y: 0, z: 0 });
    const e1 = new Enemy('rifleman', w, { x: -2, y: 0, z: 15 }, []);
    const e2 = new Enemy('rifleman', w, { x: 2, y: 0, z: 15 }, []);
    e1.alertTo(0, player.position());
    e2.alertTo(0, player.position());
    let flankers = 0;
    run([e1, e2], () => ({ world: w, time: 0, players: [target(player)], noises: [], coverPoints: [], allies: [], rng: mulberry32(3) }), 1.5, () => {
      flankers = [e1, e2].filter((e) => e.state === 'flank').length;
    });
    expect(flankers).toBe(1);
  });

  it('enemy in cover keeps peeking and firing', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    wall(w, { x: 0, y: 0.6, z: 10 }, { x: 1, y: 0.6, z: 0.4 }, 'wood'); // 1.2 m: çömelen göremez, ayakta gören görür
    const player = new PlayerController(w, { x: 0, y: 0, z: 0 });
    const e = new Enemy('rifleman', w, { x: 0, y: 0, z: 11.2 }, []);
    e.alertTo(0, player.position());
    e.grenades = 0; // yalnızca siperden bakma davranışını ölç
    let shots = 0;
    run([e], () => ({ world: w, time: 0, players: [target(player)], noises: [], coverPoints: [{ x: 0, y: 0, z: 11 }], allies: [], rng: mulberry32(6) }), 4, (_t, outs) => {
      shots += outs[0].shots.length;
    });
    expect(shots).toBeGreaterThanOrEqual(3);
  });

  it('camper gets a grenade after 4 s', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    spawnProp(w, 'concreteBarrier', { x: 0, y: 0.45, z: 2 }, 0); // oyuncu bunun arkasında saklanıyor
    const player = new PlayerController(w, { x: 0, y: 0, z: 0 });
    const e = new Enemy('rifleman', w, { x: 0, y: 0, z: 12 }, []);
    e.alertTo(0, player.position());
    let firstGrenade = -1;
    run([e], () => ({ world: w, time: 0, players: [target(player)], noises: [], coverPoints: [], allies: [], rng: mulberry32(4) }), 7, (t, outs) => {
      if (firstGrenade < 0 && outs[0].grenade) firstGrenade = t;
    });
    expect(firstGrenade).toBeGreaterThan(4);
    expect(firstGrenade).toBeLessThan(6.5);
  });
});

describe('sniper', () => {
  it('shows its laser for 1 s before every shot', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const player = new PlayerController(w, { x: 0, y: 0, z: 0 });
    const e = new Enemy('sniper', w, { x: 0, y: 0, z: 25 }, []);
    e.alertTo(0, player.position());
    let laserOn = 0, firstShot = -1, laserBeforeShot = 0;
    run([e], () => ({ world: w, time: 0, players: [target(player)], noises: [], coverPoints: [], allies: [], rng: mulberry32(5) }), 3, (t, outs) => {
      if (e.laser) laserOn += DT; else laserOn = 0;
      if (firstShot < 0 && outs[0].shots.length) { firstShot = t; laserBeforeShot = laserOn; }
    });
    expect(firstShot).toBeGreaterThan(0);
    expect(laserBeforeShot).toBeGreaterThanOrEqual(0.95);
  });
});
