import type { BodyDef, EntityId, PhysicsWorld, Vec3 } from '../sim/physics';

export type PropKind = 'barrel' | 'barrelRed' | 'crate' | 'fence' | 'waterBarrier' | 'concreteBarrier' | 'container' | 'glassPane' | 'pallet';

/** Kırılma eşiği, hasar birimi cinsinden (tüfek mermisi ≈ 30). Infinity: kırılmaz. */
export const PROP_HEALTH: Record<PropKind, number> = {
  barrel: Infinity, barrelRed: Infinity, crate: 180, fence: 90, waterBarrier: 300,
  concreteBarrier: 1200, container: Infinity, glassPane: 10, pallet: 120,
};

/** Kırılınca kaç parçaya ayrılır. */
export const PROP_PIECES: Record<PropKind, number> = {
  barrel: 0, barrelRed: 6, crate: 8, fence: 6, waterBarrier: 8, concreteBarrier: 6, container: 0, glassPane: 10, pallet: 5,
};

export function propDef(kind: PropKind, pos: Vec3, yaw: number, opts: { full?: boolean } = {}): BodyDef {
  const rotation = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
  const base = { position: pos, rotation, tag: kind };
  switch (kind) {
    case 'barrel':
      return { ...base, shape: { kind: 'cylinder', radius: 0.29, halfHeight: 0.44 }, material: 'metal', mass: opts.full === false ? 20 : 200, dynamic: true, hollow: 0.0012 };
    case 'barrelRed':
      return { ...base, shape: { kind: 'cylinder', radius: 0.29, halfHeight: 0.44 }, material: 'metal', mass: 180, dynamic: true, hollow: 0.0012 };
    case 'crate':
      return { ...base, shape: { kind: 'box', half: { x: 0.4, y: 0.4, z: 0.4 } }, material: 'wood', mass: 25, dynamic: true, hollow: 0.02 };
    case 'fence':
      return { ...base, shape: { kind: 'box', half: { x: 1.5, y: 0.55, z: 0.05 } }, material: 'wood', mass: 40, dynamic: true };
    case 'waterBarrier':
      return { ...base, shape: { kind: 'box', half: { x: 0.9, y: 0.45, z: 0.3 } }, material: 'plastic', mass: opts.full === false ? 15 : 400, dynamic: true, hollow: 0.006 };
    case 'concreteBarrier':
      return { ...base, shape: { kind: 'box', half: { x: 1.0, y: 0.45, z: 0.3 } }, material: 'concrete', mass: 1800, dynamic: true };
    case 'container':
      return { ...base, shape: { kind: 'box', half: { x: 6.1, y: 1.3, z: 1.2 } }, material: 'metal', dynamic: false, hollow: 0.002 };
    case 'glassPane':
      return { ...base, shape: { kind: 'box', half: { x: 0.75, y: 0.6, z: 0.004 } }, material: 'glass', dynamic: false };
    case 'pallet':
      return { ...base, shape: { kind: 'box', half: { x: 0.6, y: 0.07, z: 0.5 } }, material: 'wood', mass: 20, dynamic: true, hollow: 0.02 };
  }
}

export function spawnProp(world: PhysicsWorld, kind: PropKind, pos: Vec3, yaw: number, opts?: { full?: boolean }, forcedId?: EntityId): EntityId {
  return world.add(propDef(kind, pos, yaw, opts), forcedId);
}
