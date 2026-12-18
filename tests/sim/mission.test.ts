import { GameSim } from '../../src/sim/gamesim';
import { ISKELE } from '../../src/level/iskele';
import type { LevelDef, MissionStep } from '../../src/level/leveldef';
import { Btn, emptyInput, type InputFrame } from '../../src/sim/input';
import type { Vec3 } from '../../src/sim/physics';
import type { GameEvent } from '../../src/sim/events';

const QUIET: LevelDef = { ...ISKELE, enemies: [] };
let seq = 0;
const toward = (from: Vec3, to: Vec3, buttons = 0): InputFrame => {
  const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
  return { ...emptyInput(++seq), moveX: dx / d, moveZ: dz / d, aimX: dx, aimZ: dz, buttons };
};
const hold = (buttons: number): InputFrame => ({ ...emptyInput(++seq), buttons });

function ticks(sim: GameSim, n: number, inputs: (slot: 0 | 1) => InputFrame | null, sink?: GameEvent[]) {
  for (let i = 0; i < n; i++) {
    for (const s of [0, 1] as const) { const f = inputs(s); if (f) sim.input(s, f); }
    sim.tick();
    const ev = sim.drainEvents();
    sink?.push(...ev);
  }
}

describe('Mission', () => {
  it('mission advances landing → containers → door → warehouse → done via scripted inputs', async () => {
    const sim = await GameSim.create(QUIET, 7);
    sim.addPlayer(0); sim.addPlayer(1);
    const steps: MissionStep[] = [sim.mission.step];
    const events: GameEvent[] = [];
    const route = QUIET.route;
    const wp = [1, 1];
    let guard = 0;
    while (sim.mission.step !== 'done' && guard++ < 60 * 120) {
      ticks(sim, 1, (s) => {
        const pl = sim.player(s)!;
        const pos = pl.controller.position();
        const goal = route[Math.min(wp[s], route.length - 1)];
        const off = s === 1 ? { ...goal, z: goal.z + (wp[s] === 4 ? 1.2 : 0) } : goal;
        if (Math.hypot(off.x - pos.x, off.z - pos.z) < 0.5 && wp[s] < route.length - 1) {
          // kapı önünde: kapı açılana kadar E'ye bas
          if (wp[s] === 4 && sim.mission.step === 'door') return hold(Btn.Interact);
          wp[s]++;
        }
        const atEnd = wp[s] === route.length - 1 && Math.hypot(off.x - pos.x, off.z - pos.z) < 0.6;
        return atEnd ? hold(Btn.Interact) : toward(pos, off);
      }, events);
      if (steps[steps.length - 1] !== sim.mission.step) steps.push(sim.mission.step);
    }
    expect(steps).toEqual(['landing', 'containers', 'door', 'warehouse', 'done']);
    const done = events.find((e) => e.t === 'missionDone');
    expect(done).toBeTruthy();
    // sonuç ekranı için istatistikler olayla gelir (katılan da görsün)
    if (done?.t === 'missionDone') {
      expect(done.stats?.timeS).toBeGreaterThan(10);
      expect(done.stats?.destroyed).toBeGreaterThanOrEqual(0);
    }
    expect(events.some((e) => e.t === 'door' && e.open)).toBe(true);
    expect(events.some((e) => e.t === 'dialogue' && e.line.includes('fener'))).toBe(true);
  });

  it('door needs both players near', async () => {
    const sim = await GameSim.create(QUIET, 8);
    sim.addPlayer(0); sim.addPlayer(1);
    sim.jumpTo('door');
    sim.player(0)!.controller.teleport({ x: 28.9, y: 0, z: 9.5 });
    sim.player(1)!.controller.teleport({ x: 20, y: 0, z: 10 });
    ticks(sim, 180, (s) => (s === 0 ? hold(Btn.Interact) : null));
    expect(sim.mission.step).toBe('door');
    sim.player(1)!.controller.teleport({ x: 28.9, y: 0, z: 10.5 });
    ticks(sim, 100, () => hold(Btn.Interact));
    expect(sim.mission.step).toBe('warehouse');
  });

  it('a lone player forces the door in 4 s', async () => {
    const sim = await GameSim.create(QUIET, 9);
    sim.addPlayer(0);
    sim.jumpTo('door');
    sim.player(0)!.controller.teleport({ x: 28.9, y: 0, z: 10 });
    ticks(sim, 210, () => hold(Btn.Interact));
    expect(sim.mission.step).toBe('door');
    ticks(sim, 40, () => hold(Btn.Interact));
    expect(sim.mission.step).toBe('warehouse');
  });

  it('both downed → restart at checkpoint', async () => {
    const sim = await GameSim.create(QUIET, 10);
    sim.addPlayer(0); sim.addPlayer(1);
    sim.jumpTo('containers');
    ticks(sim, 30, (s) => toward(sim.player(s)!.controller.position(), { x: 0, y: 0, z: -27.5 }));
    sim.player(0)!.health.damage(150);
    sim.player(1)!.health.damage(150);
    const ev: GameEvent[] = [];
    ticks(sim, 2, () => null, ev);
    expect(ev.some((e) => e.t === 'checkpoint' && e.step === 'containers')).toBe(true);
    for (const s of [0, 1] as const) {
      const pl = sim.player(s)!;
      expect(pl.health.state).toBe('alive');
      expect(pl.health.hp).toBe(100);
      const cp = QUIET.checkpoints.containers[s];
      expect(Math.hypot(pl.controller.position().x - cp.x, pl.controller.position().z - cp.z)).toBeLessThan(0.5);
    }
  });
});
