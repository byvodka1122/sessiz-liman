import { PhysicsWorld } from '../../src/sim/physics';
import { Destruction } from '../../src/sim/destruction';
import { explode } from '../../src/sim/explosions';
import { spawnProp } from '../../src/level/props';
import type { GameEvent } from '../../src/sim/events';
import { DT } from '../../src/config';

async function setup() {
  const w = await PhysicsWorld.create();
  w.add({ shape: { kind: 'box', half: { x: 60, y: 0.5, z: 60 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
  const events: GameEvent[] = [];
  return { w, events, emit: (e: GameEvent) => events.push(e) };
}
const speed = (w: PhysicsWorld, id: number) => { const v = w.velocity(id); return Math.hypot(v.x, v.y, v.z); };

describe('explosions', () => {
  it('impulse falls off with distance and stops at 5 m', async () => {
    const { w, emit } = await setup();
    const near = spawnProp(w, 'barrel', { x: 1, y: 0.44, z: 0 }, 0, { full: false });
    const mid = spawnProp(w, 'barrel', { x: 4, y: 0.44, z: 0 }, 0, { full: false });
    const far = spawnProp(w, 'barrel', { x: 6, y: 0.44, z: 0 }, 0, { full: false });
    for (let i = 0; i < 30; i++) w.step();
    const dmg = new Map<number, number>();
    explode(w, { x: 0, y: 0.3, z: 0 }, emit, (id, d) => dmg.set(id, d));
    w.step();
    expect(speed(w, near)).toBeGreaterThan(speed(w, mid));
    expect(speed(w, mid)).toBeGreaterThan(0.5);
    expect(speed(w, far)).toBeLessThan(0.05);
    expect(dmg.get(near)!).toBeGreaterThan(dmg.get(mid)!);
    expect(dmg.has(far)).toBe(false);
  });

  it('red barrel leaks, ignites, explodes after 3 s and chains to a neighbour', async () => {
    const { w, events, emit } = await setup();
    const d = new Destruction(w, emit);
    const a = spawnProp(w, 'barrelRed', { x: 0, y: 0.44, z: 0 }, 0);
    const b = spawnProp(w, 'barrelRed', { x: 2, y: 0.44, z: 0 }, 0);
    d.register(a, 'barrelRed', 100, 1);
    d.register(b, 'barrelRed', 100, 2);
    d.damage(a, 30, { x: -0.3, y: 0.4, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(events.some((e) => e.t === 'leak' && e.fluid === 'fuel')).toBe(true);
    expect(events.some((e) => e.t === 'ignite')).toBe(true);
    for (let i = 0; i < Math.round(2.8 / DT); i++) { d.tick(DT); w.step(); }
    expect(events.filter((e) => e.t === 'explode').length).toBe(0);
    for (let i = 0; i < Math.round(0.4 / DT); i++) { d.tick(DT); w.step(); }
    expect(events.filter((e) => e.t === 'explode').length).toBe(1);
    expect(w.has(a)).toBe(false);
    for (let i = 0; i < Math.round(0.5 / DT); i++) { d.tick(DT); w.step(); }
    expect(events.filter((e) => e.t === 'explode').length).toBe(2);
    expect(w.has(b)).toBe(false);
  });
});
