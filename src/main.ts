// Açılış: menü → oda kur / katıl → oyun.
import { Menu } from './ui/menu';
import { Controls } from './ui/controls';
import { hostRoom, joinRoom, NetError, ERR_SERVICE, type Room } from './net/peer';
import { startHost, startGuest, debugState, type Game } from './game';
import type { Transport } from './net/transport';
import type { GameSim } from './sim/gamesim';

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
      game = await startGuest(opts(), t, (reason) => toMenu(reason));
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

const qOverride = new URLSearchParams(location.search).get('quality');
const opts = () => ({ canvas, controls, quality: qOverride === 'low' || qOverride === 'medium' || qOverride === 'high' ? qOverride : menu.settings.quality });

async function beginHost(first?: Transport, setup?: (sim: GameSim) => void) {
  if (game) return;
  const code = room?.code ?? '';
  game = await startHost(opts(), room, (joined) => {
    menu.netStatus(joined ? '' : `Arkadaşın ayrıldı. Oda kodu hâlâ geçerli: ${code}`);
  }, first, setup);
  play();
}

// Ölçüm modu (?bench=300): tek başına oyun, oyuncunun önüne 300 sandık
const bench = Number(new URLSearchParams(location.search).get('bench') ?? 0);
if (bench > 0) {
  void beginHost(undefined, (sim) => {
    sim.jumpTo('containers');
    sim.debugSpawnCrates(bench, { x: -28, z: -22 });
  });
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
