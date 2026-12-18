import type { EntityId, Vec3 } from '../sim/physics';
import { TICK_HZ } from '../config';

const KEEP_TICKS = Math.round(0.5 * TICK_HZ); // son 500 ms
const RADIUS = 0.3;

interface Pose { p: Vec3; low: boolean }

/**
 * Düşman konum geçmişi. Rapier'de yerinden oynatılan gövde bir sonraki fizik adımına kadar
 * ışın sorgularında görünmediği için geriye sarma, kayıtlı kapsüllere karşı hesapla yapılır.
 */
export class LagComp {
  private hist: { tick: number; poses: Map<EntityId, Pose> }[] = [];
  private current: Map<EntityId, Pose> | null = null;

  record(tick: number, enemies: { id: EntityId; p: Vec3; low?: boolean }[]): void {
    this.hist.push({ tick, poses: new Map(enemies.map((e) => [e.id, { p: { ...e.p }, low: !!e.low }])) });
    while (this.hist.length && this.hist[0].tick < tick - KEEP_TICKS) this.hist.shift();
  }

  /** `tick` anındaki (kesirli olabilir, 500 ms'ye sıkıştırılır) konumlarla `fn`'i çalıştırır. */
  rewind<T>(tick: number, fn: () => T): T {
    const prev = this.current;
    this.current = this.at(tick);
    try { return fn(); } finally { this.current = prev; }
  }

  private at(tick: number): Map<EntityId, Pose> {
    const h = this.hist;
    if (!h.length) return new Map();
    if (tick <= h[0].tick) return h[0].poses;
    if (tick >= h[h.length - 1].tick) return h[h.length - 1].poses;
    let i = h.length - 2;
    while (i > 0 && h[i].tick > tick) i--;
    const a = h[i], b = h[i + 1], t = (tick - a.tick) / (b.tick - a.tick);
    const out = new Map<EntityId, Pose>();
    for (const [id, pb] of b.poses) {
      const pa = a.poses.get(id);
      out.set(id, pa ? { p: { x: pa.p.x + (pb.p.x - pa.p.x) * t, y: pa.p.y + (pb.p.y - pa.p.y) * t, z: pa.p.z + (pb.p.z - pa.p.z) * t }, low: t < 0.5 ? pa.low : pb.low } : pb);
    }
    return out;
  }

  /** Işının ilk çarptığı düşman kapsülü (geriye sarılmışsa o konumlarla). */
  raycast(origin: Vec3, dir: Vec3, maxDist: number): { id: EntityId; point: Vec3; dist: number } | null {
    const poses = this.current ?? (this.hist.length ? this.hist[this.hist.length - 1].poses : null);
    if (!poses) return null;
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const d = { x: dir.x / l, y: dir.y / l, z: dir.z / l };
    let best: { id: EntityId; point: Vec3; dist: number } | null = null;
    for (const [id, pose] of poses) {
      const top = pose.low ? 0.9 : 1.5;
      const t = rayCapsule(origin, d, { x: pose.p.x, y: pose.p.y + RADIUS, z: pose.p.z }, { x: pose.p.x, y: pose.p.y + top, z: pose.p.z }, RADIUS);
      if (t === null || t > maxDist || (best && t >= best.dist)) continue;
      best = { id, dist: t, point: { x: origin.x + d.x * t, y: origin.y + d.y * t, z: origin.z + d.z * t } };
    }
    return best;
  }
}

/** Işın–kapsül kesişimi: en yakın yaklaşma noktasından geri giderek giriş mesafesi (yaklaşık). */
function rayCapsule(o: Vec3, d: Vec3, a: Vec3, b: Vec3, r: number): number | null {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const ao = { x: o.x - a.x, y: o.y - a.y, z: o.z - a.z };
  const dd = 1, ee = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z, de = d.x * ab.x + d.y * ab.y + d.z * ab.z;
  const dao = d.x * ao.x + d.y * ao.y + d.z * ao.z, eao = ab.x * ao.x + ab.y * ao.y + ab.z * ao.z;
  const den = dd * ee - de * de;
  let s = den > 1e-9 ? (de * eao - ee * dao) / den : -dao; // ışın parametresi
  let u = ee > 1e-9 ? (eao + s * de) / ee : 0; // doğru parçası parametresi
  u = Math.max(0, Math.min(1, u));
  s = Math.max(0, (u * de - dao)); // u sabitken ışın üzerindeki en yakın nokta
  const px = o.x + d.x * s - (a.x + ab.x * u), py = o.y + d.y * s - (a.y + ab.y * u), pz = o.z + d.z * s - (a.z + ab.z * u);
  const dist2 = px * px + py * py + pz * pz;
  if (dist2 > r * r) return null;
  return Math.max(0, s - Math.sqrt(r * r - dist2));
}
