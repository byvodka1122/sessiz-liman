import { DT } from '../config';
import { mulberry32 } from '../core/rng';
import { PhysicsWorld, type BodyDef, type EntityId, type Quat, type Vec3 } from './physics';
import { PlayerController, type PlayerMoveState } from './player';
import { WeaponState, GRENADE_FUSE, grenadeDistance, type WeaponKind } from './weapons';
import { Health, giveAmmo, type LifeState } from './health';
import { Btn, MUZZLE_CROUCH, MUZZLE_STAND, emptyInput, pressed, type InputFrame } from './input';
import { traceShot, type Shot } from './ballistics';
import { Destruction, type DamageCause } from './destruction';
import { explode } from './explosions';
import { spawnRagdoll } from './ragdoll';
import { Enemy, type AiContext, type AiTarget, type EnemyKind, type EnemyState } from './ai/enemy';
import { Mission, type MissionHost } from './mission';
import type { Bone, GameEvent } from './events';
import { PROP_HEALTH, PROP_PIECES, spawnProp } from '../level/props';
import type { LevelDef, MissionStep } from '../level/leveldef';

// ── ağ üzerinden giden durum ─────────────────────────────────────────────
export interface PlayerNetState {
  slot: 0 | 1;
  id: EntityId;
  move: PlayerMoveState;
  hp: number;
  life: LifeState;
  downedLeft: number;
  reviveProgress: number;
  weapon: WeaponKind;
  mag: number;
  reserve: number;
  grenades: number;
  reloading: boolean;
}

export interface EnemyNetState {
  id: EntityId;
  kind: EnemyKind;
  p: Vec3;
  facing: number;
  stance: PlayerController['stance'];
  state: EnemyState;
  hp: number;
  laser: { from: Vec3; to: Vec3 } | null;
}

export interface MissionNetState { step: MissionStep; checkpoint: MissionStep; objective: string; doorProgress: number; timeS: number }

export interface SnapshotBody { id: EntityId; p: Vec3; q: Quat; shape?: BodyDef['shape']; kind?: string; material?: BodyDef['material'] }

export interface Snapshot {
  tick: number;
  /** full=true iken tüm gövdeler (şekilleriyle); değilse uyanık olanlar ve yeni doğanlar */
  bodies: SnapshotBody[];
  removed: EntityId[];
  players: PlayerNetState[];
  enemies: EnemyNetState[];
  mission: MissionNetState;
  /** her oyuncunun işlenen son girdi sıra numarası */
  ackSeq: [number, number];
}

export interface SimPlayer {
  slot: 0 | 1;
  controller: PlayerController;
  weapon: WeaponState;
  health: Health;
  input: InputFrame;
  ackSeq: number;
  prevButtons: number;
}

interface Grenade { id: EntityId; fuse: number }

type Actor = { kind: 'player'; p: SimPlayer } | { kind: 'enemy'; e: Enemy };

const HEAD_H = 1.45;
const REVIVE_REACH = 1.5;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const yawQ = (yaw: number): Quat => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

/** Bölümün hareketsiz yapıları (zemin, duvar, raf). Katılan da kendi dünyasını bununla kurar. */
export function buildLevelStatics(world: PhysicsWorld, level: LevelDef): void {
  for (const s of level.statics) {
    world.add({ shape: { kind: 'box', half: s.half }, position: s.at, rotation: yawQ(s.yaw ?? 0), material: s.material, dynamic: false, tag: s.tag });
  }
}
export const STATIC_TAGS = new Set(['ground', 'pier', 'wall', 'seawall', 'rail', 'shelf']);

/** Katılanın atışı için geriye sarılmış düşmanlara isabet (gecikme telafisi). */
export type LagHit = (slot: 0 | 1, s: Shot) => { id: EntityId; point: Vec3; dist: number } | null;

/** Odayı kuranın tarayıcısında çalışan yetkili simülasyon. */
export class GameSim implements MissionHost {
  readonly world: PhysicsWorld;
  readonly destruction: Destruction;
  readonly mission: Mission;
  readonly enemies: Enemy[] = [];
  private players: (SimPlayer | null)[] = [null, null];
  private actors = new Map<EntityId, Actor>();
  private grenades: Grenade[] = [];
  private events: GameEvent[] = [];
  private noises: GameEvent[] = [];
  private removedPending: EntityId[] = [];
  private lastSnapTick = -1;
  private doorId: EntityId | null = null;
  private rng: () => number;
  private _tick = 0;
  private timeS = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  /** HostSession bağlar; null ise katılanın atışları da şimdiki konumlara göre çözülür. */
  lagHit: LagHit | null = null;

  private constructor(readonly level: LevelDef, world: PhysicsWorld, seed: number) {
    this.world = world;
    this.rng = mulberry32(seed);
    this.destruction = new Destruction(world, (e) => this.emit(e));
    this.destruction.onExplosionDamage = (id, dmg, at, dir) => this.damageActor(id, dmg, at, dir, 'explosion', null);
    this.mission = new Mission(level);
  }

  static async create(level: LevelDef, seed: number): Promise<GameSim> {
    const world = await PhysicsWorld.create();
    const sim = new GameSim(level, world, seed);
    sim.build(seed);
    return sim;
  }

  get tickNo(): number { return this._tick; }

  private build(seed: number) {
    const w = this.world;
    buildLevelStatics(w, this.level);
    for (const pr of this.level.props) {
      const id = spawnProp(w, pr.kind, pr.at, pr.yaw, { full: pr.full });
      // kırılabilen her nesne (kırmızı varilin canı sonsuz ama fitili var)
      if (PROP_PIECES[pr.kind] > 0) this.destruction.register(id, pr.kind, PROP_HEALTH[pr.kind], (seed ^ Math.imul(id, 2654435761)) >>> 0);
    }
    const d = this.level.door;
    this.doorId = w.add({ shape: { kind: 'box', half: d.half }, position: d.at, rotation: yawQ(d.yaw), material: 'metal', dynamic: false, tag: 'door', hollow: 0.004 });
    for (const le of this.level.enemies) {
      const e = new Enemy(le.kind, w, le.at, le.patrol);
      this.enemies.push(e);
      this.actors.set(e.id, { kind: 'enemy', e });
    }
    w.step(); // ışın sorguları ilk adımdan sonra gövdeleri görür
  }

  // ── oyuncular ──────────────────────────────────────────────────────────
  addPlayer(slot: 0 | 1): void {
    if (this.players[slot]) return;
    const cp = this.level.checkpoints[this.mission.checkpoint][slot];
    const controller = new PlayerController(this.world, cp);
    const p: SimPlayer = { slot, controller, weapon: new WeaponState(), health: new Health(), input: emptyInput(), ackSeq: 0, prevButtons: 0 };
    this.players[slot] = p;
    this.actors.set(controller.id, { kind: 'player', p });
  }

  removePlayer(slot: 0 | 1): void {
    const p = this.players[slot];
    if (!p) return;
    this.actors.delete(p.controller.id);
    this.world.remove(p.controller.id);
    this.removedPending.push(p.controller.id);
    this.players[slot] = null;
  }

  player(slot: 0 | 1): SimPlayer | null { return this.players[slot]; }

  input(slot: 0 | 1, f: InputFrame): void {
    const p = this.players[slot];
    if (!p || f.seq < p.ackSeq) return;
    p.input = f;
    p.ackSeq = f.seq;
  }

  // ── ana adım ───────────────────────────────────────────────────────────
  tick(): void {
    const active = this.players.filter((p): p is SimPlayer => !!p);
    const shots: { s: Shot; slot?: 0 | 1 }[] = [];

    for (const p of active) this.tickPlayer(p, active, shots);

    const ctx: AiContext = {
      world: this.world, time: this.timeS, noises: this.noises, coverPoints: this.level.coverPoints, allies: this.enemies, rng: this.rng,
      players: active.map((p): AiTarget => ({ index: p.slot, entity: p.controller.id, pos: p.controller.position(), eye: p.controller.eye(), alive: p.health.state === 'alive' })),
    };
    this.noises = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const out = e.tick(DT, ctx);
      for (const s of out.shots) shots.push({ s });
      for (const ev of out.events) this.emit(ev);
      if (out.grenade) this.throwGrenade(out.grenade.from, out.grenade.dir, out.grenade.hold);
    }

    for (const { s, slot } of shots) this.resolveShot(s, slot);
    this.tickGrenades();
    this.destruction.tick(DT);
    this.world.step();
    for (const id of this.destruction.removedSinceLastDrain()) this.removedPending.push(id);
    for (const ev of this.mission.update(this)) this.emit(ev);
    this._tick++;
    if (this.mission.step !== 'done') this.timeS += DT;
  }

  private tickPlayer(p: SimPlayer, all: SimPlayer[], shots: { s: Shot; slot?: 0 | 1 }[]) {
    const f = p.input;
    const alive = p.health.state === 'alive';
    const before = p.health.state;
    p.health.tick(DT);
    if (before === 'downed' && p.health.state === 'dead') this.emit({ t: 'died', player: p.slot });

    const c = p.controller;
    const moveF: InputFrame = alive ? f : { ...f, moveX: 0, moveZ: 0, buttons: 0, tacticalSprint: false };
    c.apply(moveF, DT);

    if (alive) {
      const pos = c.position();
      const muzzle = c.stance === 'crouch' || c.stance === 'slide' ? MUZZLE_CROUCH : MUZZLE_STAND;
      const hl = Math.hypot(f.aimX, f.aimZ);
      const fx = hl > 1e-4 ? f.aimX / hl : Math.sin(c.facing()), fz = hl > 1e-4 ? f.aimZ / hl : Math.cos(c.facing());
      const origin = { x: pos.x + fx * 0.35, y: pos.y + muzzle, z: pos.z + fz * 0.35 };
      const reach = Math.max(0.5, hl - 0.35);
      const aim = norm({ x: fx * reach, y: f.aimY - origin.y, z: fz * reach });
      const upd = p.weapon.update(f, DT, { origin, aim, aiming: pressed(f, Btn.Aim), moving: c.speed() > 0.5, canFire: c.canFire(), rng: this.rng, shooter: c.id });
      for (const s of upd.shots) { shots.push({ s, slot: p.slot }); this.shotsFired++; }
      if (upd.shots.length) this.emit({ t: 'shot', shooter: c.id, origin, dir: upd.shots[0].dir, suppressed: p.weapon.spec.suppressed, weapon: p.weapon.kind });
      if (upd.magDropped) this.emit({ t: 'magDrop', shooter: c.id, at: pos });
      if (upd.grenade) this.throwGrenade(origin, { x: fx, y: 0, z: fz }, upd.grenade.hold);

      // arkadaşı kaldır / mermi ver
      const partner = all.find((q) => q !== p);
      const edgeE = pressed(f, Btn.Interact) && (p.prevButtons & Btn.Interact) === 0;
      if (partner && flat(partner.controller.position(), pos) <= REVIVE_REACH) {
        if (partner.health.state === 'downed') {
          if (pressed(f, Btn.Interact)) { if (partner.health.revive(DT)) this.emit({ t: 'revived', player: partner.slot }); }
          else partner.health.stopRevive();
        } else if (partner.health.state === 'alive' && edgeE && this.mission.step !== 'door') giveAmmo(p.weapon, partner.weapon);
      }
    }
    p.prevButtons = f.buttons;
  }

  // ── atış ve hasar ──────────────────────────────────────────────────────
  private resolveShot(s: Shot, slot?: 0 | 1) {
    // gecikme telafisi yalnızca uzaktaki oyuncu (katılan, slot 1) için; odayı kuranın mermisi düşmanlara doğrudan çarpar
    const lag = slot === 1 && this.lagHit ? this.lagHit : null;
    const living = lag ? this.enemies.filter((e) => e.alive).map((e) => e.id) : [];
    const hits = traceShot(this.world, s, this.rng, living);
    const shooter = this.actors.get(s.shooter);
    let hitEnemy = false;
    if (lag) {
      // düşmanlar katılanın gördüğü (geriye sarılmış) konumlara göre; önce duran engele kadar
      const stop = hits.find((h) => h.result !== 'penetrate');
      const stopDist = stop ? Math.hypot(stop.point.x - s.origin.x, stop.point.y - s.origin.y, stop.point.z - s.origin.z) : Infinity;
      const lh = lag(slot!, s);
      const a = lh ? this.actors.get(lh.id) : undefined;
      if (lh && a?.kind === 'enemy' && a.e.alive && lh.dist < stopDist) {
        hitEnemy = true;
        const dir = norm(s.dir);
        this.emit({ t: 'hit', hit: { id: lh.id, point: lh.point, normal: { x: -dir.x, y: -dir.y, z: -dir.z }, material: 'flesh', result: 'penetrate', damage: s.damage, speedAfter: s.speed, dir } });
        this.damageActor(lh.id, s.damage, lh.point, dir, 'bullet', shooter ?? null, s);
      }
    }
    for (const h of hits) {
      this.emit({ t: 'hit', hit: h });
      if (this.destruction.isRegistered(h.id)) { this.destruction.damage(h.id, h.damage, h.point, h.dir, 'bullet'); continue; }
      const a = this.actors.get(h.id);
      if (!a) continue;
      if (a.kind === 'enemy' && a.e.alive) hitEnemy = true;
      this.damageActor(h.id, h.damage, h.point, h.dir, 'bullet', shooter ?? null, s);
    }
    if (hitEnemy && shooter?.kind === 'player') this.shotsHit++;
  }

  private damageActor(id: EntityId, dmg: number, at: Vec3, dir: Vec3, cause: DamageCause, from: Actor | null, shot?: Shot) {
    const a = this.actors.get(id);
    if (!a) return;
    if (a.kind === 'enemy') {
      const e = a.e;
      if (!e.alive) return;
      const feet = e.controller.position().y;
      const head = cause === 'bullet' && at.y - feet > HEAD_H;
      e.health.damage(head ? dmg * 2.5 : dmg);
      e.onDamaged(shot ? shot.origin : undefined);
      if (!e.alive) this.killEnemy(e, at, dir, cause === 'explosion' ? 220 : 70 + (shot?.impulse ?? 0) * 10);
      return;
    }
    // oyuncu: dost ateşi yok
    if (from?.kind === 'player' && cause === 'bullet') return;
    const p = a.p;
    const before = p.health.state;
    const feet = p.controller.position().y;
    p.health.damage(cause === 'bullet' && at.y - feet > HEAD_H ? dmg * 1.5 : dmg);
    if (before === 'alive' && p.health.state === 'downed') this.emit({ t: 'downed', player: p.slot });
    if (before !== 'dead' && p.health.state === 'dead') this.emit({ t: 'died', player: p.slot });
  }

  private killEnemy(e: Enemy, at: Vec3, dir: Vec3, push: number) {
    const c = e.controller, pos = c.position(), facing = c.facing();
    const h = at.y - pos.y;
    const bone: Bone = h > HEAD_H ? 'head' : h > 1.1 ? 'chest' : h > 0.85 ? 'pelvis' : 'thighL';
    this.actors.delete(c.id);
    this.world.remove(c.id);
    this.removedPending.push(c.id);
    const d = norm({ x: dir.x, y: Math.max(0, dir.y), z: dir.z });
    const ragdoll = spawnRagdoll(this.world, pos, facing, { x: d.x * push, y: d.y * push, z: d.z * push }, bone);
    this.emit({ t: 'death', id: c.id, ragdoll });
  }

  // ── el bombası ─────────────────────────────────────────────────────────
  private throwGrenade(from: Vec3, dir: Vec3, hold: number) {
    const d = grenadeDistance(hold);
    const flatDir = norm({ x: dir.x, y: 0, z: dir.z });
    // 40° atış: düz zeminde menzil d için gereken hız (atış yüksekliği küçük bir pay olarak yok sayılır)
    const ang = (40 * Math.PI) / 180;
    const speed = Math.sqrt((d * 9.81) / Math.sin(2 * ang));
    const start = { x: from.x + flatDir.x * 0.4, y: from.y, z: from.z + flatDir.z * 0.4 };
    const id = this.world.add({ shape: { kind: 'ball', radius: 0.04 }, position: start, material: 'metal', mass: 0.45, dynamic: true, ccd: true, tag: 'grenade' });
    this.world.setVelocity(id, { x: flatDir.x * speed * Math.cos(ang), y: speed * Math.sin(ang), z: flatDir.z * speed * Math.cos(ang) }, { x: 5, y: 0, z: 3 });
    this.world.body(id).setLinearDamping(0.05);
    this.world.body(id).setAngularDamping(1.5);
    this.grenades.push({ id, fuse: GRENADE_FUSE });
    this.emit({ t: 'grenade', id, from: start });
  }

  private tickGrenades() {
    for (const g of [...this.grenades]) {
      g.fuse -= DT;
      if (g.fuse > 0) continue;
      this.grenades.splice(this.grenades.indexOf(g), 1);
      if (!this.world.has(g.id)) continue;
      const at = this.world.transform(g.id).p;
      this.world.remove(g.id);
      this.removedPending.push(g.id);
      explode(this.world, at, (e) => this.emit(e), (hid, dmg, p, dir) => {
        if (this.destruction.isRegistered(hid)) this.destruction.damage(hid, dmg, p, dir, 'explosion');
        else this.damageActor(hid, dmg, p, dir, 'explosion', null);
      });
    }
  }

  // ── olaylar ────────────────────────────────────────────────────────────
  private emit(e: GameEvent) {
    if (e.t === 'missionDone' && !e.stats) e = { ...e, stats: this.stats() };
    this.events.push(e);
    if (e.t === 'shot' || e.t === 'explode' || e.t === 'break') this.noises.push(e);
    if (e.t === 'break') this.removedPending.push(e.id);
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ── görev ──────────────────────────────────────────────────────────────
  missionPlayers() {
    return this.players.filter((p): p is SimPlayer => !!p).map((p) => ({ slot: p.slot, pos: p.controller.position(), interact: pressed(p.input, Btn.Interact), life: p.health.state }));
  }

  openDoor(): void {
    if (this.doorId === null) return;
    const id = this.doorId;
    this.doorId = null;
    if (this.world.has(id)) { this.world.remove(id); this.removedPending.push(id); }
    this.emit({ t: 'door', id, open: true });
  }

  restartAt(step: Exclude<MissionStep, 'done'>): void {
    for (const p of this.players) {
      if (!p) continue;
      p.controller.teleport(this.level.checkpoints[step][p.slot]);
      p.health.heal();
      p.weapon = new WeaponState();
      p.input = { ...emptyInput(p.input.seq) };
    }
    for (const g of this.grenades) if (this.world.has(g.id)) { this.world.remove(g.id); this.removedPending.push(g.id); }
    this.grenades = [];
    for (const e of this.enemies) e.reset();
  }

  jumpTo(step: MissionStep): void {
    for (const ev of this.mission.jumpTo(step, this)) this.emit(ev);
  }

  stats(): { timeS: number; accuracy: number; destroyed: number } {
    return { timeS: this.timeS, accuracy: this.shotsFired ? this.shotsHit / this.shotsFired : 0, destroyed: this.destruction.destroyedCount };
  }

  // ── anlık görüntü ──────────────────────────────────────────────────────
  snapshot(full: boolean): Snapshot {
    const w = this.world;
    const bodies: SnapshotBody[] = [];
    for (const id of w.ids()) {
      const def = w.def(id);
      if (def.tag === 'player') continue; // oyuncu ve düşman kapsülleri kendi durumlarıyla gider
      const isNew = w.createdTick(id) >= this.lastSnapTick;
      if (!full && !isNew && (!w.isDynamic(id) || w.isSleeping(id))) continue;
      const t = w.transform(id);
      const b: SnapshotBody = { id, p: t.p, q: t.q };
      if (full || isNew) { b.shape = def.shape; b.kind = def.tag; b.material = def.material; }
      bodies.push(b);
    }
    let removed: EntityId[] = [];
    if (!full) {
      removed = this.removedPending;
      this.removedPending = [];
      this.lastSnapTick = w.tick;
    }
    const players = this.players.filter((p): p is SimPlayer => !!p).map((p): PlayerNetState => ({
      slot: p.slot, id: p.controller.id, move: p.controller.state(), hp: p.health.hp, life: p.health.state, downedLeft: p.health.downedLeft,
      reviveProgress: p.health.reviveProgress, weapon: p.weapon.kind, mag: p.weapon.mag, reserve: p.weapon.reserve, grenades: p.weapon.grenades, reloading: p.weapon.reloading,
    }));
    const enemies = this.enemies.map((e): EnemyNetState => ({
      id: e.id, kind: e.kind, p: e.controller.position(), facing: e.controller.facing(), stance: e.controller.stance, state: e.alive ? e.state : 'dead', hp: e.health.hp, laser: e.laser,
    }));
    return {
      tick: this._tick, bodies, removed, players, enemies,
      mission: { step: this.mission.step, checkpoint: this.mission.checkpoint, objective: this.mission.objective, doorProgress: this.mission.doorProgress, timeS: this.timeS },
      ackSeq: [this.players[0]?.ackSeq ?? 0, this.players[1]?.ackSeq ?? 0],
    };
  }

  /** Geliştirme/test: düşmanı hemen öldürür (bez bebekle). */
  debugKill(e: Enemy): void {
    if (e.alive) e.health.damage(1e6);
    if (this.actors.has(e.id)) this.killEnemy(e, { ...e.controller.position(), y: e.controller.position().y + 1.2 }, { x: 0, y: 0, z: 1 }, 80);
  }

  /** Geliştirme/test: verilen türdeki ilk sağlam nesneyi kırar (kırmızı varil: fitili ateşler). */
  debugBreakFirst(kind: string): EntityId | null {
    for (const id of this.world.ids()) {
      if (this.destruction.kindOf(id) !== kind) continue;
      const at = this.world.transform(id).p;
      this.destruction.damage(id, 1e6, at, { x: 0, y: 0, z: 1 }, 'bullet');
      return id;
    }
    return null;
  }

  /** Performans denemesi: sahanın ortasına üst üste sandıklar. */
  debugSpawnCrates(n: number, origin: { x: number; z: number } = { x: -20, z: 20 }): void {
    for (let i = 0; i < n; i++) {
      const id = spawnProp(this.world, 'crate', { x: origin.x + (i % 10) * 0.9, y: 0.4 + Math.floor(i / 100) * 0.81, z: origin.z + Math.floor((i % 100) / 10) * 0.9 }, 0);
      this.destruction.register(id, 'crate', PROP_HEALTH.crate, i + 1);
    }
  }
}
