import { PhysicsWorld } from '../../src/sim/physics';
import { fracture, Destruction } from '../../src/sim/destruction';
import { spawnProp, PROP_HEALTH } from '../../src/level/props';
import type { GameEvent } from '../../src/sim/events';
import { MAX_ACTIVE_BODIES } from '../../src/config';

async function setup() {
  const w = await PhysicsWorld.create();
  w.add({ shape: { kind: 'box', half: { x: 60, y: 0.5, z: 60 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
  const events: GameEvent[] = [];
  const d = new Destruction(w, (e) => events.push(e));
  return { w, d, events };
}
const hullVolume = async (pts: Float32Array) => {
  const w = await PhysicsWorld.create();
  const id = w.add({ shape: { kind: 'convex', points: pts }, position: { x: 0, y: 0, z: 0 }, material: 'wood', mass: undefined, dynamic: true });
  return w.mass(id) / 600;
};

describe('fracture', () => {
  it('piece volumes sum to the original box volume', async () => {
    const pieces = fracture({ kind: 'box', half: { x: 0.4, y: 0.4, z: 0.4 } }, 7, 8);
    expect(pieces.length).toBe(8);
    let v = 0;
    for (const p of pieces) v += await hullVolume(p);
    expect(v).toBeGreaterThan(0.512 * 0.98);
    expect(v).toBeLessThan(0.512 * 1.02);
  });
  it('same seed gives the same pieces', () => {
    const a = fracture({ kind: 'box', half: { x: 0.5, y: 0.2, z: 0.3 } }, 3, 6);
    const b = fracture({ kind: 'box', half: { x: 0.5, y: 0.2, z: 0.3 } }, 3, 6);
    expect(a.map((p) => Array.from(p))).toEqual(b.map((p) => Array.from(p)));
  });
});

describe('Destruction', () => {
  it('crate breaks after its threshold into pieces of the same total mass', async () => {
    const { w, d, events } = await setup();
    const id = spawnProp(w, 'crate', { x: 0, y: 0.4, z: 0 }, 0);
    d.register(id, 'crate', PROP_HEALTH.crate, 11);
    const mass = w.mass(id);
    for (let i = 0; i < 5; i++) d.damage(id, 30, { x: -0.4, y: 0.4, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(w.has(id)).toBe(true);
    d.damage(id, 30, { x: -0.4, y: 0.4, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(w.has(id)).toBe(false);
    const br = events.find((e) => e.t === 'break');
    expect(br && br.t === 'break' && br.pieces.length).toBeGreaterThan(3);
    if (br?.t !== 'break') return;
    const total = br.pieces.reduce((s, p) => s + w.mass(p.id), 0);
    expect(total).toBeCloseTo(mass, 0);
  });

  it('water barrier leaks water on the first hit', async () => {
    const { w, d, events } = await setup();
    const id = spawnProp(w, 'waterBarrier', { x: 0, y: 0.45, z: 0 }, 0);
    d.register(id, 'waterBarrier', PROP_HEALTH.waterBarrier, 1);
    d.damage(id, 30, { x: -0.9, y: 0.4, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(events.some((e) => e.t === 'leak' && e.fluid === 'water')).toBe(true);
  });

  it('keeps active bodies within the budget by removing oldest pieces', async () => {
    const { w, d } = await setup();
    for (let i = 0; i < 50; i++) {
      const id = spawnProp(w, 'crate', { x: (i % 8) * 3 - 12, y: 0.4, z: Math.floor(i / 8) * 3 - 9 }, 0);
      d.register(id, 'crate', 1, i);
      d.damage(id, 10, { x: 0, y: 0.4, z: 0 }, { x: 1, y: 0, z: 0 });
    }
    expect(d.piecesCreated).toBeGreaterThan(MAX_ACTIVE_BODIES);
    expect(w.activeCount()).toBeLessThanOrEqual(MAX_ACTIVE_BODIES);
    expect(d.removedSinceLastDrain().length).toBeGreaterThan(0);
  });
});
