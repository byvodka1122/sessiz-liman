import { MAX_ACTIVE_BODIES } from '../config';
import { mulberry32 } from '../core/rng';
import { propDef, PROP_PIECES, type PropKind } from '../level/props';
import { explode } from './explosions';
import type { EntityId, PhysicsWorld, Quat, ShapeDef, Vec3 } from './physics';
import type { GameEvent, PieceSpawn } from './events';

type Plane = { n: Vec3; d: number }; // n·x ≤ d
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

function shapePlanes(s: ShapeDef): Plane[] {
  if (s.kind === 'box') {
    const h = s.half;
    return [
      { n: { x: 1, y: 0, z: 0 }, d: h.x }, { n: { x: -1, y: 0, z: 0 }, d: h.x },
      { n: { x: 0, y: 1, z: 0 }, d: h.y }, { n: { x: 0, y: -1, z: 0 }, d: h.y },
      { n: { x: 0, y: 0, z: 1 }, d: h.z }, { n: { x: 0, y: 0, z: -1 }, d: h.z },
    ];
  }
  if (s.kind === 'cylinder') {
    const N = 32, out: Plane[] = [{ n: { x: 0, y: 1, z: 0 }, d: s.halfHeight }, { n: { x: 0, y: -1, z: 0 }, d: s.halfHeight }];
    for (let i = 0; i < N; i++) {
      const a = ((i + 0.5) / N) * Math.PI * 2;
      out.push({ n: { x: Math.cos(a), y: 0, z: Math.sin(a) }, d: s.radius * Math.cos(Math.PI / N) });
    }
    return out;
  }
  throw new Error(`fracture: unsupported shape ${s.kind}`);
}

function inside(p: Vec3, planes: Plane[], eps = 1e-7) {
  for (const pl of planes) if (dot(pl.n, p) > pl.d + eps) return false;
  return true;
}

/** Düzlemlerin kesişimi olan dışbükey hücrenin köşeleri ve hacmi. */
function cell(planes: Plane[]): { pts: Vec3[]; volume: number } {
  const pts: Vec3[] = [], onPlane: number[][] = planes.map(() => []);
  const key = new Set<string>();
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++) {
      const cij = cross(planes[i].n, planes[j].n);
      for (let k = j + 1; k < planes.length; k++) {
        const det = dot(planes[k].n, cij);
        if (Math.abs(det) < 1e-9) continue;
        const a = planes[i], b = planes[j], c = planes[k];
        const t1 = cross(b.n, c.n), t2 = cross(c.n, a.n);
        const p = { x: (a.d * t1.x + b.d * t2.x + c.d * cij.x) / det, y: (a.d * t1.y + b.d * t2.y + c.d * cij.y) / det, z: (a.d * t1.z + b.d * t2.z + c.d * cij.z) / det };
        if (!inside(p, planes)) continue;
        const kk = `${p.x.toFixed(6)},${p.y.toFixed(6)},${p.z.toFixed(6)}`;
        if (key.has(kk)) continue;
        key.add(kk);
        pts.push(p);
      }
    }
  for (let pi = 0; pi < pts.length; pi++)
    for (let q = 0; q < planes.length; q++) if (Math.abs(dot(planes[q].n, pts[pi]) - planes[q].d) < 1e-6) onPlane[q].push(pi);
  // hacim = 1/3 Σ d·Alan (düzlem normalleri dışa dönük)
  let volume = 0;
  for (let q = 0; q < planes.length; q++) {
    const idx = onPlane[q];
    if (idx.length < 3) continue;
    const c = idx.reduce((s, i) => ({ x: s.x + pts[i].x / idx.length, y: s.y + pts[i].y / idx.length, z: s.z + pts[i].z / idx.length }), { x: 0, y: 0, z: 0 });
    const n = planes[q].n;
    const u = Math.abs(n.x) < 0.9 ? cross(n, { x: 1, y: 0, z: 0 }) : cross(n, { x: 0, y: 1, z: 0 });
    const ul = Math.hypot(u.x, u.y, u.z); u.x /= ul; u.y /= ul; u.z /= ul;
    const v = cross(n, u);
    const sorted = [...idx].sort((i1, i2) => {
      const a1 = sub(pts[i1], c), a2 = sub(pts[i2], c);
      return Math.atan2(dot(a1, v), dot(a1, u)) - Math.atan2(dot(a2, v), dot(a2, u));
    });
    let area = 0;
    for (let s = 0; s < sorted.length; s++) {
      const a = sub(pts[sorted[s]], c), b = sub(pts[sorted[(s + 1) % sorted.length]], c);
      area += dot(cross(a, b), n) / 2;
    }
    volume += (planes[q].d * Math.abs(area)) / 3;
  }
  return { pts, volume };
}

function fractureCells(shape: ShapeDef, seed: number, pieces: number, bias?: Vec3) {
  const base = shapePlanes(shape), rng = mulberry32(seed);
  const ext = shape.kind === 'box' ? shape.half : shape.kind === 'cylinder' ? { x: shape.radius, y: shape.halfHeight, z: shape.radius } : { x: 1, y: 1, z: 1 };
  const seeds: Vec3[] = [];
  for (let g = 0; seeds.length < pieces && g < pieces * 200; g++) {
    let p = { x: (rng() * 2 - 1) * ext.x, y: (rng() * 2 - 1) * ext.y, z: (rng() * 2 - 1) * ext.z };
    if (bias && seeds.length < pieces / 2) {
      // darbe noktasına yakın daha küçük parçalar; darbe noktası şeklin içine kıstırılır
      const bx = Math.max(-ext.x, Math.min(ext.x, bias.x)), by = Math.max(-ext.y, Math.min(ext.y, bias.y)), bz = Math.max(-ext.z, Math.min(ext.z, bias.z));
      p = { x: (p.x + bx) / 2, y: (p.y + by) / 2, z: (p.z + bz) / 2 };
    }
    if (inside(p, base)) seeds.push(p);
  }
  const out: { pts: Vec3[]; volume: number }[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const planes = [...base];
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const n = sub(seeds[j], seeds[i]), l = Math.hypot(n.x, n.y, n.z);
      if (l < 1e-6) continue;
      const nn = { x: n.x / l, y: n.y / l, z: n.z / l };
      planes.push({ n: nn, d: dot(nn, { x: (seeds[i].x + seeds[j].x) / 2, y: (seeds[i].y + seeds[j].y) / 2, z: (seeds[i].z + seeds[j].z) / 2 }) });
    }
    const c = cell(planes);
    if (c.pts.length >= 4 && c.volume > 1e-7) out.push(c);
  }
  return out;
}

const toArr = (pts: Vec3[]) => { const a = new Float32Array(pts.length * 3); pts.forEach((p, i) => { a[i * 3] = p.x; a[i * 3 + 1] = p.y; a[i * 3 + 2] = p.z; }); return a; };

/** Şekli Voronoi hücrelerine böler; her parça şeklin yerel ekseninde dışbükey nokta kümesidir. */
export function fracture(shape: ShapeDef, seed: number, pieces: number): Float32Array[] {
  return fractureCells(shape, seed, pieces).map((c) => toArr(c.pts));
}

function rotate(q: Quat, v: Vec3): Vec3 {
  const u = { x: q.x, y: q.y, z: q.z }, s = q.w;
  const a = dot(u, v), b = s * s - dot(u, u), c = cross(u, v);
  return { x: 2 * a * u.x + b * v.x + 2 * s * c.x, y: 2 * a * u.y + b * v.y + 2 * s * c.y, z: 2 * a * u.z + b * v.z + 2 * s * c.z };
}
const inv = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

interface Rec { kind: PropKind; hp: number; seed: number; fuse: number | null; leaks: number }

export type DamageCause = 'bullet' | 'explosion' | 'melee';

export class Destruction {
  private recs = new Map<EntityId, Rec>();
  private pieces: EntityId[] = [];
  private removed: EntityId[] = [];
  destroyedCount = 0;
  piecesCreated = 0;
  /** Patlama hasarını kayıtlı olmayan gövdelere (oyuncu, düşman) iletmek için GameSim bağlar. */
  onExplosionDamage: (id: EntityId, dmg: number, at: Vec3, dir: Vec3) => void = () => {};

  constructor(private world: PhysicsWorld, private emit: (e: GameEvent) => void) {}

  register(id: EntityId, kind: PropKind, health: number, seed: number): void {
    this.recs.set(id, { kind, hp: health, seed, fuse: null, leaks: 0 });
  }

  isRegistered(id: EntityId): boolean { return this.recs.has(id); }
  kindOf(id: EntityId): PropKind | undefined { return this.recs.get(id)?.kind; }

  damage(id: EntityId, amount: number, at: Vec3, dir: Vec3, cause: DamageCause = 'bullet'): void {
    const r = this.recs.get(id);
    if (!r || !this.world.has(id)) return;
    if (r.kind === 'waterBarrier' && cause === 'bullet' && r.leaks < 12) {
      r.leaks++;
      this.emit({ t: 'leak', id, at, dir: { x: -dir.x, y: 0, z: -dir.z }, fluid: 'water' });
    }
    if (r.kind === 'barrelRed') {
      if (r.fuse === null) {
        r.fuse = cause === 'explosion' ? 0.3 : 3;
        this.emit({ t: 'leak', id, at, dir: { x: -dir.x, y: 0, z: -dir.z }, fluid: 'fuel' });
        this.emit({ t: 'ignite', id });
      } else if (cause === 'explosion') r.fuse = Math.min(r.fuse, 0.3);
      return;
    }
    r.hp -= amount;
    if (r.hp <= 0) this.shatter(id, r, at, dir, cause === 'explosion' ? 6 : 2.5);
  }

  tick(dt: number): void {
    for (const [id, r] of [...this.recs]) {
      if (r.fuse === null) continue;
      r.fuse -= dt;
      if (r.fuse <= 0 && this.world.has(id)) {
        const at = this.world.transform(id).p;
        this.shatter(id, r, at, { x: 0, y: 1, z: 0 }, 9);
        explode(this.world, at, this.emit, (hid, dmg, p, d) => {
          if (this.recs.has(hid)) this.damage(hid, dmg, p, d, 'explosion');
          else this.onExplosionDamage(hid, dmg, p, d);
        });
      }
    }
  }

  private shatter(id: EntityId, r: Rec, at: Vec3, dir: Vec3, burst: number) {
    const world = this.world, def = world.def(id), t = world.transform(id), v = world.velocity(id), mass = world.mass(id);
    const localHit = rotate(inv(t.q), sub(at, t.p));
    const cells = PROP_PIECES[r.kind] > 0 ? fractureCells(def.shape, r.seed, PROP_PIECES[r.kind], localHit) : [];
    world.remove(id);
    this.recs.delete(id);
    this.destroyedCount++;
    const total = cells.reduce((s, c) => s + c.volume, 0);
    const rng = mulberry32(r.seed ^ 0x9e3779b9);
    const spawns: PieceSpawn[] = [];
    for (const c of cells) {
      const ctr = c.pts.reduce((s, p) => ({ x: s.x + p.x / c.pts.length, y: s.y + p.y / c.pts.length, z: s.z + p.z / c.pts.length }), { x: 0, y: 0, z: 0 });
      const local = toArr(c.pts.map((p) => sub(p, ctr)));
      const off = rotate(t.q, ctr);
      const p = { x: t.p.x + off.x, y: t.p.y + off.y, z: t.p.z + off.z };
      const out = sub(p, at), ol = Math.hypot(out.x, out.y, out.z) || 1;
      const k = burst * (0.5 + rng());
      const pv = { x: v.x + dir.x * k * 0.6 + (out.x / ol) * k * 0.5, y: v.y + Math.abs(dir.y) * k * 0.3 + (out.y / ol) * k * 0.4 + 0.5, z: v.z + dir.z * k * 0.6 + (out.z / ol) * k * 0.5 };
      const pw = { x: (rng() - 0.5) * 12, y: (rng() - 0.5) * 12, z: (rng() - 0.5) * 12 };
      const pid = world.add({ shape: { kind: 'convex', points: local }, position: p, rotation: t.q, material: def.material, mass: Math.max(0.05, (mass || 1) * (c.volume / total)), dynamic: true, ccd: true, tag: 'piece' });
      world.setVelocity(pid, pv, pw);
      this.pieces.push(pid);
      this.piecesCreated++;
      spawns.push({ id: pid, points: local, p, q: t.q, v: pv, w: pw, material: def.material });
    }
    this.emit({ t: 'break', id, kind: r.kind, pieces: spawns });
    this.enforceBudget();
  }

  /** Etkin gövde sayısı sınırı aşılınca en eski parçaları (önce uyuyanları) siler. */
  enforceBudget(): void {
    let over = this.world.activeCount() - MAX_ACTIVE_BODIES;
    if (over <= 0) return;
    this.pieces = this.pieces.filter((p) => this.world.has(p));
    const sleeping = this.pieces.filter((p) => this.world.isSleeping(p));
    const order = [...sleeping, ...this.pieces.filter((p) => !this.world.isSleeping(p))];
    for (const p of order) {
      if (over <= 0) break;
      this.world.remove(p);
      this.removed.push(p);
      over--;
    }
    this.pieces = this.pieces.filter((p) => this.world.has(p));
  }

  removedSinceLastDrain(): EntityId[] {
    const r = this.removed;
    this.removed = [];
    return r;
  }
}

export { propDef };
