import type { EntityId, Quat, Vec3 } from './physics';
import type { MaterialKind } from './materials';

export interface ShotHit {
  id: EntityId;
  point: Vec3;
  normal: Vec3;
  material: MaterialKind;
  result: 'penetrate' | 'ricochet' | 'stop';
  damage: number;
  speedAfter: number;
  /** merminin bu isabetteki yönü */
  dir: Vec3;
}

/** Kırılan nesnenin bir parçası (Task 5). */
export interface PieceSpawn { id: EntityId; points: Float32Array; p: Vec3; q: Quat; v: Vec3; w: Vec3; material: MaterialKind }

export type Bone = 'pelvis' | 'chest' | 'head' | 'upperArmL' | 'lowerArmL' | 'upperArmR' | 'lowerArmR' | 'thighL' | 'shinL' | 'thighR' | 'shinR';
/** Bez bebek parçaları (Task 7). */
export interface RagdollSpawn { parts: { id: EntityId; bone: Bone; p: Vec3; q: Quat; v: Vec3 }[] }

export type GameEvent =
  | { t: 'hit'; hit: ShotHit }
  | { t: 'break'; id: EntityId; kind: string; pieces: PieceSpawn[] }
  | { t: 'explode'; at: Vec3 }
  | { t: 'leak'; id: EntityId; at: Vec3; dir: Vec3; fluid: 'water' | 'fuel' }
  | { t: 'ignite'; id: EntityId }
  | { t: 'death'; id: EntityId; ragdoll: RagdollSpawn }
  | { t: 'shot'; shooter: EntityId; origin: Vec3; dir: Vec3; suppressed: boolean; weapon: string }
  | { t: 'magDrop'; shooter: EntityId; at: Vec3 }
  | { t: 'grenade'; id: EntityId; from: Vec3 }
  | { t: 'downed' | 'revived' | 'died'; player: number }
  | { t: 'door'; id: EntityId; open: boolean }
  | { t: 'dialogue'; line: string; who: string }
  | { t: 'objective'; text: string }
  | { t: 'checkpoint'; step: string }
  | { t: 'missionDone'; stats?: MissionStats };

/** Sonuç ekranı: süre (s), isabet oranı (0..1), yıkılan nesne sayısı. */
export interface MissionStats { timeS: number; accuracy: number; destroyed: number }
