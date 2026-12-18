// Tasarım belgesindeki tüm sabit değerler (docs/tasarim.md, "Global Constraints").
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const MAX_CATCHUP_STEPS = 5;
export const SNAPSHOT_HZ = 30;
export const INTERP_DELAY_MS = 100;
export const MAX_ACTIVE_BODIES = 300;
export const MAX_DECALS = 500;
export const RICOCHET_MAX_DEG = 25;
export const EXPLOSION_RADIUS = 5;
export const PLAYER_HEALTH = 100;
export const DOWNED_SECONDS = 30;
export const REVIVE_SECONDS = 3;
export const RIFLE_MAG = 20;
export const ROOM_CODE_LENGTH = 6;
export const GRAVITY = -9.81;

/**
 * Oyuncuları birbirine tanıştıran PeerJS bağlantı sunucusu. Varsayılan: PeerJS'in ücretsiz genel servisi.
 * Geliştirme/test: VITE_PEER_HOST=localhost VITE_PEER_PORT=9000 (scripts/peer-server.mjs).
 */
export interface PeerServerConfig { host: string; port: number; path: string; secure: boolean; local: boolean }
const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env) ?? {};
export const PEER_SERVER: PeerServerConfig | null = env.VITE_PEER_HOST
  ? { host: env.VITE_PEER_HOST, port: Number(env.VITE_PEER_PORT ?? 9000), path: env.VITE_PEER_PATH ?? '/sl', secure: env.VITE_PEER_SECURE === '1', local: env.VITE_PEER_SECURE !== '1' }
  : null;
export const PEER_ID_PREFIX = 'sessizliman-';
export const JOIN_TIMEOUT_MS = 10000;

/** Mermi itkisinin nesnelere etkisini büyütür. Gerçek bir tabanca/tüfek mermisi 20 kg'lık bir varili ancak
 *  0,1–0,2 m/s iter ve sürtünme bunu anında yok eder; referans videodaki gibi okunur bir tepki için büyütülür. */
export const BULLET_PUSH_SCALE = 6;
