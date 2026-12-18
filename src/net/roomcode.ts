import { ROOM_CODE_LENGTH } from '../config';

/** Karışabilecek 0/O ve 1/I harfleri yoktur. */
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeRoomCode(rng: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) s += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  return s;
}

/** Boşluk ve tireleri atar, büyük harfe çevirir; alfabe dışı karakter varsa null. */
export function normalizeRoomCode(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  for (const ch of s) if (!ROOM_ALPHABET.includes(ch)) return null;
  return s;
}
