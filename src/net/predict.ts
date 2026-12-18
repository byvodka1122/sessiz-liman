import type { PlayerController, PlayerMoveState } from '../sim/player';
import type { InputFrame } from '../sim/input';
import type { Vec3 } from '../sim/physics';

const SMOOTH_S = 0.1;
const SNAP_M = 1;

/**
 * Katılanın kendi karakteri: girdiyi hemen uygular, host'un doğru durumu gelince
 * onaylanmamış girdileri yeniden oynatır. Fark 1 m'den küçükse ekrandaki konum
 * 100 ms içinde yumuşakça kapanır, büyükse ışınlanır.
 */
export class Predictor {
  private pending: { f: InputFrame; dt: number }[] = [];
  private offset: Vec3 = { x: 0, y: 0, z: 0 };
  private offsetLeft = 0;
  lastCorrection = 0;

  constructor(readonly ctrl: PlayerController) {}

  local(f: InputFrame, dt: number): void {
    this.ctrl.apply(f, dt);
    this.pending.push({ f, dt });
    if (this.pending.length > 240) this.pending.shift();
    if (this.offsetLeft > 0) {
      const k = Math.max(0, (this.offsetLeft - dt) / this.offsetLeft);
      this.offset = { x: this.offset.x * k, y: this.offset.y * k, z: this.offset.z * k };
      this.offsetLeft = Math.max(0, this.offsetLeft - dt);
    }
  }

  reconcile(serverState: PlayerMoveState, ackSeq: number): void {
    const shown = this.renderPosition();
    this.pending = this.pending.filter((p) => p.f.seq > ackSeq);
    this.ctrl.setState(serverState);
    for (const p of this.pending) this.ctrl.apply(p.f, p.dt);
    const now = this.ctrl.position();
    const err = { x: shown.x - now.x, y: shown.y - now.y, z: shown.z - now.z };
    const d = Math.hypot(err.x, err.y, err.z);
    this.lastCorrection = d;
    if (d > SNAP_M) { this.offset = { x: 0, y: 0, z: 0 }; this.offsetLeft = 0; }
    else { this.offset = err; this.offsetLeft = SMOOTH_S; }
  }

  /** Ekranda gösterilecek konum (yumuşatma payıyla). */
  renderPosition(): Vec3 {
    const p = this.ctrl.position();
    return { x: p.x + this.offset.x, y: p.y + this.offset.y, z: p.z + this.offset.z };
  }

  get unacked(): number { return this.pending.length; }
}
