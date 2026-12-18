// @vitest-environment jsdom
import { Controls } from '../../src/ui/controls';
import { MUZZLE_STAND } from '../../src/sim/input';

describe('Controls aim height', () => {
  it('aims at the height of the object under the cursor (a barrel), not at chest height', () => {
    const c = new Controls(document.createElement('canvas'));
    c.aimResolver = () => ({ x: 0, y: 1, z: 6, aimY: 0.5 });
    c.resolveAim({ x: 0, y: 0, z: 0 });
    expect(c.frame().aimY).toBeCloseTo(0.5);
  });

  it('keeps chest height when the cursor is on open ground', () => {
    const c = new Controls(document.createElement('canvas'));
    c.aimResolver = () => ({ x: 0, y: 1, z: 6 });
    c.resolveAim({ x: 0, y: 0, z: 0 });
    expect(c.frame().aimY).toBe(MUZZLE_STAND);
  });
});
