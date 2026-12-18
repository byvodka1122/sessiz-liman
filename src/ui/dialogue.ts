const CSS = `
#dialogue{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);width:min(720px,80%);display:flex;flex-direction:column;gap:6px;pointer-events:none}
#dialogue .line{background:#05090cc8;border-left:3px solid #d98a2b;padding:8px 12px;border-radius:4px;font-size:15px;transition:opacity .6s}
#dialogue .who{color:#d98a2b;font-weight:600;margin-right:8px}
#dialogue .line.fade{opacity:0}
`;

/** Telsiz satırları: ekranın altında sırayla akar, okunacak kadar kalır, en fazla 3 satır. */
export class Dialogue {
  private el: HTMLDivElement;
  private queue: { who: string; line: string }[] = [];
  private busyUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(root: HTMLElement) {
    if (!document.getElementById('dialogue-css')) {
      const style = document.createElement('style');
      style.id = 'dialogue-css';
      style.textContent = CSS;
      document.head.append(style);
    }
    this.el = document.createElement('div');
    this.el.id = 'dialogue';
    this.el.setAttribute('role', 'log');
    this.el.setAttribute('aria-live', 'polite');
    root.append(this.el);
  }

  push(who: string, line: string): void {
    this.queue.push({ who, line });
    this.pump();
  }

  private pump() {
    if (this.timer) return;
    const next = this.queue.shift();
    if (!next) return;
    const row = document.createElement('div');
    row.className = 'line';
    const w = document.createElement('span');
    w.className = 'who';
    w.textContent = next.who;
    row.append(w, document.createTextNode(next.line));
    this.el.append(row);
    while (this.el.children.length > 3) this.el.firstElementChild!.remove();
    const readMs = Math.max(3500, next.line.length * 60);
    setTimeout(() => row.classList.add('fade'), readMs);
    setTimeout(() => row.remove(), readMs + 700);
    // sıradaki satır, bu satır okunmaya başladıktan biraz sonra
    this.busyUntil = performance.now() + Math.min(readMs, 2200);
    this.timer = setTimeout(() => { this.timer = null; this.pump(); }, this.busyUntil - performance.now());
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.el.remove();
  }
}
