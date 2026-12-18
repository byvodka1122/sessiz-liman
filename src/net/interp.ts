import { INTERP_DELAY_MS, TICK_HZ } from '../config';
import type { Snapshot, SnapshotBody } from '../sim/gamesim';
import type { Quat, Vec3 } from '../sim/physics';

const TICK_MS = 1000 / TICK_HZ;
const MAX_EXTRAP_TICKS = Math.round(250 / TICK_MS); // en fazla 250 ms ileri tahmin
const KEEP = 90;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
const nlerpQ = (a: Quat, b: Quat, t: number): Quat => {
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = lerp(a.x, b.x * s, t), y = lerp(a.y, b.y * s, t), z = lerp(a.z, b.z * s, t), w = lerp(a.w, b.w * s, t);
  const l = Math.hypot(x, y, z, w) || 1;
  return { x: x / l, y: y / l, z: z / l, w: w / l };
};
const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

/**
 * Gelen anlık görüntüleri `INTERP_DELAY_MS` geriden yumuşatır.
 * Eski tick'li görüntü atılır; görüntü gelmezse en fazla 250 ms ileri tahmin edilir.
 */
export class InterpBuffer {
  private snaps: Snapshot[] = [];
  private offset: number | null = null;

  push(s: Snapshot, arrivalMs: number): void {
    const newest = this.snaps[this.snaps.length - 1];
    if (newest && s.tick <= newest.tick) return; // eski ya da tekrar
    this.snaps.push(s);
    if (this.snaps.length > KEEP) this.snaps.shift();
    // sunucu saati ≈ yerel saat + offset; en az gecikmeli paketi izle, yavaşça uyum sağla
    const sample = s.tick * TICK_MS - arrivalMs;
    if (this.offset === null || sample > this.offset) this.offset = sample;
    else this.offset += (sample - this.offset) * 0.02;
  }

  clear(): void { this.snaps = []; this.offset = null; }

  get newestTick(): number { return this.snaps.length ? this.snaps[this.snaps.length - 1].tick : -1; }

  sample(nowMs: number): Snapshot | null {
    const n = this.snaps.length;
    if (!n || this.offset === null) return null;
    const tickF = (nowMs + this.offset - INTERP_DELAY_MS) / TICK_MS;
    const first = this.snaps[0], last = this.snaps[n - 1];
    if (tickF <= first.tick) return { ...first };
    if (tickF >= last.tick) {
      if (n < 2) return { ...last, tick: last.tick };
      const prev = this.snaps[n - 2];
      const ahead = Math.min(tickF - last.tick, MAX_EXTRAP_TICKS);
      const k = ahead / (last.tick - prev.tick);
      return this.blend(prev, last, 1 + k, last.tick + ahead);
    }
    let i = n - 2;
    while (i > 0 && this.snaps[i].tick > tickF) i--;
    const a = this.snaps[i], b = this.snaps[i + 1];
    return this.blend(a, b, (tickF - a.tick) / (b.tick - a.tick), tickF);
  }

  /** t ∈ [0,1] ara değer; t > 1 ileri tahmin. Gövde kümesini b belirler. */
  private blend(a: Snapshot, b: Snapshot, t: number, tick: number): Snapshot {
    const ab = new Map(a.bodies.map((x) => [x.id, x]));
    const bodies: SnapshotBody[] = b.bodies.map((bb) => {
      const aa = ab.get(bb.id);
      if (!aa) return bb;
      return { ...bb, p: lerpV(aa.p, bb.p, t), q: nlerpQ(aa.q, bb.q, Math.min(1, t)) };
    });
    const ap = new Map(a.players.map((p) => [p.slot, p]));
    const players = b.players.map((pb) => {
      const pa = ap.get(pb.slot);
      if (!pa) return pb;
      return { ...pb, move: { ...pb.move, p: lerpV(pa.move.p, pb.move.p, t), facing: lerpAngle(pa.move.facing, pb.move.facing, Math.min(1, t)) } };
    });
    const ae = new Map(a.enemies.map((e) => [e.id, e]));
    const enemies = b.enemies.map((eb) => {
      const ea = ae.get(eb.id);
      if (!ea || eb.state === 'dead') return eb;
      return { ...eb, p: lerpV(ea.p, eb.p, t), facing: lerpAngle(ea.facing, eb.facing, Math.min(1, t)) };
    });
    return { ...b, tick, bodies, players, enemies };
  }
}
