import { PhysicsWorld, type Quat } from '../../src/sim/physics';
import { spawnRagdoll } from '../../src/sim/ragdoll';
import type { Bone } from '../../src/sim/events';

const ground = (w: PhysicsWorld) =>
  w.add({ shape: { kind: 'box', half: { x: 50, y: 0.5, z: 50 } }, position: { x: 0, y: -0.5, z: 0 }, material: 'concrete', dynamic: false });

// q ile döndürülmüş vektör
const rot = (q: Quat, v: { x: number; y: number; z: number }) => {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y, iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x, iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return { x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x };
};

describe('ragdoll', () => {
  it('weighs about 80 kg and has all 11 bones', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const r = spawnRagdoll(w, { x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 0 }, 'chest');
    expect(r.parts.length).toBe(11);
    const total = r.parts.reduce((s, p) => s + w.mass(p.id), 0);
    expect(total).toBeGreaterThan(75);
    expect(total).toBeLessThan(85);
  });

  it('ragdoll falls in impulse direction', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const r = spawnRagdoll(w, { x: 0, y: 0, z: 0 }, 0, { x: 120, y: 0, z: 0 }, 'chest');
    const pelvis = r.parts.find((p) => p.bone === 'pelvis')!.id;
    for (let i = 0; i < 120; i++) w.step();
    const p = w.transform(pelvis).p;
    expect(p.x).toBeGreaterThan(0.3);
    expect(Math.abs(p.z)).toBeLessThan(p.x);
    expect(p.y).toBeLessThan(0.5); // yere yığıldı
  });

  it('joints stay within limits (knees never bend forward)', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const r = spawnRagdoll(w, { x: 0, y: 0, z: 0 }, 0.7, { x: -60, y: 20, z: 90 }, 'head');
    const id = (b: Bone) => r.parts.find((p) => p.bone === b)!.id;
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      w.step();
      for (const [thigh, shin] of [['thighL', 'shinL'], ['thighR', 'shinR']] as const) {
        const qt = w.transform(id(thigh)).q, qs = w.transform(id(shin)).q;
        // diz yalnızca bacağın arkasına doğru bükülür: baldırın aşağı ekseni, uyluğun ön eksenine doğru gitmemeli
        const shinDown = rot(qs, { x: 0, y: -1, z: 0 });
        const thighFwd = rot(qt, { x: 0, y: 0, z: 1 });
        const forward = shinDown.x * thighFwd.x + shinDown.y * thighFwd.y + shinDown.z * thighFwd.z;
        worst = Math.max(worst, forward);
      }
    }
    expect(worst).toBeLessThan(0.2); // ~11°'den fazla ters bükülme yok
  });

  it('knee bends backward but not forward when the shin is kicked', async () => {
    const bend = async (dirZ: number) => {
      const w = await PhysicsWorld.create(); ground(w);
      const r = spawnRagdoll(w, { x: 0, y: 0.3, z: 0 }, 0, { x: 0, y: 0, z: 0 }, 'pelvis');
      const id = (b: Bone) => r.parts.find((p) => p.bone === b)!.id;
      const shin = id('shinL'), thigh = id('thighL');
      const sp = w.transform(shin).p;
      w.applyImpulse(shin, { x: 0, y: 0, z: 12 * dirZ }, { x: sp.x, y: sp.y - 0.15, z: sp.z });
      let fwd = -1, back = -1;
      for (let i = 0; i < 20; i++) {
        w.step();
        const shinDown = rot(w.transform(shin).q, { x: 0, y: -1, z: 0 });
        const thighFwd = rot(w.transform(thigh).q, { x: 0, y: 0, z: 1 });
        const d = shinDown.x * thighFwd.x + shinDown.y * thighFwd.y + shinDown.z * thighFwd.z;
        fwd = Math.max(fwd, d); back = Math.max(back, -d);
      }
      return { fwd, back };
    };
    expect((await bend(1)).fwd).toBeLessThan(0.2); // öne tekme: diz ters bükülmez
    expect((await bend(-1)).back).toBeGreaterThan(0.4); // arkaya tekme: diz bükülür
  });

  it('ragdoll sleeps within 6 s', async () => {
    const w = await PhysicsWorld.create(); ground(w);
    const r = spawnRagdoll(w, { x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: -80 }, 'pelvis');
    for (let i = 0; i < 360; i++) w.step();
    expect(r.parts.every((p) => w.isSleeping(p.id))).toBe(true);
  });
});
