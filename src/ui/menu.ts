import { loadSettings, saveSettings, type Settings } from './settings';
import { normalizeRoomCode } from '../net/roomcode';
import { ROOM_CODE_LENGTH } from '../config';

export interface MenuActions {
  host(): void;
  join(code: string): void;
  startAlone(): void;
  cancel(): void;
  settingsChanged(s: Settings): void;
}

const CSS = `
#menu{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 50% 30%,#0f1c24 0%,#05090c 70%)}
#menu .panel{width:360px;display:flex;flex-direction:column;gap:12px}
#menu h1{margin:0 0 4px;font-size:40px;letter-spacing:.08em;font-weight:700}
#menu .sub{margin:0 0 18px;color:#8aa1ad;font-size:14px}
#menu button{font:inherit;font-size:16px;padding:12px 16px;border:1px solid #2c4350;background:#0d1a21;color:#dfe8ec;border-radius:6px;cursor:pointer;text-align:left}
#menu button:hover,#menu button:focus-visible{background:#15303c;border-color:#4d7d92;outline:none}
#menu button.primary{background:#d98a2b;border-color:#d98a2b;color:#120b02;font-weight:600}
#menu input,#menu select{font:inherit;font-size:16px;padding:10px 12px;background:#05090c;border:1px solid #2c4350;color:#dfe8ec;border-radius:6px}
#menu #join-code{font-size:28px;letter-spacing:.3em;text-transform:uppercase;text-align:center}
#menu #room-code{font-size:44px;letter-spacing:.25em;font-weight:700;text-align:center;padding:10px;border:1px dashed #4d7d92;border-radius:6px;user-select:all}
#menu label{display:flex;flex-direction:column;gap:6px;color:#8aa1ad;font-size:14px}
#menu .row{display:flex;gap:8px}#menu .row>*{flex:1}
#msg{min-height:20px;color:#ff9a7a;font-size:14px}
#menu .hint{color:#8aa1ad;font-size:13px}
#net-status{position:absolute;left:50%;top:16px;transform:translateX(-50%);padding:8px 14px;background:#0d1a21cc;border-radius:6px;font-size:14px;display:none}
`;

/** Ana menü, oda kurma/katılma ekranları ve ayarlar. DOM'u `#ui` içinde kurar. */
export class Menu {
  private root: HTMLDivElement;
  private msg: HTMLDivElement;
  private status: HTMLDivElement;
  private body: HTMLDivElement;
  settings: Settings = loadSettings();

  constructor(ui: HTMLElement, private act: MenuActions) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    document.getElementById('title')?.remove();
    this.root = el('div', { id: 'menu' });
    const panel = el('div', { className: 'panel' });
    this.body = el('div', { className: 'panel' });
    this.msg = el('div', { id: 'msg', role: 'status' });
    panel.append(el('h1', { textContent: 'SESSİZ LİMAN' }), el('p', { className: 'sub', textContent: 'İki kişilik co-op taktik operasyon' }), this.body, this.msg);
    this.root.append(panel);
    this.status = el('div', { id: 'net-status', role: 'status' });
    ui.append(this.root, this.status);
    this.main();
  }

  /** Ana menüye döner; isteğe bağlı bir mesajla (ör. bağlantı hatası). */
  main(message = ''): void {
    this.show(true);
    this.msg.textContent = message;
    this.body.replaceChildren(
      button('Oda kur', () => this.act.host(), 'primary'),
      button('Katıl', () => this.joinForm()),
      button('Ayarlar', () => this.settingsForm()),
    );
  }

  busy(text: string): void {
    this.msg.textContent = '';
    this.body.replaceChildren(el('p', { className: 'hint', textContent: text }), button('Vazgeç', () => this.act.cancel()));
  }

  lobby(code: string): void {
    this.msg.textContent = '';
    const copy = button('Kopyala', async () => {
      try { await navigator.clipboard.writeText(code); copy.textContent = 'Kopyalandı'; } catch { copy.textContent = 'Kodu elle kopyala'; }
    });
    this.body.replaceChildren(
      el('p', { className: 'hint', textContent: 'Oda kodu. Arkadaşına gönder:' }),
      el('div', { id: 'room-code', textContent: code }),
      copy,
      el('p', { className: 'hint', textContent: 'Arkadaşın bekleniyor… Katıldığında operasyon başlar.' }),
      button('Arkadaşını beklemeden başla', () => this.act.startAlone(), 'primary'),
      button('Vazgeç', () => this.act.cancel()),
    );
  }

  private joinForm() {
    this.msg.textContent = '';
    const input = el('input', { id: 'join-code', maxLength: ROOM_CODE_LENGTH + 2, autocomplete: 'off', spellcheck: false, placeholder: '······' });
    input.setAttribute('aria-label', 'Oda kodu');
    const go = button('Katıl', () => submit(), 'primary');
    go.id = 'join-go';
    const submit = () => {
      const code = normalizeRoomCode(input.value);
      if (!code || code.length !== ROOM_CODE_LENGTH) { this.msg.textContent = `Oda kodu ${ROOM_CODE_LENGTH} karakter olmalı.`; return; }
      this.act.join(code);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    this.body.replaceChildren(el('label', { textContent: 'Arkadaşının verdiği kod' }), input, go, button('Geri', () => this.main()));
    input.focus();
  }

  private settingsForm() {
    this.msg.textContent = '';
    const s = this.settings;
    const quality = el('select', {});
    for (const [v, t] of [['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek']] as const) quality.append(el('option', { value: v, textContent: t, selected: s.quality === v }));
    const vol = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(s.volume * 100)) });
    const sens = el('input', { type: 'range', min: '20', max: '300', value: String(Math.round(s.sensitivity * 100)) });
    const save = () => {
      this.settings = { quality: quality.value as Settings['quality'], volume: Number(vol.value) / 100, sensitivity: Number(sens.value) / 100 };
      saveSettings(this.settings);
      this.act.settingsChanged(this.settings);
    };
    for (const i of [quality, vol, sens]) i.addEventListener('input', save);
    this.body.replaceChildren(
      labelled('Grafik kalitesi', quality),
      labelled('Ses düzeyi', vol),
      labelled('Fare hassasiyeti', sens),
      button('Geri', () => this.main()),
    );
  }

  /** Menüyü gizler/gösterir (oyun sırasında gizli). */
  show(on: boolean): void { this.root.style.display = on ? 'flex' : 'none'; }

  /** Oyun sırasında üstte kısa ağ durumu ("Arkadaşın ayrıldı…"). Boş metin gizler. */
  netStatus(text: string): void {
    this.status.textContent = text;
    this.status.style.display = text ? 'block' : 'none';
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown>): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}
function button(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', { type: 'button', textContent: text, className: cls });
  b.addEventListener('click', onClick);
  return b;
}
function labelled(text: string, input: HTMLElement): HTMLLabelElement {
  const l = el('label', { textContent: text });
  l.append(input);
  return l;
}
