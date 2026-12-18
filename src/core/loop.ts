import { DT, MAX_CATCHUP_STEPS, TICK_HZ } from '../config';

/**
 * Sabit adımlı oyun döngüsü. Görünürken requestAnimationFrame ile çizer;
 * sekme gizliyken setInterval ile simülasyonu sürdürür (host'un sekmesi
 * arka plana alınınca katılanın dünyası donmasın diye).
 */
export class FixedLoop {
  private last: number | null = null;
  private acc = 0;
  private raf = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private step: (dt: number) => void,
    private render: (alpha: number) => void,
    private now: () => number = () => performance.now(),
  ) {}

  /** Zamanı nowMs'ye ilerletir; atılan adım sayısını döndürür. */
  advance(nowMs: number): number {
    if (this.last === null) {
      this.last = nowMs;
      return 0;
    }
    this.acc += (nowMs - this.last) / 1000;
    this.last = nowMs;
    let steps = 0;
    while (this.acc >= DT - 1e-9 && steps < MAX_CATCHUP_STEPS) {
      this.step(DT);
      this.acc -= DT;
      steps++;
    }
    if (steps === MAX_CATCHUP_STEPS && this.acc >= DT) this.acc = 0; // ölüm sarmalını önle
    return steps;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = null;
    this.schedule();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVis);
  }

  stop(): void {
    this.running = false;
    this.clear();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVis);
  }

  private hidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  private onVis = () => {
    if (!this.running) return;
    this.clear();
    this.schedule();
  };

  private clear() {
    if (this.raf && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private schedule() {
    if (this.hidden() || typeof requestAnimationFrame === 'undefined') {
      this.timer = setInterval(() => this.advance(this.now()), 1000 / TICK_HZ);
      this.advance(this.now());
    } else {
      const frame = () => {
        if (!this.running) return;
        this.advance(this.now());
        this.render(this.acc / DT);
        this.raf = requestAnimationFrame(frame);
      };
      this.raf = requestAnimationFrame(frame);
    }
  }
}
