import { DOWNED_SECONDS, REVIVE_SECONDS } from '../config';
import type { WeaponState } from './weapons';

export type LifeState = 'alive' | 'downed' | 'dead';

const REVIVED_HP = 30;

export class Health {
  hp: number;
  state: LifeState = 'alive';
  downedLeft = 0;
  reviveProgress = 0;

  constructor(readonly max = 100, private canBeDowned = true) { this.hp = max; }

  damage(n: number): void {
    if (this.state === 'dead' || n <= 0) return;
    if (this.state === 'downed') { this.downedLeft -= n / 10; if (this.downedLeft <= 0) this.die(); return; }
    this.hp -= n;
    if (this.hp <= 0) {
      this.hp = 0;
      if (this.canBeDowned) { this.state = 'downed'; this.downedLeft = DOWNED_SECONDS; this.reviveProgress = 0; }
      else this.die();
    }
  }

  private die() { this.state = 'dead'; this.hp = 0; this.downedLeft = 0; }

  tick(dt: number): void {
    if (this.state !== 'downed') return;
    this.downedLeft -= dt;
    if (this.downedLeft <= 0) this.die();
  }

  /** Arkadaş E'yi basılı tutarken her adımda çağrılır; tamamlanınca true. */
  revive(dt: number): boolean {
    if (this.state !== 'downed') return false;
    this.reviveProgress += dt;
    if (this.reviveProgress >= REVIVE_SECONDS) {
      this.state = 'alive';
      this.hp = REVIVED_HP;
      this.reviveProgress = 0;
      return true;
    }
    return false;
  }

  stopRevive(): void { this.reviveProgress = 0; }

  heal(): void { this.state = 'alive'; this.hp = this.max; this.downedLeft = 0; this.reviveProgress = 0; }

  save() { return { hp: this.hp, state: this.state, downedLeft: this.downedLeft, reviveProgress: this.reviveProgress }; }
  load(s: ReturnType<Health['save']>) { Object.assign(this, s); }
}

/** Veren oyuncunun tüfek yedeğinin yarısını alana aktarır. */
export function giveAmmo(from: WeaponState, to: WeaponState): number {
  const a = from.slot('rifle'), b = to.slot('rifle');
  const n = Math.floor(a.reserve / 2);
  a.reserve -= n;
  b.reserve += n;
  return n;
}
