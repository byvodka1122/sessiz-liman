import { mulberry32 } from '../../src/core/rng';

describe('mulberry32', () => {
  it('same seed gives same sequence', () => {
    const a = mulberry32(42), b = mulberry32(42);
    const sa = [a(), a(), a(), a(), a()], sb = [b(), b(), b(), b(), b()];
    expect(sa).toEqual(sb);
    expect(sa.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  it('different seed gives different sequence', () => {
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });
});
