import { Btn, MUZZLE_STAND, type InputFrame } from '../sim/input';

/**
 * Klavye + fare → InputFrame. Ekran yönleri dünya eksenine eşlenir:
 * W = -z (ekranın üstü), D = +x. Nişan, ekran merkezindeki karakterden imlece.
 */
export class Controls {
  private keys = new Set<string>();
  private mouse = 0;
  private seq = 0;
  private aim = { x: 0, z: -1 };
  private lastShift = 0;
  private tactical = false;
  sensitivity = 1;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', this.onKey);
    addEventListener('keyup', this.onKey);
    addEventListener('blur', () => { this.keys.clear(); this.mouse = 0; });
    el.addEventListener('mousedown', (e) => { this.mouse |= 1 << e.button; });
    addEventListener('mouseup', (e) => { this.mouse &= ~(1 << e.button); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousemove', (e) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dz = e.clientY - (r.top + r.height / 2);
      const l = Math.hypot(dx, dz);
      if (l > 4) this.aim = { x: dx / l, z: dz / l };
    });
  }

  private onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    const k = e.code;
    if (e.type === 'keydown') {
      if (k.startsWith('Shift') && !e.repeat) {
        const now = performance.now();
        this.tactical = now - this.lastShift < 300;
        this.lastShift = now;
      }
      this.keys.add(k);
    } else {
      this.keys.delete(k);
      if (k.startsWith('Shift')) this.tactical = false;
    }
  };

  private down(...codes: string[]) { return codes.some((c) => this.keys.has(c)); }

  frame(): InputFrame {
    let mx = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    let mz = (this.down('KeyS', 'ArrowDown') ? 1 : 0) - (this.down('KeyW', 'ArrowUp') ? 1 : 0);
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    let b = 0;
    if (this.mouse & 1) b |= Btn.Fire;
    if (this.mouse & 4) b |= Btn.Aim;
    if (this.down('ShiftLeft', 'ShiftRight')) b |= Btn.Run;
    if (this.down('KeyC', 'ControlLeft')) b |= Btn.Crouch;
    if (this.down('Space')) b |= Btn.Vault;
    if (this.down('KeyR')) b |= Btn.Reload;
    if (this.down('KeyG')) b |= Btn.Grenade;
    if (this.down('KeyE')) b |= Btn.Interact;
    if (this.down('Digit1')) b |= Btn.Weapon1;
    if (this.down('Digit2')) b |= Btn.Weapon2;
    return { seq: ++this.seq, moveX: mx, moveZ: mz, aimX: this.aim.x, aimZ: this.aim.z, aimY: MUZZLE_STAND, buttons: b, tacticalSprint: this.tactical && (b & Btn.Run) !== 0 };
  }
}
