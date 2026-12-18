import type { EntityId, PhysicsWorld, Vec3 } from '../physics';
import type { GameEvent } from '../events';
import type { Shot } from '../ballistics';
import { Btn, emptyInput, type InputFrame } from '../input';
import { PlayerController } from '../player';
import { WeaponState, coneDir, type WeaponKind } from '../weapons';
import { Health } from '../health';
import { canSee } from './perception';
import { scoreCover } from './cover';

export type EnemyKind = 'rifleman' | 'shotgunner' | 'sniper';
export type EnemyState = 'patrol' | 'alert' | 'cover' | 'suppress' | 'flank' | 'grenade' | 'dead';

/** Yapay zekânın gördüğü oyuncu. */
export interface AiTarget { index: number; entity: EntityId; pos: Vec3; eye: Vec3; alive: boolean }

export interface AiContext {
  world: PhysicsWorld;
  time: number;
  players: AiTarget[];
  /** bu adımda olan sesli olaylar */
  noises: GameEvent[];
  /** bölümün siper noktaları (zemin) */
  coverPoints: Vec3[];
  /** tüm düşmanlar (kendisi dahil olabilir) */
  allies: Enemy[];
  rng: () => number;
}

export interface EnemyTick {
  input: InputFrame;
  events: GameEvent[];
  /** GameSim'in izleyeceği mermiler */
  shots: Shot[];
  grenade: { from: Vec3; dir: Vec3; hold: number } | null;
}

interface KindSpec {
  hp: number;
  weapon: WeaponKind;
  /** silah hasarına çarpan (oyuncu dengesini korur) */
  damageScale: number;
  pellets: number;
  /** derece */
  aimError: number;
  burst: [number, number];
  pause: [number, number];
  /** çatışmayı sürdürmeyi seçtiği mesafe */
  engage: number;
  sight: number;
  seeksCover: boolean;
  laser: number;
}

export const ENEMY_KINDS: Record<EnemyKind, KindSpec> = {
  rifleman: { hp: 100, weapon: 'rifle', damageScale: 0.4, pellets: 1, aimError: 3, burst: [3, 5], pause: [0.7, 1.3], engage: 25, sight: 30, seeksCover: true, laser: 0 },
  shotgunner: { hp: 120, weapon: 'pistol', damageScale: 0.32, pellets: 6, aimError: 5, burst: [1, 1], pause: [0.7, 0.9], engage: 8, sight: 25, seeksCover: false, laser: 0 },
  sniper: { hp: 80, weapon: 'rifle', damageScale: 2, pellets: 1, aimError: 0.3, burst: [1, 1], pause: [2.5, 3], engage: 45, sight: 45, seeksCover: true, laser: 1.0 },
};

const REACTION = 0.35;
const COVER_EVAL = 0.5;
const CAMP_SECONDS = 4;
const CAMP_RADIUS = 1.5;
const FLANK_DIST = 8;
const FLANK_TIMEOUT = 8;
const UNDER_FIRE_SECONDS = 3;
const NEAR_MISS = 2;
const COVER_RANGE = 20;
const PEEK_SECONDS = 1.5;

const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

export class Enemy {
  readonly controller: PlayerController;
  readonly weapon = new WeaponState();
  readonly health: Health;
  readonly spec: KindSpec;
  state: EnemyState = 'patrol';
  targetIdx: number | null = null;
  lastKnown: Vec3 | null = null;
  sees = false;
  coverPoint: Vec3 | null = null;
  flankPoint: Vec3 | null = null;
  /** keskin nişancının lazeri (görüntü için) */
  laser: { from: Vec3; to: Vec3 } | null = null;
  grenades = 1;

  private underFireT = 0;
  private reactT = 0;
  private coverEvalT = 0;
  private burstLeft = 0;
  private pauseT = 0;
  private peekT = 0;
  private flankT = 0;
  private flanked = false;
  private camp: { at: Vec3; t: number } | null = null;
  private grenadeHold = 0;
  private grenadeT = 0;
  private laserT = 0;
  private patrolIdx = 0;
  private patrolWait = 0;
  private prevFire = false;
  private seq = 0;

  constructor(readonly kind: EnemyKind, private world: PhysicsWorld, private spawn: Vec3, private patrol: Vec3[]) {
    this.spec = ENEMY_KINDS[kind];
    this.controller = new PlayerController(world, spawn);
    this.health = new Health(this.spec.hp, false);
    this.weapon.kind = this.spec.weapon;
    this.weapon.grenades = this.grenades;
  }

  get id(): EntityId { return this.controller.id; }
  get underFireRecently(): boolean { return this.underFireT > 0; }
  get alive(): boolean { return this.health.state !== 'dead'; }

  /** Kontrol noktasından yeniden başlarken: başlangıç yerine döner, uyarıyı unutur. */
  reset(): void {
    if (!this.alive) return;
    this.controller.teleport(this.spawn);
    this.state = 'patrol';
    this.targetIdx = null; this.lastKnown = null; this.sees = false;
    this.coverPoint = null; this.flankPoint = null; this.laser = null;
    this.underFireT = 0; this.camp = null; this.flanked = false; this.burstLeft = 0; this.pauseT = 0; this.laserT = 0;
    this.patrolIdx = 0; this.patrolWait = 0;
  }

  /** Dışarıdan uyarı (ör. telsizle haber, ya da test). */
  alertTo(playerIdx: number | null, at: Vec3): void {
    if (!this.alive) return;
    if (playerIdx !== null) this.targetIdx = playerIdx;
    this.lastKnown = { ...at };
    if (this.state === 'patrol') { this.state = 'alert'; this.reactT = REACTION; }
  }

  /** İsabet aldığında GameSim çağırır. */
  onDamaged(from?: Vec3): void {
    this.underFireT = UNDER_FIRE_SECONDS;
    if (from) this.alertTo(this.targetIdx, from);
  }

  tick(dt: number, ctx: AiContext): EnemyTick {
    const out: EnemyTick = { input: emptyInput(++this.seq), events: [], shots: [], grenade: null };
    if (!this.alive) { this.state = 'dead'; this.laser = null; return out; }
    this.underFireT = Math.max(0, this.underFireT - dt);

    this.perceive(ctx);
    this.decide(dt, ctx);
    this.act(dt, ctx, out.input);

    const me = this.controller;
    me.apply(out.input, dt);
    const eye = me.eye();
    const tgt = this.aimPoint(ctx);
    let aim = { x: Math.sin(me.facing()), y: 0, z: Math.cos(me.facing()) };
    if (tgt) {
      const dx = tgt.x - eye.x, dy = tgt.y - eye.y, dz = tgt.z - eye.z, d = Math.hypot(dx, dy, dz) || 1;
      aim = coneDir({ x: dx / d, y: dy / d, z: dz / d }, (this.spec.aimError * Math.PI) / 180, ctx.rng);
    }
    const upd = this.weapon.update(out.input, dt, { origin: eye, aim, aiming: me.speed() < 0.5, moving: me.speed() > 0.5, canFire: me.canFire(), rng: ctx.rng, shooter: this.id });
    for (const s of upd.shots) {
      out.shots.push({ ...s, damage: s.damage * this.spec.damageScale });
      for (let i = 1; i < this.spec.pellets; i++) {
        out.shots.push({ ...s, dir: coneDir(s.dir, (4 * Math.PI) / 180, ctx.rng), damage: s.damage * this.spec.damageScale });
      }
    }
    if (upd.shots.length) {
      out.events.push({ t: 'shot', shooter: this.id, origin: eye, dir: upd.shots[0].dir, suppressed: this.weapon.spec.suppressed, weapon: this.kind });
    }
    if (upd.magDropped) out.events.push({ t: 'magDrop', shooter: this.id, at: me.position() });
    if (upd.grenade) {
      this.grenades = this.weapon.grenades;
      out.grenade = { from: eye, dir: { x: aim.x, y: 0, z: aim.z }, hold: upd.grenade.hold };
      out.events.push({ t: 'grenade', id: this.id, from: eye });
    }
    return out;
  }

  // ── algı ────────────────────────────────────────────────────────────
  private perceive(ctx: AiContext): void {
    const me = this.controller, eye = me.eye();
    const fov = this.state === 'patrol' ? 110 : 220;
    let seen: AiTarget | null = null;
    for (const p of ctx.players) {
      if (!p.alive) continue;
      if (!canSee(ctx.world, eye, me.facing(), p.eye, fov, this.spec.sight, [this.id])) continue;
      if (!seen || p.index === this.targetIdx || (seen.index !== this.targetIdx && flat(p.pos, eye) < flat(seen.pos, eye))) seen = p;
    }
    this.sees = !!seen;
    if (seen) {
      this.targetIdx = seen.index;
      this.lastKnown = { ...seen.pos };
      if (this.state === 'patrol') { this.state = 'alert'; this.reactT = REACTION; }
    }

    const chest = { x: me.position().x, y: me.position().y + 1.2, z: me.position().z };
    for (const e of ctx.noises) {
      if (e.t === 'shot') {
        if (e.shooter === this.id || ctx.allies.some((a) => a.id === e.shooter)) continue;
        const shooter = ctx.players.find((p) => p.entity === e.shooter);
        // yakından geçen mermi (ses menzilinden bağımsız: vızıltı, isabet)
        const ox = chest.x - e.origin.x, oy = chest.y - e.origin.y, oz = chest.z - e.origin.z;
        const along = ox * e.dir.x + oy * e.dir.y + oz * e.dir.z;
        const miss = along > 0 ? Math.hypot(ox - e.dir.x * along, oy - e.dir.y * along, oz - e.dir.z * along) : Infinity;
        const heard = Math.hypot(ox, oy, oz) <= (e.suppressed ? 8 : 40);
        if (miss < NEAR_MISS) this.underFireT = UNDER_FIRE_SECONDS;
        if (miss < NEAR_MISS || heard) {
          // en son ateş edene yönelir
          this.alertTo(shooter ? shooter.index : this.targetIdx, shooter ? shooter.pos : e.origin);
        }
      } else if (e.t === 'explode' || e.t === 'break') {
        const at = e.t === 'explode' ? e.at : e.pieces[0]?.p;
        if (!at) continue;
        const range = e.t === 'explode' ? 60 : 20;
        if (Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z) <= range && this.state === 'patrol') this.alertTo(null, at);
      }
    }
  }

  // ── karar ───────────────────────────────────────────────────────────
  private decide(dt: number, ctx: AiContext): void {
    if (this.state === 'patrol' || !this.lastKnown) return;
    const pos = this.controller.position();

    if (this.state === 'alert') {
      this.reactT -= dt;
      if (this.reactT > 0) return;
      this.state = 'suppress';
    }

    // kamp sayacı: oyuncu aynı yerde kalıyor mu?
    if (this.camp && flat(this.camp.at, this.lastKnown) < CAMP_RADIUS) this.camp.t += dt;
    else this.camp = { at: { ...this.lastKnown }, t: 0 };

    if (this.state === 'grenade') return;
    const d = flat(pos, this.lastKnown);
    if (this.camp.t > CAMP_SECONDS && this.grenades > 0 && d >= 5 && d <= 18 && this.state !== 'flank') {
      this.state = 'grenade';
      this.grenadeHold = Math.min(1.5, Math.max(0.05, ((d - 4) / 14) * 1.5));
      this.grenadeT = 0;
      this.camp.t = 0;
      return;
    }

    // yandan dolaşma: aynı oyuncuyu iki ya da daha çok düşman hedefliyorsa en büyük kimlikli olan dolaşır
    if (this.state === 'flank') {
      this.flankT -= dt;
      if (this.flankT <= 0 || (this.flankPoint && flat(pos, this.flankPoint) < 1)) { this.state = 'suppress'; this.flankPoint = null; }
      return;
    }
    if (!this.flanked && this.targetIdx !== null) {
      const group = ctx.allies.filter((a) => a.alive && a.targetIdx === this.targetIdx && a.state !== 'patrol');
      if (!group.includes(this)) group.push(this);
      const someoneFlanking = group.some((a) => a !== this && a.state === 'flank');
      if (group.length >= 2 && !someoneFlanking && group.every((a) => a.id <= this.id)) {
        this.startFlank(group);
        return;
      }
    }

    // siper
    this.coverEvalT -= dt;
    if (this.spec.seeksCover && ctx.coverPoints.length && (this.underFireRecently || this.sees || this.coverPoint) && this.coverEvalT <= 0) {
      this.coverEvalT = COVER_EVAL;
      const threats = ctx.players.filter((p) => p.alive).map((p) => (p.index === this.targetIdx && this.lastKnown ? { x: this.lastKnown.x, y: this.lastKnown.y + 1.5, z: this.lastKnown.z } : p.eye));
      const near = ctx.coverPoints.filter((c) => flat(c, pos) < COVER_RANGE && !ctx.allies.some((a) => a !== this && a.coverPoint && flat(a.coverPoint, c) < 0.8));
      const exclude = [this.id, ...ctx.players.map((p) => p.entity), ...ctx.allies.map((a) => a.id)];
      const best = scoreCover(ctx.world, near, pos, threats, exclude).find((c) => c.covered > 0);
      if (best) {
        if (!this.coverPoint || flat(best.point, this.coverPoint) > 0.01) {
          const stillGood = this.coverPoint && scoreCover(ctx.world, [this.coverPoint], pos, threats, exclude)[0].covered > 0;
          if (!stillGood) this.coverPoint = best.point;
        }
      } else this.coverPoint = null;
    }

    this.peekT -= dt;
    if (this.coverPoint && flat(pos, this.coverPoint) > 0.6) this.state = 'cover';
    // siperden kalkıp bak: çömelikken göremese de son bilinen yere doğru başını kaldırır
    else if (this.state === 'cover' && this.pauseT <= 0) { this.state = 'suppress'; this.burstLeft = this.burstCount(ctx); this.peekT = PEEK_SECONDS; }
    else if (this.state === 'suppress' && this.coverPoint && (this.burstLeft <= 0 || this.peekT <= 0)) { this.state = 'cover'; this.pauseT = this.pauseTime(ctx); }
  }

  private startFlank(group: Enemy[]): void {
    const t = this.lastKnown!;
    const others = group.filter((a) => a !== this);
    const cx = others.reduce((s, a) => s + a.controller.position().x, 0) / others.length;
    const cz = others.reduce((s, a) => s + a.controller.position().z, 0) / others.length;
    let fx = t.x - cx, fz = t.z - cz;
    const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    // diğerlerinin baktığı yöne dik, bu düşmana yakın taraf
    const me = this.controller.position();
    const px = -fz, pz = fx;
    const side = (me.x - t.x) * px + (me.z - t.z) * pz >= 0 ? 1 : -1;
    this.flankPoint = { x: t.x + px * side * FLANK_DIST, y: t.y, z: t.z + pz * side * FLANK_DIST };
    this.flankT = FLANK_TIMEOUT;
    this.flanked = true;
    this.state = 'flank';
  }

  private burstCount(ctx: AiContext): number {
    const [a, b] = this.spec.burst;
    return a + Math.floor(ctx.rng() * (b - a + 1));
  }
  private pauseTime(ctx: AiContext): number {
    const [a, b] = this.spec.pause;
    return a + ctx.rng() * (b - a);
  }

  private aimPoint(ctx: AiContext): Vec3 | null {
    if (this.targetIdx !== null) {
      const p = ctx.players.find((q) => q.index === this.targetIdx);
      if (p && this.sees) return { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z };
    }
    return this.lastKnown ? { x: this.lastKnown.x, y: this.lastKnown.y + 1.2, z: this.lastKnown.z } : null;
  }

  // ── eylem: girdi karesi üretir ──────────────────────────────────────
  private act(dt: number, ctx: AiContext, f: InputFrame): boolean {
    const pos = this.controller.position();
    const look = this.aimPoint(ctx);
    if (look) { f.aimX = look.x - pos.x; f.aimZ = look.z - pos.z; }
    let fire = false;
    this.laser = null;

    switch (this.state) {
      case 'patrol': {
        if (!this.patrol.length) break;
        const p = this.patrol[this.patrolIdx % this.patrol.length];
        if (flat(pos, p) < 0.5) {
          this.patrolWait += dt;
          if (this.patrolWait > 1) { this.patrolWait = 0; this.patrolIdx++; }
        } else {
          this.steer(f, p);
          f.aimX = f.moveX; f.aimZ = f.moveZ;
        }
        break;
      }
      case 'alert':
        break;
      case 'cover': {
        if (this.coverPoint && flat(pos, this.coverPoint) > 0.3) { this.steer(f, this.coverPoint); f.buttons |= Btn.Run; }
        else { f.buttons |= Btn.Crouch; this.pauseT -= dt; }
        break;
      }
      case 'flank':
        if (this.flankPoint) { this.steer(f, this.flankPoint); f.buttons |= Btn.Run; }
        break;
      case 'suppress': {
        if (this.lastKnown && !this.coverPoint) {
          const d = flat(pos, this.lastKnown);
          if (d > this.spec.engage) this.steer(f, this.lastKnown);
        }
        fire = this.sees || (this.lastKnown !== null && this.underFireRecently);
        break;
      }
      case 'grenade': {
        this.grenadeT += dt;
        if (this.grenadeT <= this.grenadeHold) f.buttons |= Btn.Grenade;
        else this.state = this.coverPoint ? 'cover' : 'suppress';
        break;
      }
    }

    if (fire) fire = this.trigger(dt, ctx, f);
    if (this.weapon.mag === 0 && !this.weapon.reloading) f.buttons |= Btn.Reload;
    return fire;
  }

  /** Atış ritmi: seri, ara; keskin nişancı önce 1 s lazerle nişan alır. */
  private trigger(dt: number, ctx: AiContext, f: InputFrame): boolean {
    if (this.pauseT > 0) { this.pauseT -= dt; this.prevFire = false; return false; }
    if (this.spec.laser > 0) {
      const look = this.aimPoint(ctx);
      if (look) this.laser = { from: this.controller.eye(), to: look };
      if (this.laserT <= 0 && this.burstLeft <= 0) { this.laserT = this.spec.laser; this.burstLeft = 1; }
      if (this.laserT > 0) { this.laserT -= dt; if (this.laserT > 0) return false; }
    }
    if (this.burstLeft <= 0) this.burstLeft = this.burstCount(ctx);
    const ready = this.weapon.cooldown <= 0 && !this.weapon.reloading && this.weapon.mag > 0;
    // yarı otomatikte her atış için tetiği bırakıp yeniden bas
    const press = this.weapon.spec.auto ? true : !this.prevFire;
    if (ready && press) {
      f.buttons |= Btn.Fire;
      this.burstLeft--;
      if (this.burstLeft <= 0) { this.pauseT = this.pauseTime(ctx); if (this.spec.laser > 0) this.laserT = 0; }
    }
    this.prevFire = (f.buttons & Btn.Fire) !== 0;
    return true;
  }

  /** Hedefe yönel; önündeki engelden yana kayarak kaç. */
  private steer(f: InputFrame, dest: Vec3): void {
    const pos = this.controller.position();
    let dx = dest.x - pos.x, dz = dest.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    dx /= d; dz /= d;
    const from = { x: pos.x, y: pos.y + 0.5, z: pos.z };
    const probe = Math.min(1.0, d);
    if (this.world.castRay(from, { x: dx, y: 0, z: dz }, probe, [this.id])) {
      const sgn = this.id % 2 ? 1 : -1;
      for (const deg of [70 * sgn, -70 * sgn, 120 * sgn, -120 * sgn]) {
        const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
        const rx = dx * c - dz * s, rz = dx * s + dz * c;
        if (!this.world.castRay(from, { x: rx, y: 0, z: rz }, 1.0, [this.id])) { dx = rx; dz = rz; break; }
      }
    }
    const slow = Math.min(1, d / 0.6);
    f.moveX = dx * slow; f.moveZ = dz * slow;
  }
}
