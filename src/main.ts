// Açılış: menü → oda kur / katıl → brifing → oyun → sonuç.
import { Menu, type MenuActions } from './ui/menu';
import { Controls } from './ui/controls';
import { Hud } from './ui/hud';
import { Dialogue } from './ui/dialogue';
import { showBriefing, showResults } from './ui/screens';
import { Sound } from './audio/synth';
import { hostRoom, joinRoom, NetError, ERR_SERVICE, type Room } from './net/peer';
import { startHost, startGuest, debugState, type Game } from './game';
import type { Transport } from './net/transport';
import type { GameSim, Snapshot } from './sim/gamesim';
import type { GameEvent } from './sim/events';
import { Btn } from './sim/input';
import { ISKELE } from './level/iskele';
import { lagged } from './net/lagged';
import { installTestApi } from './debugapi';

const canvas = document.getElementById('game') as HTMLCanvasElement;
canvas.width = innerWidth;
canvas.height = innerHeight;
const ui = document.getElementById('ui')!;
const dbg = debugState();
const controls = new Controls(canvas);
const params = new URLSearchParams(location.search);

let room: Room | null = null;
let game: Game | null = null;
let attempt = 0; // iptal edilen bağlantı denemelerinin sonucu yok sayılır
let hud: Hud | null = null;
let dialogue: Dialogue | null = null;
let sound: Sound | null = null;
let audio: AudioContext | null = null;
let finished = false;

const actions: MenuActions = {
  async host() {
    const my = ++attempt;
    menu.busy('Oda kuruluyor…');
    try {
      const r = await hostRoom();
      if (my !== attempt) { r.close(); return; }
      room = r;
      dbg.state = 'lobby'; dbg.role = 'host';
      menu.lobby(r.code);
      // arkadaş lobide katılırsa brifinge geç; oyun "Başla" ile kurulur
      r.onGuest((t) => { if (!game && my === attempt) briefThenHost('Atmaca katıldı. Hazır olduğunuzda başlayın.', t); });
    } catch (e) {
      if (my === attempt) toMenu(errorText(e));
    }
  },
  async join(code) {
    const my = ++attempt;
    menu.busy('Bağlanılıyor…');
    try {
      const raw = await joinRoom(code);
      const lag = Number(params.get('lag') ?? 0);
      const t = lag > 0 ? lagged(raw, lag) : raw;
      if (my !== attempt) { t.close(); return; }
      dbg.role = 'guest';
      game = await startGuest(opts(), t, (reason) => toMenu(reason));
      play(1);
      // katılan için brifing oyunun üstünde; oyun arkada zaten akıyor
      controls.enabled = false;
      showBriefing(ui, 'Kuzgun operasyonu yönetiyor.', () => { controls.enabled = true; unlockAudio(); canvas.focus(); });
    } catch (e) {
      if (my === attempt) toMenu(errorText(e));
    }
  },
  startAlone() { briefThenHost('Tek başına başlıyorsun. Arkadaşın aynı kodla sonradan katılabilir.'); },
  cancel() { attempt++; room?.close(); room = null; toMenu(''); },
  settingsChanged(s) { controls.sensitivity = s.sensitivity; if (sound) sound.volume = s.volume; },
};
const menu = new Menu(ui, actions);
controls.sensitivity = menu.settings.sensitivity;

const qOverride = params.get('quality');
const opts = () => ({
  canvas, controls,
  quality: qOverride === 'low' || qOverride === 'medium' || qOverride === 'high' ? qOverride : menu.settings.quality,
  onFrame,
});

function briefThenHost(note: string, first?: Transport) {
  menu.show(false);
  document.getElementById('briefing')?.remove();
  showBriefing(ui, note, () => { unlockAudio(); void beginHost(first); });
}

async function beginHost(first?: Transport, setup?: (sim: GameSim) => void) {
  if (game) return;
  const code = room?.code ?? '';
  game = await startHost(opts(), room, (joined) => {
    menu.netStatus(joined || !code ? '' : `Arkadaşın ayrıldı. Oda kodu hâlâ geçerli: ${code}`);
  }, first, setup);
  play(0);
}

let lastView: Snapshot | null = null;

/** Her çizim karesi: arayüz, telsiz, ses, sonuç ekranı. */
function onFrame(s: Snapshot, events: GameEvent[], slot: 0 | 1) {
  lastView = s;
  hud?.update(s, slot);
  hud?.toggleMap(controls.mapHeld);
  const me = s.players.find((p) => p.slot === slot);
  if (me && sound) sound.onEvents(events, { x: me.move.p.x, y: me.move.p.y + 1.6, z: me.move.p.z }, me.move.facing); // kulak hizası
  for (const e of events) {
    if (e.t === 'dialogue') dialogue?.push(e.who, e.line);
    if (e.t === 'missionDone' && !finished) {
      finished = true;
      controls.enabled = false;
      const stats = e.stats ?? { timeS: s.mission.timeS, accuracy: 0, destroyed: 0 };
      // son telsiz satırları okunabilsin
      setTimeout(() => showResults(ui, stats, replay), 4000);
    }
  }
}

/** "Tekrar oyna": host yeni oda kurar (yeni kod); katılan menüye döner. */
function replay() {
  const wasHost = game?.role === 'host';
  toMenu('');
  if (wasHost) void actions.host();
}

function play(slot: 0 | 1) {
  dbg.state = 'playing';
  dbg.message = '';
  finished = false;
  menu.show(false);
  hud?.dispose();
  dialogue?.dispose();
  hud = new Hud(ui);
  hud.setLevel(ISKELE);
  dialogue = new Dialogue(ui);
  controls.enabled = true;
  void slot;
  canvas.focus();
}

function unlockAudio() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    sound ??= new Sound(audio);
    sound.volume = menu.settings.volume;
  } catch { /* ses yok: oyun sessiz sürer */ }
}

function toMenu(message: string) {
  game?.stop();
  game = null;
  room = null;
  hud?.dispose(); hud = null;
  dialogue?.dispose(); dialogue = null;
  for (const id of ['briefing', 'results']) document.getElementById(id)?.remove();
  controls.enabled = true;
  controls.extraButtons = 0;
  controls.scriptAim = null;
  dbg.state = 'menu'; dbg.role = ''; dbg.message = message; dbg.players = [];
  menu.netStatus('');
  menu.main(message);
}

function errorText(e: unknown): string {
  return e instanceof NetError ? e.message : ERR_SERVICE;
}

// ── ölçüm ve test kipleri ────────────────────────────────────────────────
// ?debug=1: uçtan uca testler için window.__slDebug
if (params.has('debug')) installTestApi(controls, () => (game && 'sim' in game ? (game as unknown as { sim: GameSim }).sim : null), () => lastView, () => game?.renderer.camera ?? null);
// ?bench=300: tek başına oyun, oyuncunun önüne 300 sandık
const bench = Number(params.get('bench') ?? 0);
// ?debugStep=warehouse: tek başına oyun, depoda başlar; __slFinish() telsize gidip E'ye basar
const debugStep = params.get('debugStep');
if (bench > 0) {
  void beginHost(undefined, (sim) => {
    sim.jumpTo('containers');
    sim.debugSpawnCrates(bench, { x: -28, z: -22 });
  });
} else if (debugStep === 'warehouse') {
  void beginHost(undefined, (sim) => {
    sim.jumpTo('warehouse');
    (window as unknown as { __slFinish?: () => void }).__slFinish = () => {
      const r = ISKELE.triggers.radio.at;
      sim.player(0)!.controller.teleport({ x: r.x, y: 0, z: r.z - 1 });
      controls.extraButtons = Btn.Interact;
    };
  });
}
