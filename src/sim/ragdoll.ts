import type { PhysicsWorld, Vec3, Quat, ShapeDef, EntityId } from './physics';
import type { Bone, RagdollSpawn } from './events';

/**
 * Eklemli bez bebek: 11 parça, toplam 80 kg.
 * Dizler ve dirsekler sınırlı menteşe; omuz, kalça, bel ve boyun küresel eklem
 * ve hafif kas direnci (yumuşak konum motoru) ile.
 * Yerel eksenler: +y yukarı, +z ön (bakış yönü), +x sol.
 */
interface PartDef { bone: Bone; shape: ShapeDef; at: Vec3; mass: number }

const cap = (halfHeight: number, radius: number): ShapeDef => ({ kind: 'capsule', halfHeight, radius });

const PARTS: PartDef[] = [
  { bone: 'pelvis', shape: { kind: 'box', half: { x: 0.16, y: 0.09, z: 0.1 } }, at: { x: 0, y: 1.0, z: 0 }, mass: 12 },
  { bone: 'chest', shape: { kind: 'box', half: { x: 0.18, y: 0.17, z: 0.11 } }, at: { x: 0, y: 1.36, z: 0 }, mass: 22 },
  { bone: 'head', shape: { kind: 'ball', radius: 0.11 }, at: { x: 0, y: 1.7, z: 0 }, mass: 5 },
  { bone: 'upperArmL', shape: cap(0.11, 0.05), at: { x: 0.24, y: 1.36, z: 0 }, mass: 2.5 },
  { bone: 'lowerArmL', shape: cap(0.1, 0.045), at: { x: 0.24, y: 1.05, z: 0 }, mass: 2 },
  { bone: 'upperArmR', shape: cap(0.11, 0.05), at: { x: -0.24, y: 1.36, z: 0 }, mass: 2.5 },
  { bone: 'lowerArmR', shape: cap(0.1, 0.045), at: { x: -0.24, y: 1.05, z: 0 }, mass: 2 },
  { bone: 'thighL', shape: cap(0.14, 0.07), at: { x: 0.09, y: 0.7, z: 0 }, mass: 10 },
  { bone: 'shinL', shape: cap(0.15, 0.055), at: { x: 0.09, y: 0.28, z: 0 }, mass: 6 },
  { bone: 'thighR', shape: cap(0.14, 0.07), at: { x: -0.09, y: 0.7, z: 0 }, mass: 10 },
  { bone: 'shinR', shape: cap(0.15, 0.055), at: { x: -0.09, y: 0.28, z: 0 }, mass: 6 },
];

type JointKind =
  | { kind: 'ball'; stiffness: number; damping: number }
  | { kind: 'hinge'; min: number; max: number };

/** a: üst parça, b: alt parça, pivot: dünyadaki eklem noktası (ayakta, yaw 0) */
const JOINTS: { a: Bone; b: Bone; pivot: Vec3; j: JointKind }[] = [
  { a: 'pelvis', b: 'chest', pivot: { x: 0, y: 1.18, z: 0 }, j: { kind: 'ball', stiffness: 40, damping: 8 } },
  { a: 'chest', b: 'head', pivot: { x: 0, y: 1.56, z: 0 }, j: { kind: 'ball', stiffness: 15, damping: 2 } },
  { a: 'chest', b: 'upperArmL', pivot: { x: 0.24, y: 1.5, z: 0 }, j: { kind: 'ball', stiffness: 2, damping: 0.6 } },
  { a: 'chest', b: 'upperArmR', pivot: { x: -0.24, y: 1.5, z: 0 }, j: { kind: 'ball', stiffness: 2, damping: 0.6 } },
  // dirsek: ön kol yalnızca öne bükülür
  { a: 'upperArmL', b: 'lowerArmL', pivot: { x: 0.24, y: 1.2, z: 0 }, j: { kind: 'hinge', min: -2.5, max: 0 } },
  { a: 'upperArmR', b: 'lowerArmR', pivot: { x: -0.24, y: 1.2, z: 0 }, j: { kind: 'hinge', min: -2.5, max: 0 } },
  { a: 'pelvis', b: 'thighL', pivot: { x: 0.09, y: 0.91, z: 0 }, j: { kind: 'ball', stiffness: 8, damping: 2 } },
  { a: 'pelvis', b: 'thighR', pivot: { x: -0.09, y: 0.91, z: 0 }, j: { kind: 'ball', stiffness: 8, damping: 2 } },
  // diz: baldır yalnızca arkaya bükülür
  { a: 'thighL', b: 'shinL', pivot: { x: 0.09, y: 0.49, z: 0 }, j: { kind: 'hinge', min: 0, max: 2.4 } },
  { a: 'thighR', b: 'shinR', pivot: { x: -0.09, y: 0.49, z: 0 }, j: { kind: 'hinge', min: 0, max: 2.4 } },
];

export const RAGDOLL_MASS = PARTS.reduce((s, p) => s + p.mass, 0);

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Ayakları `at` noktasında, `yaw` yönüne bakan bir bez bebek kurar ve itmeyi uygular. */
export function spawnRagdoll(world: PhysicsWorld, at: Vec3, yaw: number, impulse: Vec3, hitBone: Bone): RagdollSpawn {
  const R = world.R;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const q: Quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
  const place = (p: Vec3): Vec3 => ({ x: at.x + p.x * c + p.z * s, y: at.y + p.y, z: at.z - p.x * s + p.z * c });

  const ids = new Map<Bone, EntityId>();
  for (const part of PARTS) {
    const id = world.add({ shape: part.shape, position: place(part.at), rotation: q, material: 'flesh', mass: part.mass, dynamic: true, tag: 'ragdoll', ccd: true });
    const body = world.body(id);
    body.setLinearDamping(0.15);
    body.setAngularDamping(1.2);
    ids.set(part.bone, id);
  }

  const at0 = new Map(PARTS.map((p) => [p.bone, p.at]));
  for (const jd of JOINTS) {
    const a1 = sub(jd.pivot, at0.get(jd.a)!), a2 = sub(jd.pivot, at0.get(jd.b)!);
    const b1 = world.body(ids.get(jd.a)!), b2 = world.body(ids.get(jd.b)!);
    if (jd.j.kind === 'hinge') {
      const data = R.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 });
      const joint = world.raw.createImpulseJoint(data, b1, b2, true) as InstanceType<typeof R.RevoluteImpulseJoint>;
      joint.setLimits(jd.j.min, jd.j.max); // JointData alanları kurulumda uygulanmıyor, sınır sonradan verilmeli
      joint.setContactsEnabled(false);
    } else {
      const joint = world.raw.createImpulseJoint(R.JointData.spherical(a1, a2), b1, b2, true);
      joint.setContactsEnabled(false);
      // kas direnci: 0.21 derlemesinde küresel eklemin motor yöntemleri sınıfta yok, ham kümeye doğrudan gidiyoruz
      const raw = (joint as unknown as { rawSet: { jointConfigureMotorPosition(h: number, axis: number, target: number, k: number, d: number): void } }).rawSet;
      for (const axis of [R.JointAxis.AngX, R.JointAxis.AngY, R.JointAxis.AngZ]) {
        raw.jointConfigureMotorPosition(joint.handle, axis, 0, jd.j.stiffness, jd.j.damping);
      }
    }
  }

  // itmenin bir kısmı tüm gövdeye (darbe), kalanı vurulan parçaya
  const share = 0.6 / RAGDOLL_MASS;
  for (const id of ids.values()) {
    const v = world.velocity(id);
    world.setVelocity(id, { x: v.x + impulse.x * share, y: v.y + impulse.y * share, z: v.z + impulse.z * share });
  }
  const hit = ids.get(hitBone)!;
  world.applyImpulse(hit, { x: impulse.x * 0.4, y: impulse.y * 0.4, z: impulse.z * 0.4 });

  return {
    parts: PARTS.map((p) => {
      const id = ids.get(p.bone)!;
      const t = world.transform(id);
      return { id, bone: p.bone, p: t.p, q: t.q, v: world.velocity(id) };
    }),
  };
}
