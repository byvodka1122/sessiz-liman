import type { EntityId, PhysicsWorld, Vec3 } from '../physics';
import type { GameEvent } from '../events';

/** Duyma menzilleri (m). */
export const HEARING = { shotSuppressed: 8, shot: 40, explode: 60, breakGlass: 20, break: 20 } as const;

/**
 * Görüş: menzil, yatay görüş açısı ve görüş hattı.
 * `facing` oyuncuyla aynı kural: ileri = (sin f, cos f).
 * Hedefin kendi gövdesine çarpan ışın görünür sayılır (hedefin yarıçapı payı).
 */
export function canSee(world: PhysicsWorld, eye: Vec3, facing: number, target: Vec3, fovDeg = 110, range = 30, exclude?: EntityId[]): boolean {
  const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > range) return false;
  if (dist < 1e-3) return true;
  const hd = Math.hypot(dx, dz);
  if (hd > 1e-3 && fovDeg < 360) {
    const cos = (Math.sin(facing) * dx + Math.cos(facing) * dz) / hd;
    if (cos < Math.cos(((fovDeg / 2) * Math.PI) / 180)) return false;
  }
  const hit = world.castRay(eye, { x: dx / dist, y: dy / dist, z: dz / dist }, dist, exclude);
  return !hit || hit.dist >= dist - 0.45;
}

/** Sesin kaynağı (yoksa null). */
export function noiseSource(e: GameEvent): { at: Vec3; range: number } | null {
  switch (e.t) {
    case 'shot': return { at: e.origin, range: e.suppressed ? HEARING.shotSuppressed : HEARING.shot };
    case 'explode': return { at: e.at, range: HEARING.explode };
    case 'break': return e.pieces.length ? { at: e.pieces[0].p, range: e.kind === 'glassPane' ? HEARING.breakGlass : HEARING.break } : null;
    default: return null;
  }
}

export function hears(e: GameEvent, listener: Vec3): boolean {
  const s = noiseSource(e);
  if (!s) return false;
  return Math.hypot(s.at.x - listener.x, s.at.y - listener.y, s.at.z - listener.z) <= s.range;
}
