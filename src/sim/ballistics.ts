import { RICOCHET_MAX_DEG } from '../config';
import { MATERIALS } from './materials';
import type { EntityId, PhysicsWorld, Vec3 } from './physics';
import type { ShotHit } from './events';
import { BULLET_PUSH_SCALE } from '../config';

export interface Shot { shooter: EntityId; origin: Vec3; dir: Vec3; speed: number; damage: number; impulse: number }

const MAX_RANGE = 300;
const MAX_RICOCHETS = 2;
const MIN_SPEED = 120; // bunun altındaki mermi saplanır

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };

/**
 * Mermiyi dünyada izler: malzemeye göre deler, seker ya da durur.
 * Her isabette gövdeye itme uygular. İsabetleri sırayla döndürür.
 */
export function traceShot(world: PhysicsWorld, shot: Shot, rng: () => number, extraExclude: EntityId[] = []): ShotHit[] {
  const hits: ShotHit[] = [];
  let origin = shot.origin, dir = norm(shot.dir), speed = shot.speed, range = MAX_RANGE, ricochets = 0;
  const exclude: EntityId[] = shot.shooter >= 0 ? [shot.shooter, ...extraExclude] : [...extraExclude];

  for (let guard = 0; guard < 16 && range > 0; guard++) {
    const h = world.castRay(origin, dir, range, exclude);
    if (!h) break;
    range -= h.dist;
    const mat = world.material(h.id), m = MATERIALS[mat];
    const frac = speed / shot.speed;
    const damage = shot.damage * frac;
    const cosIn = -dot(dir, h.normal);
    const grazingDeg = (Math.asin(Math.max(-1, Math.min(1, cosIn))) * 180) / Math.PI;

    const push = (k: number) => {
      const j = shot.impulse * frac * k * BULLET_PUSH_SCALE;
      if (world.isDynamic(h.id)) world.applyImpulse(h.id, { x: dir.x * j, y: dir.y * j, z: dir.z * j }, h.point);
    };

    if (m.ricochet && grazingDeg < RICOCHET_MAX_DEG && ricochets < MAX_RICOCHETS) {
      const r = add(dir, h.normal, 2 * cosIn);
      const j = 0.05;
      const out = norm({ x: r.x + (rng() - 0.5) * j, y: r.y + (rng() - 0.5) * j, z: r.z + (rng() - 0.5) * j });
      hits.push({ id: h.id, point: h.point, normal: h.normal, material: mat, result: 'ricochet', damage: damage * 0.3, speedAfter: speed * 0.7, dir });
      push(0.3);
      ricochets++;
      speed *= 0.7;
      dir = out;
      origin = add(h.point, h.normal, 0.002);
      exclude.length = (shot.shooter >= 0 ? 1 : 0) + extraExclude.length; // sekince aynı gövdeye yeniden çarpabilir
      continue;
    }

    let after = 0;
    if (m.penetrable) {
      const hollow = world.def(h.id).hollow;
      const through = world.exitDistance(h.id, h.point, dir, 5) ?? 5;
      const cm = (hollow ? Math.min(through, hollow * 2 / Math.max(cosIn, 0.2)) : through) * 100;
      after = speed * Math.pow(1 - m.speedLossPerCm, cm);
      if (after < MIN_SPEED) after = 0;
    }
    if (after > 0) {
      hits.push({ id: h.id, point: h.point, normal: h.normal, material: mat, result: 'penetrate', damage, speedAfter: after, dir });
      push(0.4);
      speed = after;
      origin = add(h.point, dir, 0.001);
      exclude.push(h.id);
    } else {
      hits.push({ id: h.id, point: h.point, normal: h.normal, material: mat, result: 'stop', damage, speedAfter: 0, dir });
      push(1);
      break;
    }
  }
  return hits;
}
