import { PhysicsWorld, type Vec3 } from '../../src/sim/physics';
import { MATERIALS } from '../../src/sim/materials';

const barrel = (world: PhysicsWorld, x: number, mass: number, y = 0.45) =>
  world.add({ shape: { kind: 'cylinder', radius: 0.3, halfHeight: 0.45 }, position: { x, y, z: 0 }, material: 'metal', mass, dynamic: true });
const ground = (world: PhysicsWorld) =>
  world.add({ shape: { kind: 'box', half: { x: 50, y: 0.5, z: 50 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
const tilt = (q: { x: number; y: number; z: number; w: number }) => {
  // cylinder up axis (0,1,0) rotated by q; angle to world up
  const uy = 1 - 2 * (q.x * q.x + q.z * q.z);
  return (Math.acos(Math.max(-1, Math.min(1, uy))) * 180) / Math.PI;
};

describe('PhysicsWorld', () => {
  let world: PhysicsWorld;
  beforeEach(async () => {
    world = await PhysicsWorld.create();
    ground(world);
  });

  it('full barrel weighs about 200 kg, empty one 20 kg', () => {
    expect(world.mass(barrel(world, 0, 200))).toBeCloseTo(200, 0);
    expect(world.mass(barrel(world, 2, 20))).toBeCloseTo(20, 0);
  });

  it('uses material density when no mass is given', () => {
    const id = world.add({ shape: { kind: 'box', half: { x: 0.5, y: 0.5, z: 0.5 } }, position: { x: 5, y: 0.5, z: 0 }, material: 'wood', dynamic: true });
    expect(world.mass(id)).toBeCloseTo(MATERIALS.wood.density, -1);
    expect(world.material(id)).toBe('wood');
  });

  it('barrel dropped from 2 m settles and sleeps within 5 s', () => {
    const id = barrel(world, 0, 200, 2);
    for (let i = 0; i < 300; i++) world.step();
    expect(world.isSleeping(id)).toBe(true);
    expect(world.transform(id).p.y).toBeCloseTo(0.45, 1);
  });

  it('a barrel rolling on its side at 3 m/s comes to rest within 10 s (rolling resistance)', () => {
    const q = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // yan yatmış: ekseni z boyunca
    const id = world.add({ shape: { kind: 'cylinder', radius: 0.3, halfHeight: 0.45 }, position: { x: 0, y: 0.3, z: 0 }, rotation: q, material: 'metal', mass: 20, dynamic: true });
    world.setVelocity(id, { x: 3, y: 0, z: 0 }, { x: 0, y: 0, z: -10 });
    for (let i = 0; i < 600; i++) world.step();
    const v = world.body(id).linvel();
    expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(0.02);
    expect(world.transform(id).p.x).toBeLessThan(15);
  });

  it('light push tips empty barrel, not full one', () => {
    const empty = barrel(world, 0, 20), full = barrel(world, 3, 200);
    for (let i = 0; i < 30; i++) world.step();
    const push: Vec3 = { x: 30, y: 0, z: 0 };
    world.applyImpulse(empty, push, { x: 0, y: 0.8, z: 0 });
    world.applyImpulse(full, push, { x: 3, y: 0.8, z: 0 });
    for (let i = 0; i < 120; i++) world.step();
    expect(tilt(world.transform(empty).q)).toBeGreaterThan(60);
    expect(tilt(world.transform(full).q)).toBeLessThan(10);
  });

  it('castRayAll returns hits in distance order', () => {
    const a = barrel(world, 2, 20), b = barrel(world, 5, 20);
    world.step();
    const hits = world.castRayAll({ x: -5, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }, 30);
    const ids = hits.map((h) => h.id);
    expect(ids.indexOf(a)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b));
    for (let i = 1; i < hits.length; i++) expect(hits[i].dist).toBeGreaterThanOrEqual(hits[i - 1].dist);
    const first = world.castRay({ x: -5, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }, 30);
    expect(first?.id).toBe(a);
    expect(first!.normal.x).toBeLessThan(-0.9);
    expect(world.castRay({ x: -5, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }, 30, [a])?.id).toBe(b);
  });

  it('removes bodies and reports active count', () => {
    const a = barrel(world, 0, 20);
    expect(world.activeCount()).toBe(1);
    world.remove(a);
    expect(world.activeCount()).toBe(0);
    expect([...world.ids()].includes(a)).toBe(false);
    expect(world.overlapSphere({ x: 0, y: 0.45, z: 0 }, 1)).not.toContain(a);
  });
});
