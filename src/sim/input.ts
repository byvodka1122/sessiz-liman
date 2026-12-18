/** Düğme bit maskesi. (const enum yerine düz nesne: Vite/esbuild modüller arası const enum'u satır içine almaz.) */
export const Btn = {
  Fire: 1,
  Aim: 2,
  Run: 4,
  Crouch: 8,
  Vault: 16,
  Reload: 32,
  Grenade: 64,
  Interact: 128,
  Weapon1: 256,
  Weapon2: 512,
} as const;

/** namlu yüksekliği (ayaktan), ayakta / çömelik */
export const MUZZLE_STAND = 1.4;
export const MUZZLE_CROUCH = 1.0;

export interface InputFrame {
  seq: number;
  /** hareket yönü, dünya ekseninde, uzunluğu ≤ 1 */
  moveX: number;
  moveZ: number;
  /** nişan yönü (dünya XZ, karakterden imlece) */
  aimX: number;
  aimZ: number;
  /** nişan noktasının dünya yüksekliği (imleç bir nesnedeyse onun yüksekliği, zemindeyse namlu hizası) */
  aimY: number;
  buttons: number;
  /** çift Shift ile açılan taktik koşu (istemci tarafında algılanır) */
  tacticalSprint: boolean;
}

export const emptyInput = (seq = 0): InputFrame => ({ seq, moveX: 0, moveZ: 0, aimX: 0, aimZ: 1, aimY: MUZZLE_STAND, buttons: 0, tacticalSprint: false });
export const pressed = (f: InputFrame, b: number) => (f.buttons & b) !== 0;
