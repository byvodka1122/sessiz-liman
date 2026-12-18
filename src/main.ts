// Açılış: menü → oda kur / katıl → oyun.
import { Menu } from './ui/menu';
import { Controls } from './ui/controls';
import { hostRoom, joinRoom, NetError, ERR_SERVICE, type Room } from './net/peer';
import { startHost, startGuest, debugState, type Game } from './game';
import type { Transport } from './net/transport';

const canvas = document.getElementById('game') as HTMLCanvasElement;
canvas.width = innerWidth;
canvas.height = innerHeight;
const ui = document.getElementById('ui')!;
const dbg = debugState();
const controls = new Controls(canvas);

let room: Room | null = null;
let game: Game | null = null;
let attempt = 0; // iptal edilen bağlantı denemelerinin sonucu yok sayılır

const menu: Menu = new Menu(ui, {
  async host() {
    const my = ++attempt;
    menu.busy('Oda kuruluyor…');
    try {
      const r = await hostRoom();
      if (my !== attempt) { r.close(); return; }
      room = r;
      dbg.state = 'lobby'; dbg.role = 'host';
      menu.lobby(r.code);
      r.onGuest((t) => { if (!game) void beginHost(t); });
    } catch (e) {
      if (my === attempt) toMenu(errorText(e));
    }
  },
  async join(code) {
    const my = ++attempt;
    menu.busy('Bağlanılıyor…');
    try {
      const t = await joinRoom(code);
      if (my !== attempt) { t.close(); return; }
      dbg.role = 'guest';
      game = await startGuest(canvas, t, controls, (reason) => toMenu(reason));
      play();
    } catch (e) {
      if (my === attempt) toMenu(errorText(e));
    }
  },
  startAlone() { void beginHost(); },
  cancel() { attempt++; room?.close(); room = null; toMenu(''); },
  settingsChanged(s) { controls.sensitivity = s.sensitivity; },
});
controls.sensitivity = menu.settings.sensitivity;

async function beginHost(first?: Transport) {
  if (game) return;
  const code = room?.code ?? '';
  game = await startHost(canvas, room, controls, (joined) => {
    menu.netStatus(joined ? '' : `Arkadaşın ayrıldı. Oda kodu hâlâ geçerli: ${code}`);
  }, first);
  play();
}

function play() {
  dbg.state = 'playing';
  dbg.message = '';
  menu.show(false);
  canvas.focus();
}

function toMenu(message: string) {
  game?.stop();
  game = null;
  room = null;
  dbg.state = 'menu'; dbg.role = ''; dbg.message = message; dbg.players = [];
  menu.netStatus('');
  menu.main(message);
}

function errorText(e: unknown): string {
  return e instanceof NetError ? e.message : ERR_SERVICE;
}
