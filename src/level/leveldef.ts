import type { Vec3 } from '../sim/physics';
import type { MaterialKind } from '../sim/materials';
import type { PropKind } from './props';
import type { EnemyKind } from '../sim/ai/enemy';

export type MissionStep = 'landing' | 'containers' | 'door' | 'warehouse' | 'done';
export const MISSION_STEPS: MissionStep[] = ['landing', 'containers', 'door', 'warehouse', 'done'];

/** Hareketsiz yapı: zemin, duvar, raf. `half` yarım boyut. */
export interface LevelStatic { at: Vec3; half: Vec3; yaw?: number; material: MaterialKind; tag: string }
export interface LevelProp { kind: PropKind; at: Vec3; yaw: number; full?: boolean }
export interface LevelEnemy { kind: EnemyKind; at: Vec3; patrol: Vec3[]; zone: 'landing' | 'containers' | 'warehouse' }
export interface Trigger { at: Vec3; radius: number }
export interface DialogueLine { who: string; line: string }

export interface LevelDef {
  name: string;
  /** dünya sınırı (yarım boyut, merkez 0,0) */
  size: { x: number; z: number };
  statics: LevelStatic[];
  props: LevelProp[];
  enemies: LevelEnemy[];
  coverPoints: Vec3[];
  /** depo kapısı (iki kişi iterek açılır) */
  door: { at: Vec3; half: Vec3; yaw: number };
  /** adıma girişte oyuncuların doğduğu yerler (kontrol noktası) */
  checkpoints: Record<Exclude<MissionStep, 'done'>, [Vec3, Vec3]>;
  triggers: { containers: Trigger; door: Trigger; radio: Trigger };
  objectives: Record<MissionStep, string>;
  /** adıma girişte akan telsiz satırları */
  dialogue: Record<MissionStep, DialogueLine[]>;
  /** engelsiz yürüme yolu (testler ve yapay zekâsız deneme için) */
  route: Vec3[];
}
