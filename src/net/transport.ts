import { mulberry32 } from '../core/rng';

export type Channel = 'reliable' | 'unreliable';

/** İki uç arasındaki bağlantı. `reliable` sıralı ve kayıpsız; `unreliable` kaybolabilir, sırası bozulabilir. */
export interface Transport {
  send(ch: Channel, data: ArrayBuffer): void;
  onMessage(cb: (ch: Channel, data: ArrayBuffer) => void): void;
  onClose(cb: () => void): void;
  close(): void;
}

/** Testler için elle ilerletilen saat ve zamanlayıcı. */
export class ManualClock {
  private t = 0;
  private q: { at: number; n: number; fn: () => void }[] = [];
  private n = 0;
  now(): number { return this.t; }
  schedule(delayMs: number, fn: () => void): void {
    this.q.push({ at: this.t + Math.max(0, delayMs), n: this.n++, fn });
  }
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      let best = -1;
      for (let i = 0; i < this.q.length; i++) {
        const e = this.q[i];
        if (e.at > end) continue;
        if (best < 0 || e.at < this.q[best].at || (e.at === this.q[best].at && e.n < this.q[best].n)) best = i;
      }
      if (best < 0) break;
      const [e] = this.q.splice(best, 1);
      this.t = Math.max(this.t, e.at);
      e.fn();
    }
    this.t = end;
  }
}

interface Scheduler { now(): number; schedule(delayMs: number, fn: () => void): void }
const realClock: Scheduler = { now: () => performance.now(), schedule: (d, fn) => { setTimeout(fn, d); } };

export interface FakeLinkOptions { latencyMs: number; lossPct: number; jitterMs: number; clock?: ManualClock; seed?: number }

/**
 * Bellek içi bağlantı çifti. Yalnızca `unreliable` kanal kayıp ve sıra bozulması yaşar;
 * `reliable` aynı gecikmeyle ama sırasını koruyarak ulaşır.
 */
export function fakeLink(opts: FakeLinkOptions): [Transport, Transport] {
  const clock: Scheduler = opts.clock ?? realClock;
  const rng = mulberry32(opts.seed ?? 1);
  interface End { msg: ((ch: Channel, d: ArrayBuffer) => void)[]; close: (() => void)[]; closed: boolean; lastReliableAt: number; peer: End | null }
  const make = (): End => ({ msg: [], close: [], closed: false, lastReliableAt: 0, peer: null });
  const a = make(), b = make();
  a.peer = b; b.peer = a;

  const transport = (self: End): Transport => ({
    send(ch, data) {
      const peer = self.peer!;
      if (self.closed || peer.closed) return;
      const copy = data.slice(0);
      const jitter = (rng() * 2 - 1) * opts.jitterMs;
      if (ch === 'unreliable') {
        if (rng() * 100 < opts.lossPct) return;
        clock.schedule(opts.latencyMs + jitter, () => { if (!peer.closed) for (const cb of peer.msg) cb(ch, copy); });
      } else {
        const at = Math.max(self.lastReliableAt, clock.now() + opts.latencyMs + Math.max(0, jitter));
        self.lastReliableAt = at;
        clock.schedule(at - clock.now(), () => { if (!peer.closed) for (const cb of peer.msg) cb(ch, copy); });
      }
    },
    onMessage(cb) { self.msg.push(cb); },
    onClose(cb) { self.close.push(cb); },
    close() {
      if (self.closed) return;
      self.closed = true;
      const peer = self.peer!;
      clock.schedule(opts.latencyMs, () => { if (!peer.closed) { peer.closed = true; for (const cb of peer.close) cb(); } });
      for (const cb of self.close) cb();
    },
  });
  return [transport(a), transport(b)];
}
