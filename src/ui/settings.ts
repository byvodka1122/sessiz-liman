export type Quality = 'low' | 'medium' | 'high';
export interface Settings { quality: Quality; volume: number; sensitivity: number }

const KEY = 'sessiz-liman-ayarlar';
const DEFAULTS: Settings = { quality: 'medium', volume: 0.8, sensitivity: 1 };

export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return {
      quality: s.quality === 'low' || s.quality === 'high' ? s.quality : 'medium',
      volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : DEFAULTS.volume,
      sensitivity: typeof s.sensitivity === 'number' ? Math.min(3, Math.max(0.2, s.sensitivity)) : DEFAULTS.sensitivity,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* gizli mod */ }
}
