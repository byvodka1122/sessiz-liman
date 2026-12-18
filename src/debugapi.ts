import type { GameSim, Snapshot } from './sim/gamesim';
import type { MissionStep } from './level/leveldef';
import type { Controls } from './ui/controls';
import { spawnProp, PROP_HEALTH, type PropKind } from './level/props';

export interface BodyInfo { id: number; kind: string; p: { x: number; y: number; z: number } }

/** Yalnızca `?debug=1` ile açılan test arabirimi (window.__slDebug). */
export interface SlTestApi {
  /** host: göreve atla (oyuncular o kontrol noktasına) */
  jumpTo(step: MissionStep): void;
  /** host: tüm düşmanları etkisiz bırak */
  killEnemies(): void;
  /** host: oyuncuyu ışınla */
  teleport(slot: 0 | 1, x: number, z: number): void;
  /** host: nesne ekle, kimliğini döndür */
  spawn(kind: PropKind, x: number, z: number, full?: boolean): number;
  /** host: (x,z)'ye en yakın `kind` nesne */
  nearest(kind: string, x: number, z: number): BodyInfo | null;
  /** varil ve sandık gibi hareketli nesnelerin son konumları (host: simülasyon, katılan: ekrandaki görüntü) */
  bodies(): BodyInfo[];
  /** her kareye eklenecek düğmeler (Btn bit maskesi); 0 bırakır */
  hold(buttons: number): void;
  /** nişanı bir dünya noktasına kilitle */
  aimAt(x: number, y: number, z: number): void;
}

const MOVING = new Set(['barrel', 'barrelRed', 'crate', 'waterBarrier', 'concreteBarrier', 'pallet', 'fence']);

export function installTestApi(controls: Controls, sim: () => GameSim | null, view: () => Snapshot | null): void {
  const needSim = () => { const s = sim(); if (!s) throw new Error('yalnızca host'); return s; };
  const fromSnap = (s: Snapshot | null): BodyInfo[] => (s ? s.bodies.filter((b) => MOVING.has(b.kind ?? '')).map((b) => ({ id: b.id, kind: b.kind!, p: { ...b.p } })) : []);
  const api: SlTestApi = {
    jumpTo: (step) => needSim().jumpTo(step),
    killEnemies: () => { const s = needSim(); for (const e of s.enemies) if (e.alive) { e.health.damage(1e6); s.debugKill(e); } },
    teleport: (slot, x, z) => needSim().player(slot)?.controller.teleport({ x, y: 0, z }),
    spawn: (kind, x, z, full) => {
      const s = needSim();
      const id = spawnProp(s.world, kind, { x, y: kind.startsWith('barrel') ? 0.44 : 0.5, z }, 0, { full });
      if (PROP_HEALTH[kind] !== Infinity || kind === 'barrelRed') s.destruction.register(id, kind, PROP_HEALTH[kind], id);
      return id;
    },
    nearest: (kind, x, z) => {
      let best: BodyInfo | null = null, bd = Infinity;
      for (const b of fromSnap(needSim().snapshot(true))) {
        if (b.kind !== kind) continue;
        const d = Math.hypot(b.p.x - x, b.p.z - z);
        if (d < bd) { bd = d; best = b; }
      }
      return best;
    },
    bodies: () => fromSnap(sim() ? sim()!.snapshot(true) : view()),
    hold: (buttons) => { controls.extraButtons = buttons; },
    aimAt: (x, y, z) => { controls.scriptAim = { x, y, z }; },
  };
  (window as unknown as { __slDebug?: SlTestApi }).__slDebug = api;
}
