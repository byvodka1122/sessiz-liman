import { PhysicsWorld } from '../../src/sim/physics';
import { PlayerController, WALK, RUN, TACTICAL, CROUCH } from '../../src/sim/player';
import { Btn, type InputFrame } from '../../src/sim/input';
import { DT } from '../../src/config';

let seq = 0;
const frame = (o: Partial<InputFrame> = {}): InputFrame => ({ seq: ++seq, moveX: 0, moveZ: 0, aimX: 0, aimZ: 1, aimY: 1.4, buttons: 0, tacticalSprint: false, ...o });

async function setup() {
  const world = await PhysicsWorld.create();
  world.add({ shape: { kind: 'box', half: { x: 100, y: 0.5, z: 100 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
  const p = new PlayerController(world, { x: 0, y: 0, z: 0 });
  return { world, p };
}
function run(world: PhysicsWorld, p: PlayerController, f: () => InputFrame, seconds: number) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) { p.apply(f(), DT); world.step(); }
}
const speedOver = (world: PhysicsWorld, p: PlayerController, f: () => InputFrame, s: number) => {
  const a = p.position(); run(world, p, f, s); const b = p.position();
  return Math.hypot(b.x - a.x, b.z - a.z) / s;
};

describe('PlayerController', () => {
  it('walks at 3.5 m/s', async () => {
    const { world, p } = await setup();
    run(world, p, () => frame({ moveZ: 1 }), 0.5);
    expect(WALK).toBe(3.5);
    expect(speedOver(world, p, () => frame({ moveZ: 1 }), 1)).toBeCloseTo(3.5, 1);
  });

  it('runs at 6 m/s while stamina lasts', async () => {
    const { world, p } = await setup();
    run(world, p, () => frame({ moveZ: 1, buttons: Btn.Run }), 0.5);
    expect(RUN).toBe(6);
    expect(speedOver(world, p, () => frame({ moveZ: 1, buttons: Btn.Run }), 1)).toBeCloseTo(6, 1);
    expect(p.stamina).toBeLessThan(100);
  });

  it('tactical sprint is 7.5 m/s and blocks fire', async () => {
    const { world, p } = await setup();
    run(world, p, () => frame({ moveZ: 1, buttons: Btn.Run, tacticalSprint: true }), 0.5);
    expect(TACTICAL).toBe(7.5);
    expect(speedOver(world, p, () => frame({ moveZ: 1, buttons: Btn.Run, tacticalSprint: true }), 0.5)).toBeCloseTo(7.5, 1);
    expect(p.canFire()).toBe(false);
    run(world, p, () => frame({ moveZ: 1 }), 0.3);
    expect(p.canFire()).toBe(true);
  });

  it('stamina empties then forces walk', async () => {
    const { world, p } = await setup();
    run(world, p, () => frame({ moveZ: 1, buttons: Btn.Run }), 8.4);
    expect(p.stamina).toBeLessThan(5);
    expect(speedOver(world, p, () => frame({ moveZ: 1, buttons: Btn.Run }), 0.5)).toBeCloseTo(3.5, 1);
    run(world, p, () => frame(), 5);
    expect(p.stamina).toBe(100);
  });

  it('crouch while running starts a slide that decays to crouch speed', async () => {
    const { world, p } = await setup();
    run(world, p, () => frame({ moveZ: 1, buttons: Btn.Run }), 1);
    p.apply(frame({ moveZ: 1, buttons: Btn.Run | Btn.Crouch }), DT); world.step();
    expect(p.stance).toBe('slide');
    run(world, p, () => frame({ moveZ: 1, buttons: Btn.Crouch }), 1.5);
    expect(p.stance).toBe('crouch');
    expect(speedOver(world, p, () => frame({ moveZ: 1, buttons: Btn.Crouch }), 1)).toBeCloseTo(CROUCH, 1);
  });

  it('vault clears 1 m box but not 2 m wall', async () => {
    const { world, p } = await setup();
    world.add({ shape: { kind: 'box', half: { x: 3, y: 0.5, z: 0.3 } }, position: { x: 0, y: 0.5, z: 2 }, material: 'concrete', dynamic: false });
    world.add({ shape: { kind: 'box', half: { x: 3, y: 1, z: 0.3 } }, position: { x: 0, y: 1, z: 8 }, material: 'concrete', dynamic: false });
    run(world, p, () => frame({ moveZ: 1 }), 0.4);
    p.apply(frame({ moveZ: 1, buttons: Btn.Vault }), DT); world.step();
    run(world, p, () => frame({ moveZ: 1 }), 1.2);
    expect(p.position().z).toBeGreaterThan(2.5);
    run(world, p, () => frame({ moveZ: 1 }), 2);
    p.apply(frame({ moveZ: 1, buttons: Btn.Vault }), DT); world.step();
    run(world, p, () => frame({ moveZ: 1 }), 1);
    expect(p.position().z).toBeLessThan(8);
  });

  it('state round-trips for deterministic replay', async () => {
    const { world, p } = await setup();
    run(world, p, () => frame({ moveZ: 1, moveX: 0.5, buttons: Btn.Run }), 0.5);
    const saved = p.state();
    const inputs = Array.from({ length: 30 }, (_, i) => frame({ moveX: Math.sin(i), moveZ: 1, buttons: i > 15 ? Btn.Crouch : Btn.Run }));
    for (const f of inputs) p.apply(f, DT);
    const a = p.position();
    p.setState(saved);
    for (const f of inputs) p.apply(f, DT);
    const b = p.position();
    expect(b.x).toBeCloseTo(a.x, 4);
    expect(b.z).toBeCloseTo(a.z, 4);
  });
});

describe('crouch hitbox', () => {
  it('crouching lowers the hitbox so a 1.5 m high bullet passes over', async () => {
    const world = await PhysicsWorld.create();
    world.add({ shape: { kind: 'box', half: { x: 20, y: 0.5, z: 20 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });
    const p = new PlayerController(world, { x: 0, y: 0, z: 0 });
    const ray = () => { world.step(); return world.castRay({ x: -5, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 10)?.id; };
    p.apply(frame(), DT);
    expect(ray()).toBe(p.id);
    p.apply(frame({ buttons: Btn.Crouch }), DT);
    expect(ray()).toBeUndefined();
    expect(world.castRay({ x: -5, y: 0.9, z: 0 }, { x: 1, y: 0, z: 0 }, 10)?.id).toBe(p.id);
    p.apply(frame(), DT);
    expect(ray()).toBe(p.id);
  });
});
