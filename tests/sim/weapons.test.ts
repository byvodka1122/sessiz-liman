import { WeaponState, WEAPONS, grenadeDistance, type FireContext } from '../../src/sim/weapons';
import { Health } from '../../src/sim/health';
import { Btn, emptyInput, type InputFrame } from '../../src/sim/input';
import { mulberry32 } from '../../src/core/rng';
import { DT, RIFLE_MAG } from '../../src/config';

const ctx = (o: Partial<FireContext> = {}): FireContext => ({ origin: { x: 0, y: 1.4, z: 0 }, aim: { x: 0, y: 0, z: 1 }, aiming: false, moving: false, canFire: true, rng: mulberry32(9), ...o });
const f = (buttons = 0): InputFrame => ({ ...emptyInput(), buttons });
function hold(w: WeaponState, buttons: number, seconds: number, c = ctx()) {
  let shots = 0, drops = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) { const r = w.update(f(buttons), DT, c); shots += r.shots.length; if (r.magDropped) drops++; }
  return { shots, drops };
}

describe('WeaponState', () => {
  it('rifle empties 20 rounds and must reload', () => {
    const w = new WeaponState();
    expect(w.kind).toBe('rifle');
    expect(RIFLE_MAG).toBe(20);
    const { shots } = hold(w, Btn.Fire, 4);
    expect(shots).toBe(20);
    expect(w.mag).toBe(0);
    hold(w, 0, 0.2);
    const r = hold(w, Btn.Reload, 0.05);
    expect(r.drops).toBe(1);
    hold(w, 0, 2);
    expect(w.mag).toBe(20);
  });

  it('tactical reload keeps the partial magazine and takes longer', () => {
    const w = new WeaponState();
    hold(w, Btn.Fire, 0.43); // ~6 shots
    const left = w.mag, reserve = w.reserve;
    expect(left).toBeGreaterThan(0);
    hold(w, Btn.Reload, 0.05);
    hold(w, 0, 2.0);
    expect(w.reloading).toBe(true); // 2.4 s değişim henüz bitmedi
    expect(w.mag).toBe(0); // şarjör silahtan çıkarıldı
    hold(w, 0, 0.5);
    expect(w.mag).toBe(20);
    expect(w.reserve).toBe(reserve + left - 20);
  });

  it('empty reload is faster (1.9 s)', () => {
    const w = new WeaponState();
    hold(w, Btn.Fire, 4);
    hold(w, 0, 0.1);
    hold(w, Btn.Reload, 0.05);
    hold(w, 0, 1.9);
    expect(w.mag).toBe(20);
  });

  it('aiming narrows spread', () => {
    const spread = (aiming: boolean) => {
      let sum = 0, n = 0;
      for (let k = 0; k < 10; k++) {
        const w = new WeaponState();
        for (let i = 0; i < 20; i++) {
          const r = w.update(f(Btn.Fire), DT, ctx({ aiming, rng: mulberry32(k * 100 + i) }));
          for (const s of r.shots) { sum += Math.acos(Math.min(1, s.dir.z)); n++; }
          w.update(f(0), 0.5, ctx({ aiming })); // geri tepme sönsün
        }
      }
      return sum / n;
    };
    expect(spread(true)).toBeLessThan(spread(false) * 0.6);
  });

  it('switches to pistol, which is semi-automatic', () => {
    const w = new WeaponState();
    hold(w, Btn.Weapon2, 0.05);
    hold(w, 0, 0.6);
    expect(w.kind).toBe('pistol');
    expect(hold(w, Btn.Fire, 1).shots).toBe(1);
    expect(WEAPONS.pistol.suppressed).toBe(false);
    expect(WEAPONS.rifle.suppressed).toBe(true);
  });

  it('grenade hold time maps to 4–18 m and uses a grenade', () => {
    expect(grenadeDistance(0)).toBeCloseTo(4);
    expect(grenadeDistance(1.5)).toBeCloseTo(18);
    expect(grenadeDistance(5)).toBeCloseTo(18);
    const w = new WeaponState();
    const g0 = w.grenades;
    hold(w, Btn.Grenade, 0.75);
    const r = w.update(f(0), DT, ctx());
    expect(r.grenade).not.toBeNull();
    expect(grenadeDistance(r.grenade!.hold)).toBeGreaterThan(10);
    expect(w.grenades).toBe(g0 - 1);
  });

  it('cannot fire during tactical sprint', () => {
    const w = new WeaponState();
    expect(hold(w, Btn.Fire, 0.5, ctx({ canFire: false })).shots).toBe(0);
  });
});

describe('damage model', () => {
  it('an enemy survives 3 rifle hits and dies on the 4th', () => {
    const h = new Health(100, false);
    for (let i = 0; i < 3; i++) h.damage(WEAPONS.rifle.damage);
    expect(h.state).toBe('alive');
    h.damage(WEAPONS.rifle.damage);
    expect(h.state).toBe('dead');
  });
});
