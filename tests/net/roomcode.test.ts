import { makeRoomCode, ROOM_ALPHABET, normalizeRoomCode } from '../../src/net/roomcode';
import { mulberry32 } from '../../src/core/rng';

describe('makeRoomCode', () => {
  it('is 6 characters from the unambiguous alphabet', () => {
    expect(ROOM_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    const rng = mulberry32(42);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const c = makeRoomCode(rng);
      expect(c).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
      seen.add(c);
    }
    expect(seen.size).toBeGreaterThan(1990);
    for (const ch of '01IO') expect([...seen].some((c) => c.includes(ch))).toBe(false);
  });

  it('normalizes what a person types', () => {
    expect(normalizeRoomCode(' ab3 k9z ')).toBe('AB3K9Z');
    expect(normalizeRoomCode('ab-3k9')).toBe('AB3K9');
    expect(normalizeRoomCode('abc0o1')).toBeNull(); // karışabilecek harfler kodda yoktur
  });
});
