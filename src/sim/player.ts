import { GRAVITY } from '../config';
import type { EntityId, PhysicsWorld, Vec3 } from './physics';
import { Btn, pressed, type InputFrame } from './input';

export const WALK = 3.5;
export const AIM_WALK = 2.0;
export const RUN = 6.0;
export const TACTICAL = 7.5;
export const CROUCH = 1.8;
const ACCEL = 40; // m/s²
const SLIDE_DECEL = 5; // m/s²
const STAMINA_RUN = 12, STAMINA_TACTICAL = 25, STAMINA_REGEN = 20, STAMINA_RECOVER = 30;
const RADIUS = 0.3, HALF = 0.6, CENTER = HALF + RADIUS; // ayak → merkez 0.9 m
const VAULT_TIME = 0.45;
/** çömelince gövde 1.2 m'ye iner (siper gerçekten korur) */
const LOW_HALF = 0.3;

export type Stance = 'stand' | 'crouch' | 'slide' | 'vault';

export interface PlayerMoveState {
  p: Vec3; vx: number; vy: number; vz: number;
  stamina: number; exhausted: boolean; stance: Stance; tactical: boolean; running: boolean;
  prevButtons: number; facing: number;
  vaultT: number; vaultFrom: Vec3; vaultTo: Vec3; sinceSprint: number;
}

export class PlayerController {
  readonly id: EntityId;
  stamina = 100;
  stance: Stance = 'stand';
  private s: PlayerMoveState;
  private kcc;

  constructor(private world: PhysicsWorld, spawn: Vec3) {
    this.id = world.add({
      shape: { kind: 'capsule', radius: RADIUS, halfHeight: HALF },
      position: { x: spawn.x, y: spawn.y + CENTER, z: spawn.z },
      material: 'flesh', dynamic: false, kinematic: true, tag: 'player',
    });
    this.kcc = world.raw.createCharacterController(0.02);
    this.kcc.enableAutostep(0.3, 0.2, false);
    this.kcc.enableSnapToGround(0.3);
    this.kcc.setApplyImpulsesToDynamicBodies(true);
    this.kcc.setCharacterMass(85);
    this.s = {
      p: { ...spawn }, vx: 0, vy: 0, vz: 0, stamina: 100, exhausted: false, stance: 'stand', tactical: false, running: false,
      prevButtons: 0, facing: 0, vaultT: -1, vaultFrom: { ...spawn }, vaultTo: { ...spawn }, sinceSprint: 1,
    };
  }

  position(): Vec3 { return { ...this.s.p }; }
  facing(): number { return this.s.facing; }
  speed(): number { return Math.hypot(this.s.vx, this.s.vz); }
  velocity(): Vec3 { return { x: this.s.vx, y: this.s.vy, z: this.s.vz }; }
  isRunning(): boolean { return this.s.running; }
  canFire(): boolean { return !this.s.tactical && this.s.sinceSprint > 0.2 && this.stance !== 'vault'; }
  eye(): Vec3 { return { x: this.s.p.x, y: this.s.p.y + (this.stance === 'crouch' || this.stance === 'slide' ? 1.0 : 1.55), z: this.s.p.z }; }

  state(): PlayerMoveState {
    return structuredClone({ ...this.s, stamina: this.stamina, stance: this.stance });
  }

  setState(st: PlayerMoveState): void {
    this.s = structuredClone(st);
    this.stamina = st.stamina;
    this.stance = st.stance;
    this.syncHitbox();
    this.place();
  }

  /** Karakteri (ayak konumunda) ışınlar. */
  teleport(p: Vec3): void { this.s.p = { ...p }; this.s.vx = this.s.vy = this.s.vz = 0; this.place(); }

  private place(immediate = true) {
    const b = this.world.body(this.id), t = { x: this.s.p.x, y: this.s.p.y + CENTER, z: this.s.p.z };
    b.setNextKinematicTranslation(t);
    if (immediate) {
      b.setTranslation(t, true);
      this.world.raw.propagateModifiedBodyPositionsToColliders();
    }
  }

  apply(f: InputFrame, dt: number): void {
    const s = this.s;
    s.stance = this.stance;
    const edge = (b: number) => pressed(f, b) && (s.prevButtons & b) === 0;
    if (f.aimX !== 0 || f.aimZ !== 0) s.facing = Math.atan2(f.aimX, f.aimZ);

    if (s.stance === 'vault') {
      s.vaultT += dt / VAULT_TIME;
      const t = Math.min(1, s.vaultT);
      s.p = {
        x: s.vaultFrom.x + (s.vaultTo.x - s.vaultFrom.x) * t,
        y: s.vaultFrom.y + (s.vaultTo.y - s.vaultFrom.y) * t + Math.sin(Math.PI * t) * 1.1,
        z: s.vaultFrom.z + (s.vaultTo.z - s.vaultFrom.z) * t,
      };
      if (t >= 1) { s.stance = 'stand'; s.vaultT = -1; }
      this.place();
      this.finish(f);
      return;
    }

    let mx = f.moveX, mz = f.moveZ;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const moving = ml > 0.05;

    if (edge(Btn.Vault) && this.tryVault(moving ? mx / Math.max(ml, 1e-6) : Math.sin(s.facing), moving ? mz / Math.max(ml, 1e-6) : Math.cos(s.facing))) {
      this.finish(f);
      return;
    }

    // dayanıklılık ve koşu
    if (s.stamina <= 0) s.exhausted = true;
    if (s.exhausted && s.stamina >= STAMINA_RECOVER) s.exhausted = false;
    const aiming = pressed(f, Btn.Aim);
    const wantsRun = pressed(f, Btn.Run) && moving && !aiming && !s.exhausted && s.stance !== 'crouch' && s.stance !== 'slide';
    s.tactical = wantsRun && f.tacticalSprint;
    s.running = wantsRun;
    if (wantsRun) s.stamina = Math.max(0, s.stamina - (s.tactical ? STAMINA_TACTICAL : STAMINA_RUN) * dt);
    else s.stamina = Math.min(100, s.stamina + STAMINA_REGEN * dt);
    s.sinceSprint = s.tactical ? 0 : s.sinceSprint + dt;

    // çömelme ve kayma
    const crouchHeld = pressed(f, Btn.Crouch);
    const cur = Math.hypot(s.vx, s.vz);
    if (edge(Btn.Crouch) && cur > WALK + 0.5 && s.stance === 'stand') {
      s.stance = 'slide';
      const k = (Math.max(cur, RUN) * 1.1) / cur;
      s.vx *= k; s.vz *= k;
      s.running = s.tactical = false;
    } else if (s.stance === 'slide') {
      if (!crouchHeld) s.stance = 'stand';
      else {
        const sp = Math.hypot(s.vx, s.vz), ns = Math.max(0, sp - SLIDE_DECEL * dt);
        if (ns <= CROUCH) s.stance = 'crouch';
        if (sp > 0) { s.vx *= ns / sp; s.vz *= ns / sp; }
      }
    } else s.stance = crouchHeld ? 'crouch' : 'stand';

    if (s.stance !== 'slide') {
      const max = s.stance === 'crouch' ? CROUCH : s.tactical ? TACTICAL : s.running ? RUN : aiming ? AIM_WALK : WALK;
      const tx = mx * max, tz = mz * max;
      const dx = tx - s.vx, dz = tz - s.vz, dl = Math.hypot(dx, dz), a = ACCEL * dt;
      if (dl <= a) { s.vx = tx; s.vz = tz; } else { s.vx += (dx / dl) * a; s.vz += (dz / dl) * a; }
    }

    // Yatay ve dikey hareket ayrı hesaplanır: tek çağrıda birleşince Rapier'in
    // karakter denetleyicisi yere bastırma sırasında yatay hareketi ara sıra sıfırlıyor.
    const col = this.world.collider(this.id);
    this.kcc.computeColliderMovement(col, { x: s.vx * dt, y: 0, z: s.vz * dt });
    const m = this.kcc.computedMovement();
    if (dt > 0) {
      const ex = m.x / dt, ez = m.z / dt;
      if (Math.abs(ex) < Math.abs(s.vx) * 0.5) s.vx = ex; // engele çarpınca hız kaybı
      if (Math.abs(ez) < Math.abs(s.vz) * 0.5) s.vz = ez;
    }
    s.p = { x: s.p.x + m.x, y: s.p.y + m.y, z: s.p.z + m.z };
    this.place();
    s.vy += GRAVITY * dt;
    this.kcc.computeColliderMovement(col, { x: 0, y: s.vy * dt, z: 0 });
    const v = this.kcc.computedMovement();
    if (this.kcc.computedGrounded() && s.vy < 0) s.vy = 0;
    s.p = { x: s.p.x + v.x, y: s.p.y + v.y, z: s.p.z + v.z };
    this.place();
    this.finish(f);
  }

  private finish(f: InputFrame) {
    this.s.prevButtons = f.buttons;
    this.stamina = this.s.stamina;
    this.stance = this.s.stance;
    this.syncHitbox();
  }

  private lowHitbox = false;
  /** Çömelme/kaymada kapsül alçalır; ayak yeri aynı kalır. */
  private syncHitbox() {
    const low = this.s.stance === 'crouch' || this.s.stance === 'slide';
    if (low === this.lowHitbox) return;
    this.lowHitbox = low;
    const col = this.world.collider(this.id);
    col.setHalfHeight(low ? LOW_HALF : HALF);
    col.setTranslationWrtParent({ x: 0, y: low ? LOW_HALF - HALF : 0, z: 0 });
  }

  private tryVault(dx: number, dz: number): boolean {
    const s = this.s, ex = [this.id];
    const at = (h: number) => ({ x: s.p.x, y: s.p.y + h, z: s.p.z });
    const dir = { x: dx, y: 0, z: dz };
    const low = this.world.castRay(at(0.5), dir, 1.2, ex);
    if (!low) return false;
    if (this.world.castRay(at(1.35), dir, low.dist + 1.0, ex)) return false; // çok yüksek
    const depth = this.world.exitDistance(low.id, low.point, dir, 3);
    if (depth === null || depth > 1.5) return false;
    const land = low.dist + depth + RADIUS + 0.25;
    const to = { x: s.p.x + dx * land, y: s.p.y, z: s.p.z + dz * land };
    if (this.world.castRay({ x: to.x, y: to.y + 1.0, z: to.z }, { x: 0, y: -1, z: 0 }, 0.8, ex)) return false; // iniş yeri dolu
    s.vaultFrom = { ...s.p };
    s.vaultTo = to;
    s.vaultT = 0;
    s.stance = 'vault';
    s.vx = dx * WALK; s.vz = dz * WALK; s.vy = 0;
    return true;
  }
}
