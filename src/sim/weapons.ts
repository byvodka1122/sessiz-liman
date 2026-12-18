import { RIFLE_MAG } from '../config';
import type { Shot } from './ballistics';
import { Btn, pressed, type InputFrame } from './input';
import type { Vec3 } from './physics';

export type WeaponKind = 'rifle' | 'pistol';

export interface WeaponSpec {
  name: string;
  mag: number;
  reserve: number;
  /** saniyedeki atış aralığı */
  interval: number;
  auto: boolean;
  speed: number;
  damage: number;
  impulse: number;
  suppressed: boolean;
  /** derece */
  spreadHip: number;
  spreadAim: number;
  spreadMove: number;
  recoilPerShot: number;
  recoilMax: number;
  reloadTactical: number;
  reloadEmpty: number;
}

// Gerçek silah isimleri kullanılmaz (tasarım, Kısıtlar).
export const WEAPONS: Record<WeaponKind, WeaponSpec> = {
  rifle: {
    name: 'SR-9 susturuculu tüfek', mag: RIFLE_MAG, reserve: 120, interval: 60 / 700, auto: true, speed: 295, damage: 30, impulse: 4,
    suppressed: true, spreadHip: 2.5, spreadAim: 0.6, spreadMove: 1.5, recoilPerShot: 0.35, recoilMax: 4, reloadTactical: 2.4, reloadEmpty: 1.9,
  },
  pistol: {
    name: 'P-12 tabanca', mag: 12, reserve: 48, interval: 0.15, auto: false, speed: 350, damage: 25, impulse: 3,
    suppressed: false, spreadHip: 3, spreadAim: 1, spreadMove: 1.5, recoilPerShot: 0.8, recoilMax: 4, reloadTactical: 1.6, reloadEmpty: 1.3,
  },
};

const SWITCH_TIME = 0.5;
const RECOIL_DECAY = 4; // derece/s
export const GRENADE_FUSE = 3;
export const GRENADE_MAX_HOLD = 1.5;
export const grenadeDistance = (holdSec: number) => 4 + 14 * Math.min(1, Math.max(0, holdSec) / GRENADE_MAX_HOLD);

export interface FireContext { origin: Vec3; aim: Vec3; aiming: boolean; moving: boolean; canFire: boolean; rng: () => number; shooter?: number }
export interface WeaponUpdate { shots: Shot[]; magDropped: boolean; grenade: { power: number; hold: number } | null; reloaded: boolean }

interface Slot { mag: number; reserve: number }

export class WeaponState {
  kind: WeaponKind = 'rifle';
  grenades = 2;
  private slots: Record<WeaponKind, Slot> = { rifle: { mag: WEAPONS.rifle.mag, reserve: WEAPONS.rifle.reserve }, pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve } };
  cooldown = 0;
  reloadLeft = 0;
  switchLeft = 0;
  private pendingKind: WeaponKind | null = null;
  recoil = 0;
  grenadeHold = -1;
  private prev = 0;

  get mag() { return this.slots[this.kind].mag; }
  get reserve() { return this.slots[this.kind].reserve; }
  set reserve(v: number) { this.slots[this.kind].reserve = v; }
  get spec() { return WEAPONS[this.kind]; }
  get reloading() { return this.reloadLeft > 0; }
  slot(k: WeaponKind): Slot { return this.slots[k]; }

  /** Ağ ve kontrol noktası için düz durum. */
  save() { return structuredClone({ kind: this.kind, grenades: this.grenades, slots: this.slots, cooldown: this.cooldown, reloadLeft: this.reloadLeft, switchLeft: this.switchLeft, pendingKind: this.pendingKind, recoil: this.recoil, grenadeHold: this.grenadeHold, prev: this.prev }); }
  load(s: ReturnType<WeaponState['save']>) { Object.assign(this, structuredClone(s)); }

  update(f: InputFrame, dt: number, c: FireContext): WeaponUpdate {
    const out: WeaponUpdate = { shots: [], magDropped: false, grenade: null, reloaded: false };
    const edge = (b: number) => pressed(f, b) && (this.prev & b) === 0;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.recoil = Math.max(0, this.recoil - RECOIL_DECAY * dt);

    // silah değiştirme
    const want: WeaponKind | null = edge(Btn.Weapon1) ? 'rifle' : edge(Btn.Weapon2) ? 'pistol' : null;
    if (want && want !== this.kind && this.pendingKind !== want) {
      this.pendingKind = want;
      this.switchLeft = SWITCH_TIME;
      this.reloadLeft = 0; // değiştirmek şarjör değişimini iptal eder
    }
    if (this.switchLeft > 0) {
      this.switchLeft -= dt;
      if (this.switchLeft <= 0 && this.pendingKind) { this.kind = this.pendingKind; this.pendingKind = null; }
      this.prev = f.buttons;
      return out;
    }

    // şarjör değişimi
    const slot = this.slots[this.kind], spec = this.spec;
    if (this.reloadLeft > 0) {
      this.reloadLeft -= dt;
      if (this.reloadLeft <= 0) {
        const need = spec.mag, take = Math.min(need, slot.reserve);
        slot.reserve -= take;
        slot.mag = take;
        this.reloadLeft = 0;
        out.reloaded = true;
      }
    } else if ((edge(Btn.Reload) || (edge(Btn.Fire) && slot.mag === 0)) && slot.mag < spec.mag && slot.reserve > 0) {
      const tactical = slot.mag > 0;
      slot.reserve += slot.mag; // yarım şarjör yedeğe döner
      slot.mag = 0;
      this.reloadLeft = tactical ? spec.reloadTactical : spec.reloadEmpty;
      out.magDropped = true;
    }

    // el bombası: basılı tutma süresi mesafeyi belirler
    if (pressed(f, Btn.Grenade) && this.grenades > 0) this.grenadeHold = this.grenadeHold < 0 ? dt : this.grenadeHold + dt;
    else if (this.grenadeHold >= 0) {
      const hold = this.grenadeHold;
      this.grenadeHold = -1;
      if (this.grenades > 0) { this.grenades--; out.grenade = { hold, power: Math.min(1, hold / GRENADE_MAX_HOLD) }; }
    }

    // ateş
    const trigger = spec.auto ? pressed(f, Btn.Fire) : edge(Btn.Fire);
    if (trigger && c.canFire && this.reloadLeft <= 0 && this.cooldown <= 0 && slot.mag > 0 && this.grenadeHold < 0) {
      slot.mag--;
      this.cooldown = spec.interval;
      const spreadDeg = (c.aiming ? spec.spreadAim : spec.spreadHip) + (c.moving ? spec.spreadMove : 0) + this.recoil;
      out.shots.push({ shooter: c.shooter ?? -1, origin: c.origin, dir: coneDir(c.aim, (spreadDeg * Math.PI) / 180, c.rng), speed: spec.speed, damage: spec.damage, impulse: spec.impulse });
      this.recoil = Math.min(spec.recoilMax, this.recoil + spec.recoilPerShot);
    }
    this.prev = f.buttons;
    return out;
  }
}

/** aim etrafında yarı açısı `half` olan koni içinde düzgün dağılmış yön. */
export function coneDir(aim: Vec3, half: number, rng: () => number): Vec3 {
  const l = Math.hypot(aim.x, aim.y, aim.z) || 1;
  const a = { x: aim.x / l, y: aim.y / l, z: aim.z / l };
  const cosT = 1 - rng() * (1 - Math.cos(half)), sinT = Math.sqrt(1 - cosT * cosT), phi = rng() * Math.PI * 2;
  const t = Math.abs(a.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const u = { x: a.y * t.z - a.z * t.y, y: a.z * t.x - a.x * t.z, z: a.x * t.y - a.y * t.x };
  const ul = Math.hypot(u.x, u.y, u.z); u.x /= ul; u.y /= ul; u.z /= ul;
  const v = { x: a.y * u.z - a.z * u.y, y: a.z * u.x - a.x * u.z, z: a.x * u.y - a.y * u.x };
  const cp = Math.cos(phi) * sinT, sp = Math.sin(phi) * sinT;
  return { x: a.x * cosT + u.x * cp + v.x * sp, y: a.y * cosT + u.y * cp + v.y * sp, z: a.z * cosT + u.z * cp + v.z * sp };
}
