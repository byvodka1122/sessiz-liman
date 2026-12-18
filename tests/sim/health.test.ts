import { Health, giveAmmo } from '../../src/sim/health';
import { WeaponState } from '../../src/sim/weapons';

describe('Health', () => {
  it('player goes down instead of dying and bleeds out after 30 s', () => {
    const h = new Health(100, true);
    h.damage(120);
    expect(h.state).toBe('downed');
    h.tick(29.9);
    expect(h.state).toBe('downed');
    h.tick(0.2);
    expect(h.state).toBe('dead');
  });

  it('revive needs 3 s of continuous hold', () => {
    const h = new Health(100, true);
    h.damage(100);
    expect(h.revive(2)).toBe(false);
    h.stopRevive();
    expect(h.revive(2)).toBe(false);
    expect(h.revive(1.01)).toBe(true);
    expect(h.state).toBe('alive');
    expect(h.hp).toBeGreaterThan(0);
  });

  it('giveAmmo moves half of the giver reserve', () => {
    const a = new WeaponState(), b = new WeaponState();
    const ra = a.reserve, rb = b.reserve;
    const n = giveAmmo(a, b);
    expect(n).toBe(Math.floor(ra / 2));
    expect(a.reserve).toBe(ra - n);
    expect(b.reserve).toBe(rb + n);
  });
});
