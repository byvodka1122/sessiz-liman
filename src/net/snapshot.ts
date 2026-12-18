import type { Snapshot, SnapshotBody, PlayerNetState, EnemyNetState } from '../sim/gamesim';
import type { ShapeDef, Quat, Vec3 } from '../sim/physics';
import type { MaterialKind } from '../sim/materials';
import { Reader, Writer } from './protocol';

const MATERIALS: MaterialKind[] = ['wood', 'metal', 'concrete', 'plastic', 'glass', 'flesh'];
const STANCES = ['stand', 'crouch', 'slide', 'vault'] as const;
const LIFE = ['alive', 'downed', 'dead'] as const;
const WEAPONS = ['rifle', 'pistol'] as const;
const KINDS = ['rifleman', 'shotgunner', 'sniper'] as const;
const STATES = ['patrol', 'alert', 'cover', 'suppress', 'flank', 'grenade', 'dead'] as const;
const STEPS = ['landing', 'containers', 'door', 'warehouse', 'done'] as const;

const MM = 1000;
const Q16 = 32767;

const wPos = (w: Writer, p: Vec3) => { w.i32(Math.round(p.x * MM)).i32(Math.round(p.y * MM)).i32(Math.round(p.z * MM)); };
const rPos = (r: Reader): Vec3 => ({ x: r.i32() / MM, y: r.i32() / MM, z: r.i32() / MM });
const wQuat = (w: Writer, q: Quat) => {
  const s = q.w < 0 ? -1 : 1; // aynı dönüş; w ≥ 0 tutulur
  w.i16(Math.round(q.x * s * Q16)).i16(Math.round(q.y * s * Q16)).i16(Math.round(q.z * s * Q16)).i16(Math.round(q.w * s * Q16));
};
const rQuat = (r: Reader): Quat => {
  const x = r.i16() / Q16, y = r.i16() / Q16, z = r.i16() / Q16, w = r.i16() / Q16;
  const l = Math.hypot(x, y, z, w) || 1;
  return { x: x / l, y: y / l, z: z / l, w: w / l };
};
const wVecF = (w: Writer, v: Vec3) => { w.f32(v.x).f32(v.y).f32(v.z); };
const rVecF = (r: Reader): Vec3 => ({ x: r.f32(), y: r.f32(), z: r.f32() });

function wShape(w: Writer, s: ShapeDef) {
  switch (s.kind) {
    case 'box': w.u8w(0); wVecF(w, s.half); break;
    case 'cylinder': w.u8w(1).f32(s.radius).f32(s.halfHeight); break;
    case 'capsule': w.u8w(2).f32(s.radius).f32(s.halfHeight); break;
    case 'ball': w.u8w(3).f32(s.radius); break;
    case 'convex': {
      w.u8w(4).u16(s.points.length);
      for (let i = 0; i < s.points.length; i++) w.f32(s.points[i]);
      break;
    }
  }
}
function rShape(r: Reader): ShapeDef {
  const k = r.u8r();
  if (k === 0) return { kind: 'box', half: rVecF(r) };
  if (k === 1) { const radius = r.f32(); return { kind: 'cylinder', radius, halfHeight: r.f32() }; }
  if (k === 2) { const radius = r.f32(); return { kind: 'capsule', radius, halfHeight: r.f32() }; }
  if (k === 3) return { kind: 'ball', radius: r.f32() };
  const n = r.u16();
  const points = new Float32Array(n);
  for (let i = 0; i < n; i++) points[i] = r.f32();
  return { kind: 'convex', points };
}

const samePose = (a: SnapshotBody, b: SnapshotBody) =>
  Math.round(a.p.x * MM) === Math.round(b.p.x * MM) && Math.round(a.p.y * MM) === Math.round(b.p.y * MM) && Math.round(a.p.z * MM) === Math.round(b.p.z * MM) &&
  Math.abs(a.q.x * b.q.x + a.q.y * b.q.y + a.q.z * b.q.z + a.q.w * b.q.w) > 1 - 1e-9;

/**
 * Anlık görüntüyü ikiliye çevirir. `baseline` verilirse, oradakiyle aynı pozdaki
 * (şekli taşımayan) gövdeler atlanır.
 */
export function encodeSnapshot(s: Snapshot, baseline?: Snapshot): ArrayBuffer {
  const w = new Writer();
  w.u32(s.tick);
  const base = baseline ? new Map(baseline.bodies.map((b) => [b.id, b])) : null;
  const bodies = base ? s.bodies.filter((b) => b.shape || !base.has(b.id) || !samePose(b, base.get(b.id)!)) : s.bodies;
  w.u32(bodies.length);
  for (const b of bodies) {
    w.u32(b.id);
    wPos(w, b.p);
    wQuat(w, b.q);
    const flags = (b.shape ? 1 : 0) | (b.kind !== undefined ? 2 : 0) | (b.material ? 4 : 0);
    w.u8w(flags);
    if (b.shape) wShape(w, b.shape);
    if (b.kind !== undefined) w.str(b.kind);
    if (b.material) w.u8w(MATERIALS.indexOf(b.material));
  }
  w.u32(s.removed.length);
  for (const id of s.removed) w.u32(id);

  w.u8w(s.players.length);
  for (const p of s.players) writePlayer(w, p);
  w.u16(s.enemies.length);
  for (const e of s.enemies) writeEnemy(w, e);

  const m = s.mission;
  w.u8w(STEPS.indexOf(m.step)).u8w(STEPS.indexOf(m.checkpoint)).str(m.objective).f32(m.doorProgress).f64(m.timeS);
  w.u32(s.ackSeq[0]).u32(s.ackSeq[1]);
  return w.done();
}

/** Yalnızca mesajdaki gövdeler döner; atlananları alıcı önceki durumundan korur. */
export function decodeSnapshot(buf: ArrayBuffer, _baseline?: Snapshot): Snapshot {
  const r = new Reader(buf);
  const tick = r.u32();
  const nb = r.u32();
  const bodies: SnapshotBody[] = [];
  for (let i = 0; i < nb; i++) {
    const id = r.u32(), p = rPos(r), q = rQuat(r), flags = r.u8r();
    const b: SnapshotBody = { id, p, q };
    if (flags & 1) b.shape = rShape(r);
    if (flags & 2) b.kind = r.str();
    if (flags & 4) b.material = MATERIALS[r.u8r()];
    bodies.push(b);
  }
  const nr = r.u32();
  const removed: number[] = [];
  for (let i = 0; i < nr; i++) removed.push(r.u32());
  const np = r.u8r();
  const players: PlayerNetState[] = [];
  for (let i = 0; i < np; i++) players.push(readPlayer(r));
  const ne = r.u16();
  const enemies: EnemyNetState[] = [];
  for (let i = 0; i < ne; i++) enemies.push(readEnemy(r));
  const step = STEPS[r.u8r()], checkpoint = STEPS[r.u8r()], objective = r.str(), doorProgress = r.f32(), timeS = r.f64();
  const ackSeq: [number, number] = [r.u32(), r.u32()];
  return { tick, bodies, removed, players, enemies, mission: { step, checkpoint, objective, doorProgress, timeS }, ackSeq };
}

function writePlayer(w: Writer, p: PlayerNetState) {
  const m = p.move;
  w.u8w(p.slot).u32(p.id);
  wVecF(w, m.p);
  w.f32(m.vx).f32(m.vy).f32(m.vz).f32(m.stamina);
  w.u8w((m.exhausted ? 1 : 0) | (m.tactical ? 2 : 0) | (m.running ? 4 : 0));
  w.u8w(STANCES.indexOf(m.stance)).u16(m.prevButtons).f32(m.facing).f32(m.vaultT);
  wVecF(w, m.vaultFrom); wVecF(w, m.vaultTo);
  w.f32(m.sinceSprint);
  w.f32(p.hp).u8w(LIFE.indexOf(p.life)).f32(p.downedLeft).f32(p.reviveProgress);
  w.u8w(WEAPONS.indexOf(p.weapon)).u16(p.mag).u16(p.reserve).u8w(p.grenades).u8w(p.reloading ? 1 : 0);
}
function readPlayer(r: Reader): PlayerNetState {
  const slot = r.u8r() as 0 | 1, id = r.u32();
  const p = rVecF(r);
  const vx = r.f32(), vy = r.f32(), vz = r.f32(), stamina = r.f32();
  const fl = r.u8r();
  const stance = STANCES[r.u8r()], prevButtons = r.u16(), facing = r.f32(), vaultT = r.f32();
  const vaultFrom = rVecF(r), vaultTo = rVecF(r);
  const sinceSprint = r.f32();
  const hp = r.f32(), life = LIFE[r.u8r()], downedLeft = r.f32(), reviveProgress = r.f32();
  const weapon = WEAPONS[r.u8r()], mag = r.u16(), reserve = r.u16(), grenades = r.u8r(), reloading = r.u8r() === 1;
  return {
    slot, id, hp, life, downedLeft, reviveProgress, weapon, mag, reserve, grenades, reloading,
    move: { p, vx, vy, vz, stamina, exhausted: !!(fl & 1), tactical: !!(fl & 2), running: !!(fl & 4), stance, prevButtons, facing, vaultT, vaultFrom, vaultTo, sinceSprint },
  };
}

function writeEnemy(w: Writer, e: EnemyNetState) {
  w.u32(e.id).u8w(KINDS.indexOf(e.kind));
  wPos(w, e.p);
  w.f32(e.facing).u8w(STANCES.indexOf(e.stance)).u8w(STATES.indexOf(e.state)).f32(e.hp);
  w.u8w(e.laser ? 1 : 0);
  if (e.laser) { wPos(w, e.laser.from); wPos(w, e.laser.to); }
}
function readEnemy(r: Reader): EnemyNetState {
  const id = r.u32(), kind = KINDS[r.u8r()], p = rPos(r), facing = r.f32(), stance = STANCES[r.u8r()], state = STATES[r.u8r()], hp = r.f32();
  const laser = r.u8r() ? { from: rPos(r), to: rPos(r) } : null;
  return { id, kind, p, facing, stance, state, hp, laser };
}
