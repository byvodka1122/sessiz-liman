import type { EntityId, PhysicsWorld, Vec3 } from '../physics';

/** Çömelmiş bir askerin gövde merkezi, yerden yükseklik. */
const BODY_H = 0.75;
const FLANK_DEG = 35;

export interface CoverScore { point: Vec3; score: number; /** tehditlerin kaçta kaçına karşı kapalı (0–1) */ covered: number }

/** `from` ile siper noktasındaki gövde arasında, noktanın hemen önünde bir engel var mı? */
function blocked(world: PhysicsWorld, from: Vec3, point: Vec3, exclude?: EntityId[]): boolean {
  const to = { x: point.x, y: point.y + BODY_H, z: point.z };
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-3) return false;
  const hit = world.castRay(from, { x: dx / d, y: dy / d, z: dz / d }, d, exclude);
  return !!hit && hit.dist < d - 0.35;
}

/**
 * Siper puanı: tehdide karşı ışını kesilen nokta +10, yan açıdan (±35°) da kapalıysa +2'şer,
 * uzaklık başına −0.25, tehdide 4 m'den yakınsa −5. Yüksek puan önce.
 * Siper nesnesi kırılınca ışın artık kesilmez; nokta kendiliğinden geçersiz olur.
 */
export function scoreCover(world: PhysicsWorld, candidates: Vec3[], self: Vec3, threats: Vec3[], exclude?: EntityId[]): CoverScore[] {
  const out: CoverScore[] = [];
  for (const point of candidates) {
    let score = 0, n = 0;
    for (const t of threats) {
      if (blocked(world, t, point, exclude)) {
        score += 10; n++;
        const ox = t.x - point.x, oz = t.z - point.z;
        for (const sgn of [1, -1]) {
          const a = (sgn * FLANK_DEG * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
          const side = { x: point.x + ox * c - oz * s, y: t.y, z: point.z + ox * s + oz * c };
          if (blocked(world, side, point, exclude)) score += 2;
        }
      }
      if (Math.hypot(t.x - point.x, t.z - point.z) < 4) score -= 5;
    }
    score -= 0.25 * Math.hypot(point.x - self.x, point.z - self.z);
    out.push({ point, score, covered: threats.length ? n / threats.length : 0 });
  }
  return out.sort((a, b) => b.score - a.score);
}
