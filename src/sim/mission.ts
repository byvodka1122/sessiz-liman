import { DT } from '../config';
import type { Vec3 } from './physics';
import type { GameEvent } from './events';
import type { LifeState } from './health';
import type { LevelDef, MissionStep } from '../level/leveldef';

export type { MissionStep } from '../level/leveldef';

/** İki kişi birlikte kapıyı bu sürede açar; tek kişi bu sürede iterek açar. */
export const DOOR_TOGETHER_S = 1.5;
export const DOOR_ALONE_S = 4;
export const DOOR_REACH = 1.5;

/** Görevin simülasyondan gördüğü kadarı. */
export interface MissionHost {
  missionPlayers(): { slot: 0 | 1; pos: Vec3; interact: boolean; life: LifeState }[];
  openDoor(): void;
  restartAt(step: Exclude<MissionStep, 'done'>): void;
}

const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

export class Mission {
  step: MissionStep = 'landing';
  checkpoint: Exclude<MissionStep, 'done'> = 'landing';
  /** 0..1, kapının ne kadar zorlandığı (arayüz için) */
  doorProgress = 0;
  private started = false;

  constructor(private level: LevelDef) {}

  get objective(): string { return this.level.objectives[this.step]; }

  update(sim: MissionHost): GameEvent[] {
    const ev: GameEvent[] = [];
    if (!this.started) { this.started = true; this.announce(ev); }
    if (this.step === 'done') return ev;
    const ps = sim.missionPlayers();
    if (!ps.length) return ev;

    // herkes yerdeyse son kontrol noktasından yeniden
    if (ps.every((p) => p.life !== 'alive')) {
      sim.restartAt(this.checkpoint);
      this.doorProgress = 0;
      ev.push({ t: 'checkpoint', step: this.checkpoint }, { t: 'objective', text: this.objective });
      return ev;
    }
    const alive = ps.filter((p) => p.life === 'alive');
    const inT = (t: { at: Vec3; radius: number }) => alive.some((p) => flat(p.pos, t.at) <= t.radius);

    switch (this.step) {
      case 'landing':
        if (inT(this.level.triggers.containers)) this.enter('containers', ev);
        break;
      case 'containers':
        if (inT(this.level.triggers.door)) this.enter('door', ev);
        break;
      case 'door': {
        const d = this.level.door;
        const pushing = alive.filter((p) => p.interact && this.nearDoor(p.pos, d.at, d.half)).length;
        const need = ps.length >= 2 ? 2 : 1;
        const rate = need === 2 ? 1 / DOOR_TOGETHER_S : 1 / DOOR_ALONE_S;
        if (pushing >= need) this.doorProgress += DT * rate;
        else this.doorProgress = Math.max(0, this.doorProgress - DT);
        if (this.doorProgress >= 1) {
          this.doorProgress = 1;
          sim.openDoor();
          this.enter('warehouse', ev);
        }
        break;
      }
      case 'warehouse': {
        const r = this.level.triggers.radio;
        if (alive.some((p) => p.interact && flat(p.pos, r.at) <= r.radius)) {
          this.enter('done', ev);
          ev.push({ t: 'missionDone' });
        }
        break;
      }
    }
    return ev;
  }

  /** Doğrudan bir adıma geç (kontrol noktasıyla); testler ve geliştirme için. */
  jumpTo(step: MissionStep, sim: MissionHost): GameEvent[] {
    const ev: GameEvent[] = [];
    this.started = true;
    this.enter(step, ev);
    if (step !== 'done') sim.restartAt(step);
    if (step === 'warehouse') sim.openDoor();
    return ev;
  }

  private nearDoor(p: Vec3, at: Vec3, half: Vec3): boolean {
    // kapı dikdörtgenine yatay uzaklık
    const dx = Math.max(0, Math.abs(p.x - at.x) - half.x), dz = Math.max(0, Math.abs(p.z - at.z) - half.z);
    return Math.hypot(dx, dz) <= DOOR_REACH;
  }

  private enter(step: MissionStep, ev: GameEvent[]): void {
    this.step = step;
    if (step !== 'done') { this.checkpoint = step; ev.push({ t: 'checkpoint', step }); }
    if (step !== 'door') this.doorProgress = step === 'landing' || step === 'containers' ? 0 : 1;
    this.announce(ev);
  }

  private announce(ev: GameEvent[]): void {
    ev.push({ t: 'objective', text: this.objective });
    for (const l of this.level.dialogue[this.step]) ev.push({ t: 'dialogue', who: l.who, line: l.line });
  }

  save() { return { step: this.step, checkpoint: this.checkpoint, doorProgress: this.doorProgress, started: this.started }; }
}
