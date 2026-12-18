import { PhysicsWorld, type Vec3 } from '../../src/sim/physics';
import { traceShot, type Shot } from '../../src/sim/ballistics';
import { mulberry32 } from '../../src/core/rng';

const shot = (origin: Vec3, dir: Vec3, o: Partial<Shot> = {}): Shot => {
  const l = Math.hypot(dir.x, dir.y, dir.z);
  return { shooter: -1, origin, dir: { x: dir.x / l, y: dir.y / l, z: dir.z / l }, speed: 300, damage: 30, impulse: 4, ...o };
};

async function world() {
  const w = await PhysicsWorld.create();
  return w;
}
const wall = (w: PhysicsWorld, x: number, thick: number, material: 'wood' | 'metal' | 'concrete', dynamic = false) =>
  w.add({ shape: { kind: 'box', half: { x: thick / 2, y: 1, z: 1 } }, position: { x, y: 1, z: 0 }, material, dynamic });

describe('traceShot', () => {
  it('penetrates a wood plank with speed loss and hits what is behind', async () => {
    const w = await world();
    const plank = wall(w, 2, 0.03, 'wood');
    const target = wall(w, 5, 0.3, 'concrete');
    w.step();
    const hits = traceShot(w, shot({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }), mulberry32(1));
    expect(hits[0].id).toBe(plank);
    expect(hits[0].result).toBe('penetrate');
    expect(hits[0].speedAfter).toBeLessThan(300);
    expect(hits[0].speedAfter).toBeGreaterThan(200);
    expect(hits[1].id).toBe(target);
    expect(hits[1].result).toBe('stop');
  });

  it('ricochets off metal below 25 degrees', async () => {
    const w = await world();
    const plate = w.add({ shape: { kind: 'box', half: { x: 5, y: 0.01, z: 5 } }, position: { x: 0, y: 0, z: 0 }, material: 'metal', dynamic: false });
    const roof = w.add({ shape: { kind: 'box', half: { x: 1, y: 3, z: 3 } }, position: { x: 4, y: 0, z: 0 }, material: 'concrete', dynamic: false });
    w.step();
    const a = (15 * Math.PI) / 180;
    const hits = traceShot(w, shot({ x: -3, y: 3 * Math.tan(a) + 0.01, z: 0 }, { x: Math.cos(a), y: -Math.sin(a), z: 0 }), mulberry32(2));
    expect(hits[0].id).toBe(plate);
    expect(hits[0].result).toBe('ricochet');
    expect(hits[1]?.id).toBe(roof);
  });

  it('penetrates a thin metal sheet at 90 degrees', async () => {
    const w = await world();
    const sheet = wall(w, 2, 0.002, 'metal');
    w.step();
    const hits = traceShot(w, shot({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }), mulberry32(3));
    expect(hits[0].id).toBe(sheet);
    expect(hits[0].result).toBe('penetrate');
  });

  it('passes through both walls of a hollow barrel', async () => {
    const w = await world();
    const barrel = w.add({ shape: { kind: 'cylinder', radius: 0.3, halfHeight: 0.45 }, position: { x: 2, y: 0.45, z: 0 }, material: 'metal', mass: 20, dynamic: true, hollow: 0.0012 });
    const back = wall(w, 5, 0.3, 'concrete');
    w.step();
    const hits = traceShot(w, shot({ x: 0, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }), mulberry32(4));
    expect(hits[0].id).toBe(barrel);
    expect(hits[0].result).toBe('penetrate');
    expect(hits.some((h) => h.id === back)).toBe(true);
  });

  it('concrete stops the bullet', async () => {
    const w = await world();
    const c = wall(w, 2, 0.2, 'concrete');
    wall(w, 5, 0.2, 'wood');
    w.step();
    const hits = traceShot(w, shot({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }), mulberry32(5));
    expect(hits.length).toBe(1);
    expect(hits[0].id).toBe(c);
    expect(hits[0].result).toBe('stop');
  });

  it('impulse pushes an empty barrel in the shot direction', async () => {
    const w = await world();
    w.add({ shape: { kind: 'box', half: { x: 20, y: 0.5, z: 20 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
    const b = w.add({ shape: { kind: 'cylinder', radius: 0.3, halfHeight: 0.45 }, position: { x: 2, y: 0.45, z: 0 }, material: 'metal', mass: 20, dynamic: true, hollow: 0.0012 });
    w.step();
    traceShot(w, shot({ x: 0, y: 0.7, z: 0 }, { x: 1, y: 0, z: 0 }), mulberry32(6));
    w.step();
    expect(w.velocity(b).x).toBeGreaterThan(0);
  });
});
