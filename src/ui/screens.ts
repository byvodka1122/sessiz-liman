import type { MissionStats } from '../sim/events';

const CSS = `
.screen{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#05090ce6;z-index:5}
.screen .card{width:min(560px,90%);display:flex;flex-direction:column;gap:12px}
.screen h2{margin:0;font-size:30px;letter-spacing:.06em}
.screen .tag{color:#d98a2b;letter-spacing:.14em;font-size:12px;text-transform:uppercase}
.screen p{margin:0;line-height:1.55;color:#c4d2d9}
.screen ul{margin:0;padding-left:18px;color:#8aa1ad;font-size:14px;line-height:1.6}
.screen dl{display:grid;grid-template-columns:1fr auto;gap:8px 24px;margin:8px 0;font-size:18px}
.screen dd{margin:0;font-weight:700;font-variant-numeric:tabular-nums;text-align:right}
.screen button{font:inherit;font-size:16px;padding:12px 16px;border:1px solid #d98a2b;background:#d98a2b;color:#120b02;border-radius:6px;cursor:pointer;font-weight:600}
.screen .wait{color:#8aa1ad;font-size:14px}
`;

function ensureCss() {
  if (document.getElementById('screens-css')) return;
  const style = document.createElement('style');
  style.id = 'screens-css';
  style.textContent = CSS;
  document.head.append(style);
}

function screen(id: string, html: string): HTMLDivElement {
  ensureCss();
  document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.id = id;
  el.className = 'screen';
  el.innerHTML = `<div class="card">${html}</div>`;
  return el;
}

/** Brifing: hikâye, hedef ve kontroller. `note`: ör. "Atmaca katıldı." */
export function showBriefing(root: HTMLElement, note: string, onStart: () => void): HTMLDivElement {
  const el = screen('briefing', `
    <div class="tag">Brifing — Operasyon: İskele</div>
    <h2>Sessiz Liman</h2>
    <p>Gece yarısı. Limanı tutan milisler kasabayı karanlığa gömdü. Keşif Bir ekibinden altı saattir haber yok;
    son sinyalleri iskeledeki depodan geldi.</p>
    <p>Kuzgun ve Atmaca: bottan inin, konteyner sahasını geçin, depo kapısını birlikte zorlayın ve ekibin izini bulun.</p>
    <ul>
      <li>WASD hareket, fare nişan, sol tık ateş, sağ tık nişan al</li>
      <li>Shift koş (iki kez: taktik koşu), C çömel/kay, Boşluk engel atla</li>
      <li>R şarjör, G el bombası, 1/2 silah, E etkileşim / arkadaşını kaldır</li>
      <li>Tab harita ve görev</li>
    </ul>
    <p class="wait" id="briefing-note"></p>
    <button type="button">Başla</button>`);
  el.querySelector('#briefing-note')!.textContent = note;
  el.querySelector('button')!.addEventListener('click', () => { el.remove(); onStart(); });
  root.append(el);
  el.querySelector('button')!.focus();
  return el;
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Sonuç ekranı. */
export function showResults(root: HTMLElement, stats: MissionStats, onReplay: () => void): HTMLDivElement {
  const el = screen('results', `
    <div class="tag">Görev tamamlandı</div>
    <h2>İskele temizlendi</h2>
    <p>Keşif Bir'in telsiz kaydı bulundu. İz deniz fenerine çıkıyor.</p>
    <dl>
      <dt>Süre</dt><dd id="res-time"></dd>
      <dt>İsabet oranı</dt><dd id="res-acc"></dd>
      <dt>Yıkılan nesne</dt><dd id="res-destroyed"></dd>
    </dl>
    <button type="button">Tekrar oyna</button>`);
  el.querySelector('#res-time')!.textContent = fmtTime(stats.timeS);
  el.querySelector('#res-acc')!.textContent = `%${Math.round(stats.accuracy * 100)}`;
  el.querySelector('#res-destroyed')!.textContent = String(stats.destroyed);
  el.querySelector('button')!.addEventListener('click', () => { el.remove(); onReplay(); });
  root.append(el);
  return el;
}
