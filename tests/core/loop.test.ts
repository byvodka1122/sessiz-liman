// @vitest-environment jsdom
import { FixedLoop } from '../../src/core/loop';
import { TICK_HZ, MAX_CATCHUP_STEPS } from '../../src/config';

describe('FixedLoop', () => {
  it('runs 60 steps per simulated second', () => {
    const dts: number[] = [];
    const loop = new FixedLoop((dt) => dts.push(dt), () => {});
    loop.advance(0);
    for (let t = 1; t <= 60; t++) loop.advance((t * 1000) / 60);
    expect(TICK_HZ).toBe(60);
    expect(dts.length).toBe(60);
    expect(dts.every((d) => Math.abs(d - 1 / 60) < 1e-12)).toBe(true);
  });

  it('clamps catch-up steps', () => {
    let n = 0;
    const loop = new FixedLoop(() => n++, () => {});
    loop.advance(0);
    expect(loop.advance(2000)).toBe(MAX_CATCHUP_STEPS);
    expect(MAX_CATCHUP_STEPS).toBe(5);
    expect(loop.advance(2000 + 1000 / 60)).toBe(1);
  });

  it('keeps ticking when hidden', () => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    let n = 0;
    let fake = 0;
    const loop = new FixedLoop(() => n++, () => {}, () => fake);
    loop.start();
    for (let i = 0; i < 100; i++) {
      fake += 10;
      vi.advanceTimersByTime(10);
    }
    loop.stop();
    vi.useRealTimers();
    expect(n).toBeGreaterThanOrEqual(55);
  });
});
