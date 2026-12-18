import { EXPLOSION_RADIUS } from '../config';
import type { EntityId, PhysicsWorld, Vec3 } from './physics';
import type { GameEvent } from './events';

const MAX_IMPULSE = 900; // N·s, merkezde
const MAX_DV = 15; // m/s, bir gövdeye verilebilecek en büyük hız değişimi
export const EXPLOSION_DAMAGE = 200;

/** 5 m yarıçapta, mesafeyle doğrusal azalan itme ve hasar. */
export function explode(world: PhysicsWorld, at: Vec3, emit: (e: GameEvent) => void, damageFn: (id: EntityId, dmg: number, at: Vec3, dir: Vec3) => void): void {
  emit({ t: 'explode', at });
  const ids = world.overlapSphere(at, EXPLOSION_RADIUS);
  for (const id of ids) {
    if (!world.has(id)) continue;
    const b = world.body(id);
    if (b.isFixed()) continue;
    const p = world.transform(id).p;
    const dx = p.x - at.x, dy = p.y - at.y, dz = p.z - at.z;
    const d = Math.hypot(dx, dy, dz);
    const k = Math.max(0, 1 - d / EXPLOSION_RADIUS);
    if (k <= 0) continue;
    const l = d || 1;
    const dir = { x: dx / l, y: dy / l + 0.35, z: dz / l };
    const dl = Math.hypot(dir.x, dir.y, dir.z);
    dir.x /= dl; dir.y /= dl; dir.z /= dl;
    if (b.isDynamic()) {
      const mag = Math.min(MAX_IMPULSE * k, world.mass(id) * MAX_DV);
      world.applyImpulse(id, { x: dir.x * mag, y: dir.y * mag, z: dir.z * mag }, { x: p.x - dir.x * 0.1, y: p.y - dir.y * 0.1, z: p.z - dir.z * 0.1 });
    }
    damageFn(id, EXPLOSION_DAMAGE * k, p, dir);
  }
}
