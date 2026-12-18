import { lagged } from '../../src/net/lagged';
import { fakeLink, ManualClock } from '../../src/net/transport';

describe('lagged transport', () => {
  afterEach(() => vi.useRealTimers());

  it('adds latency in both directions and keeps reliable order', () => {
    vi.useFakeTimers();
    const clock = new ManualClock();
    const [a, b0] = fakeLink({ latencyMs: 0, lossPct: 0, jitterMs: 0, clock });
    const b = lagged(b0, 150);
    const gotA: number[] = [], gotB: number[] = [];
    a.onMessage((_c, d) => gotA.push(new Uint8Array(d)[0]));
    b.onMessage((_c, d) => gotB.push(new Uint8Array(d)[0]));
    for (let i = 1; i <= 3; i++) b.send('reliable', new Uint8Array([i]).buffer);
    a.send('reliable', new Uint8Array([9]).buffer);
    clock.advance(1);
    vi.advanceTimersByTime(149);
    clock.advance(1);
    expect(gotA).toEqual([]);
    expect(gotB).toEqual([]);
    vi.advanceTimersByTime(2);
    clock.advance(1);
    expect(gotA).toEqual([1, 2, 3]);
    expect(gotB).toEqual([9]);
  });

  it('close is passed through', () => {
    const [a, b0] = fakeLink({ latencyMs: 0, lossPct: 0, jitterMs: 0, clock: new ManualClock() });
    const b = lagged(b0, 50);
    let closed = false;
    b.onClose(() => { closed = true; });
    b.close();
    expect(closed).toBe(true);
    void a;
  });
});
