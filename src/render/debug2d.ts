import type { Snapshot } from '../sim/gamesim';
import type { LevelDef } from '../level/leveldef';

/** Geçici kuşbakışı 2D görünüm (Task 12'de Three.js sahnesiyle değişir). */
export class Debug2D {
  private ctx: CanvasRenderingContext2D;
  constructor(private canvas: HTMLCanvasElement, private level: LevelDef) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(s: Snapshot, focusSlot: 0 | 1): void {
    const c = this.canvas, g = this.ctx;
    if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
    const me = s.players.find((p) => p.slot === focusSlot) ?? s.players[0];
    const cx = me ? me.move.p.x : 0, cz = me ? me.move.p.z : 0;
    const k = 14;
    const X = (x: number) => c.width / 2 + (x - cx) * k;
    const Z = (z: number) => c.height / 2 + (z - cz) * k;
    g.fillStyle = '#081016'; g.fillRect(0, 0, c.width, c.height);
    for (const st of this.level.statics) {
      if (st.tag === 'ground') continue;
      g.fillStyle = st.tag === 'pier' ? '#2a2218' : '#33414a';
      g.fillRect(X(st.at.x - st.half.x), Z(st.at.z - st.half.z), st.half.x * 2 * k, st.half.z * 2 * k);
    }
    for (const b of s.bodies) {
      const sh = b.shape;
      g.fillStyle = b.kind === 'barrelRed' ? '#b3342a' : b.kind === 'container' ? '#2f5a6b' : '#8a7a5a';
      if (sh && sh.kind === 'box') g.fillRect(X(b.p.x - sh.half.x), Z(b.p.z - sh.half.z), sh.half.x * 2 * k, sh.half.z * 2 * k);
      else { g.beginPath(); g.arc(X(b.p.x), Z(b.p.z), 3, 0, Math.PI * 2); g.fill(); }
    }
    for (const e of s.enemies) {
      g.fillStyle = e.state === 'dead' ? '#40302c' : '#e0553a';
      g.beginPath(); g.arc(X(e.p.x), Z(e.p.z), 0.4 * k, 0, Math.PI * 2); g.fill();
    }
    for (const p of s.players) {
      g.fillStyle = p.slot === 0 ? '#5fb6ff' : '#7dff9a';
      g.beginPath(); g.arc(X(p.move.p.x), Z(p.move.p.z), 0.45 * k, 0, Math.PI * 2); g.fill();
    }
  }
}
