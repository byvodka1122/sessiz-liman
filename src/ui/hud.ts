import type { Snapshot, PlayerNetState } from '../sim/gamesim';
import type { LevelDef } from '../level/leveldef';
import { MISSION_STEPS } from '../level/leveldef';
import { REVIVE_SECONDS } from '../config';

export const CALLSIGN = ['Kuzgun', 'Atmaca'] as const;
const WEAPON_NAME: Record<string, string> = { rifle: 'Tüfek', pistol: 'Tabanca' };

const CSS = `
#hud{position:absolute;inset:0;pointer-events:none;font-size:14px;text-shadow:0 1px 2px #000}
#hud .box{position:absolute;background:#05090cb0;border:1px solid #1f3440;border-radius:6px;padding:8px 12px}
#hud-obj-box{left:16px;top:16px;max-width:420px}
#hud-obj-box small{display:block;color:#d98a2b;letter-spacing:.12em;font-size:11px;margin-bottom:2px}
#hud-vitals{left:16px;bottom:16px;width:240px}
#hud .bar{height:8px;background:#0e1b22;border-radius:4px;overflow:hidden;margin:4px 0 8px}
#hud .bar>div{height:100%;transition:width .15s}
#hud-hp{background:#c8463a}#hud-stamina{background:#6ab0d8}
#hud-arms{right:16px;bottom:16px;text-align:right;min-width:170px}
#hud-ammo{font-size:30px;font-weight:700;font-variant-numeric:tabular-nums}
#hud-partner{position:absolute;right:16px;top:16px;font-weight:600}
#hud-partner.down{color:#ff9a7a}
#hud-center{position:absolute;left:50%;top:62%;transform:translateX(-50%);text-align:center;font-size:18px;font-weight:600}
#hud-door{position:absolute;left:50%;top:70%;transform:translateX(-50%);width:260px;display:none}
#hud-door>div{height:10px;background:#d98a2b}
#hud-map{position:absolute;inset:8% 14%;display:none;background:#05090ce8;border:1px solid #2c4350;border-radius:8px;padding:16px}
#hud-map canvas{width:100%;height:calc(100% - 120px)}
#hud-map ol{margin:8px 0 0;padding-left:20px;color:#8aa1ad}#hud-map li.now{color:#dfe8ec;font-weight:600}#hud-map li.done{text-decoration:line-through}
`;

/** Oyun içi arayüz: can, dayanıklılık, cephane, el bombası, silah, arkadaş, görev; Tab ile harita. */
export class Hud {
  private el: HTMLDivElement;
  private q = <T extends HTMLElement>(id: string) => this.el.querySelector<T>(`#${id}`)!;
  private level: LevelDef | null = null;
  private mapOpen = false;

  constructor(root: HTMLElement) {
    if (!document.getElementById('hud-css')) {
      const style = document.createElement('style');
      style.id = 'hud-css';
      style.textContent = CSS;
      document.head.append(style);
    }
    this.el = document.createElement('div');
    this.el.id = 'hud';
    this.el.innerHTML = `
      <div class="box" id="hud-obj-box"><small>GÖREV</small><span id="hud-objective"></span></div>
      <div id="hud-partner" role="status"></div>
      <div class="box" id="hud-vitals">Can<div class="bar"><div id="hud-hp"></div></div>Dayanıklılık<div class="bar"><div id="hud-stamina"></div></div></div>
      <div class="box" id="hud-arms"><div id="hud-weapon"></div><div id="hud-ammo"></div><div id="hud-grenades"></div></div>
      <div id="hud-center" role="status"></div>
      <div class="box" id="hud-door"><div></div></div>
      <div id="hud-map"><strong>Operasyon: İskele</strong><canvas width="900" height="560"></canvas><ol></ol></div>`;
    root.append(this.el);
  }

  setLevel(level: LevelDef): void { this.level = level; }
  show(on: boolean): void { this.el.style.display = on ? '' : 'none'; }
  toggleMap(on: boolean): void { this.mapOpen = on; this.q('hud-map').style.display = on ? 'block' : 'none'; }
  dispose(): void { this.el.remove(); }

  update(s: Snapshot, localSlot: 0 | 1): void {
    const me = s.players.find((p) => p.slot === localSlot);
    const mate = s.players.find((p) => p.slot !== localSlot);
    this.q('hud-objective').textContent = s.mission.objective;
    if (me) {
      this.q('hud-hp').style.width = `${Math.round(Math.max(0, me.hp))}%`;
      this.q('hud-stamina').style.width = `${Math.round(me.move.stamina * 100)}%`;
      this.q('hud-weapon').textContent = (WEAPON_NAME[me.weapon] ?? me.weapon) + (me.reloading ? ' — şarjör değişiyor' : '');
      this.q('hud-ammo').textContent = `${me.mag} / ${me.reserve}`;
      this.q('hud-grenades').textContent = `El bombası: ${me.grenades}`;
      this.q('hud-center').textContent = centerText(me, mate);
    }
    const partner = this.q('hud-partner');
    partner.textContent = mate ? partnerText(mate) : '';
    partner.className = mate && mate.life !== 'alive' ? 'down' : '';
    const door = this.q('hud-door');
    door.style.display = s.mission.step === 'door' && s.mission.doorProgress > 0 ? 'block' : 'none';
    (door.firstElementChild as HTMLElement).style.width = `${Math.round(s.mission.doorProgress * 100)}%`;
    if (this.mapOpen) this.drawMap(s, localSlot);
  }

  private drawMap(s: Snapshot, localSlot: 0 | 1) {
    const lv = this.level;
    const list = this.q('hud-map').querySelector('ol')!;
    if (lv) {
      const now = MISSION_STEPS.indexOf(s.mission.step);
      list.innerHTML = '';
      MISSION_STEPS.filter((st) => st !== 'done').forEach((st, i) => {
        const li = document.createElement('li');
        li.textContent = lv.objectives[st];
        li.className = i < now ? 'done' : i === now ? 'now' : '';
        list.append(li);
      });
    }
    const c = this.q('hud-map').querySelector('canvas')!;
    const g = c.getContext('2d');
    if (!g || !lv) return;
    const k = Math.min(c.width / 124, c.height / 84);
    const X = (x: number) => c.width / 2 + x * k, Z = (z: number) => c.height / 2 + (z - 2) * k;
    g.fillStyle = '#0a1418'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#06141c'; g.fillRect(0, Z(-30.5), c.width, c.height);
    for (const st of lv.statics) {
      if (st.tag === 'ground') continue;
      g.fillStyle = st.tag === 'pier' ? '#3a2e20' : '#4a5a64';
      g.fillRect(X(st.at.x - st.half.x), Z(st.at.z - st.half.z), Math.max(1, st.half.x * 2 * k), Math.max(1, st.half.z * 2 * k));
    }
    const target = lv.triggers[s.mission.step === 'landing' ? 'containers' : s.mission.step === 'containers' ? 'door' : 'radio'];
    g.strokeStyle = '#d98a2b'; g.lineWidth = 2;
    g.beginPath(); g.arc(X(target.at.x), Z(target.at.z), Math.max(6, target.radius * k), 0, Math.PI * 2); g.stroke();
    for (const p of s.players) {
      g.fillStyle = p.slot === localSlot ? '#ffffff' : p.slot === 0 ? '#5fb6ff' : '#7dff9a';
      g.beginPath(); g.arc(X(p.move.p.x), Z(p.move.p.z), 5, 0, Math.PI * 2); g.fill();
    }
  }
}

function partnerText(p: PlayerNetState): string {
  const name = CALLSIGN[p.slot];
  if (p.life === 'downed') return `${name} yerde — ${Math.ceil(p.downedLeft)} s`;
  if (p.life === 'dead') return `${name} düştü`;
  return `${name} ayakta`;
}

function centerText(me: PlayerNetState, mate: PlayerNetState | undefined): string {
  if (me.life === 'downed') return `Yerdesin. ${mate ? `${CALLSIGN[mate.slot]} seni kaldırabilir` : 'Yardım gelmeyecek'} — ${Math.ceil(me.downedLeft)} s`;
  if (me.life === 'dead') return 'Düştün. Arkadaşın görevi bitirirse ya da ikiniz de düşerseniz kontrol noktasından devam.';
  if (mate?.life === 'downed') {
    return mate.reviveProgress > 0 ? `Kaldırılıyor… %${Math.round((mate.reviveProgress / REVIVE_SECONDS) * 100)}` : `${CALLSIGN[mate.slot]} yerde: yanına git, E'yi basılı tut`;
  }
  return '';
}
