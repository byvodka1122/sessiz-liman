import { Btn, MUZZLE_STAND, type InputFrame } from '../sim/input';
import type { Vec3 } from '../sim/physics';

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
  private cx = 0;
  private cy = 0;
  sensitivity = 1;
  /** Komut dosyası / test girdisi: her kareye eklenen düğmeler. */
  extraButtons = 0;
  /** false iken (menü, ekranlar) girdi boş gönderilir. */
  enabled = true;
  /** İmleç → dünya noktası (kamera her kare hareket ettiği için her karede yeniden çözülür). */
  /** İmlecin dünya noktası; `aimY` varsa imlecin altında bir nesne vardır ve mermi o yüksekliğe gider. */
  aimResolver: ((clientX: number, clientY: number) => (Vec3 & { aimY?: number }) | null) | null = null;
  private aimHeight: number | null = null;
  /** Komut dosyası / test: nişan bu dünya noktasına kilitli. */
  scriptAim: Vec3 | null = null;
  /** Nişan alınan dünya noktası (son çözüm). */
  aimPoint: Vec3 | null = null;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', this.onKey);
    addEventListener('keyup', this.onKey);
    addEventListener('blur', () => { this.keys.clear(); this.mouse = 0; });
    el.addEventListener('mousedown', (e) => { this.mouse |= 1 << e.button; });
    addEventListener('mouseup', (e) => { this.mouse &= ~(1 << e.button); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousemove', (e) => {
      this.cx = e.clientX; this.cy = e.clientY;
      if (this.aimResolver) return;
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
    if (k === 'Tab') e.preventDefault(); // odak değişmesin: Tab harita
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

  /** Nişan yönünü `from` konumuna göre imleçten günceller. */
  resolveAim(from: Vec3): void {
    if (!this.aimResolver && !this.scriptAim) return;
    const p = this.scriptAim ?? this.aimResolver!(this.cx, this.cy);
    if (!p) return;
    this.aimPoint = p;
    this.aimHeight = this.scriptAim ? null : ((p as { aimY?: number }).aimY ?? null);
    // simülasyon karakterden imlece uzaklığı da kullanır (aimY ile birlikte dikey açı): birim vektör değil
    const dx = p.x - from.x, dz = p.z - from.z;
    if (Math.hypot(dx, dz) > 0.2) this.aim = { x: dx, z: dz };
  }

  get aiming(): boolean { return (this.mouse & 4) !== 0; }
  /** Tab basılı mı (harita). */
  get mapHeld(): boolean { return this.keys.has('Tab'); }

  frame(): InputFrame {
    let mx = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    let mz = (this.down('KeyS', 'ArrowDown') ? 1 : 0) - (this.down('KeyW', 'ArrowUp') ? 1 : 0);
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    let b = this.extraButtons;
    if (!this.enabled) return { seq: ++this.seq, moveX: 0, moveZ: 0, aimX: this.aim.x, aimZ: this.aim.z, aimY: MUZZLE_STAND, buttons: b, tacticalSprint: false };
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
    void this.down('Tab'); // Tab: harita (arayüz okur)
    return { seq: ++this.seq, moveX: mx, moveZ: mz, aimX: this.aim.x, aimZ: this.aim.z, aimY: this.scriptAim ? this.scriptAim.y : this.aimHeight ?? MUZZLE_STAND, buttons: b, tacticalSprint: this.tactical && (b & Btn.Run) !== 0 };
  }
}
