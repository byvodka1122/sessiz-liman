import { GameSim } from '../../src/sim/gamesim';
import { ISKELE } from '../../src/level/iskele';
import type { LevelDef } from '../../src/level/leveldef';
import { Btn, emptyInput, type InputFrame } from '../../src/sim/input';
import { mulberry32 } from '../../src/core/rng';

let seq = 0;
const frame = (o: Partial<InputFrame>): InputFrame => ({ ...emptyInput(++seq), ...o });

/** Yalnızca zemin, bir sandık ve bir düşman. */
const RANGE: LevelDef = {
  ...ISKELE,
  statics: [{ at: { x: 0, y: -0.5, z: 0 }, half: { x: 30, y: 0.5, z: 30 }, material: 'concrete', tag: 'ground' }],
  props: [{ kind: 'crate', at: { x: -3, y: 0.4, z: 4 }, yaw: 0 }],
  enemies: [{ kind: 'rifleman', zone: 'containers', at: { x: 3, y: 0, z: 14 }, patrol: [] }],
  coverPoints: [],
  checkpoints: { ...ISKELE.checkpoints, landing: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }] },
};

describe('GameSim', () => {
  it('two players and 25 enemies tick for 60 s headless without errors', async () => {
    const sim = await GameSim.create(ISKELE, 1);
    sim.addPlayer(0); sim.addPlayer(1);
    const rng = mulberry32(99);
    const route = ISKELE.route;
    for (let i = 0; i < 60 * 60; i++) {
      for (const s of [0, 1] as const) {
        const pl = sim.player(s)!;
        const p = pl.controller.position();
        const goal = route[Math.min(route.length - 1, 1 + Math.floor(i / 600))];
        const dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz) || 1;
        const aimA = rng() * Math.PI * 2;
        sim.input(s, frame({
          moveX: dx / d, moveZ: dz / d, aimX: Math.sin(aimA) * 10, aimZ: Math.cos(aimA) * 10, aimY: 1 + rng(),
          buttons: (rng() < 0.3 ? Btn.Fire : 0) | (rng() < 0.01 ? Btn.Reload : 0) | (rng() < 0.002 ? Btn.Grenade : 0) | (s === 1 && rng() < 0.2 ? Btn.Interact : 0),
        }));
      }
      sim.tick();
      sim.drainEvents();
      if (i % 2 === 0) sim.snapshot(false);
    }
    expect(sim.tickNo).toBe(3600);
    const snap = sim.snapshot(true);
    expect(snap.enemies.length).toBe(25);
    expect(snap.players.length).toBe(2);
    expect(snap.bodies.length).toBeGreaterThan(50);
  }, 120_000);

  it('stats count accuracy and destroyed props', async () => {
    const sim = await GameSim.create(RANGE, 2);
    sim.addPlayer(0);
    const shoot = (aimX: number, aimY: number, aimZ: number, n: number) => {
      for (let i = 0; i < n; i++) {
        sim.input(0, frame({ aimX, aimY, aimZ, buttons: (i % 6 < 3 ? Btn.Fire : 0) | Btn.Aim }));
        sim.tick();
      }
    };
    // sandığa (alçak hedef): aimY ile aşağı nişan
    shoot(-3, 0.4, 4, 90);
    expect(sim.stats().destroyed).toBe(1);
    const before = sim.stats();
    expect(before.accuracy).toBe(0);
    // düşmana
    shoot(3, 1.2, 14, 120);
    const st = sim.stats();
    expect(st.accuracy).toBeGreaterThan(0);
    expect(st.accuracy).toBeLessThanOrEqual(1);
    expect(st.timeS).toBeCloseTo(210 / 60, 1);
    expect(sim.snapshot(true).enemies[0].state).toBe('dead');
  });

  it('a short rifle burst knocks an empty barrel over, like the reference video', async () => {
    const level: LevelDef = { ...RANGE, props: [{ kind: 'barrel', at: { x: 0, y: 0.44, z: 6 }, yaw: 0, full: false }], enemies: [] };
    const sim = await GameSim.create(level, 3);
    sim.addPlayer(0);
    const id = sim.snapshot(true).bodies.find((b) => b.kind === 'barrel')!.id;
    for (let i = 0; i < 90; i++) {
      // 6 mermilik seri, sonra bekle
      sim.input(0, frame({ aimX: 0, aimY: 0.75, aimZ: 6, buttons: (i < 30 ? Btn.Fire : 0) | Btn.Aim }));
      sim.tick();
    }
    const q = sim.world.transform(id).q;
    const tilt = (Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z)))) * 180) / Math.PI;
    expect(tilt).toBeGreaterThan(45);
  });

  it('a red barrel hit by a bullet leaks, burns and explodes', async () => {
    const level: LevelDef = { ...RANGE, props: [{ kind: 'barrelRed', at: { x: 0, y: 0.44, z: 6 }, yaw: 0 }], enemies: [] };
    const sim = await GameSim.create(level, 12);
    sim.addPlayer(0);
    const seen: string[] = [];
    for (let i = 0; i < 300; i++) {
      sim.input(0, frame({ aimX: 0, aimY: 0.5, aimZ: 6, buttons: i < 3 ? Btn.Fire | Btn.Aim : Btn.Aim }));
      sim.tick();
      for (const e of sim.drainEvents()) seen.push(e.t);
    }
    expect(seen).toContain('leak');
    expect(seen).toContain('ignite');
    expect(seen).toContain('explode');
    expect(seen.indexOf('explode')).toBeGreaterThan(seen.indexOf('ignite'));
  });

  it('tick of 300 bodies + 25 enemies < 8 ms average in Node', async () => {
    const sim = await GameSim.create(ISKELE, 3);
    sim.addPlayer(0); sim.addPlayer(1);
    sim.debugSpawnCrates(300);
    for (let i = 0; i < 30; i++) sim.tick(); // ısınma
    const n = 240;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { sim.tick(); sim.drainEvents(); if (i % 2 === 0) sim.snapshot(false); }
    const avg = (performance.now() - t0) / n;
    expect(sim.world.activeCount()).toBeGreaterThanOrEqual(300);
    expect(avg).toBeLessThan(8);
  }, 60_000);
});
