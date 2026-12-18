import { FixedLoop } from './core/loop';
import { GameSim, buildLevelStatics, type Snapshot } from './sim/gamesim';
import { PhysicsWorld } from './sim/physics';
import { PlayerController } from './sim/player';
import { HostSession, GuestSession } from './net/session';
import type { Room } from './net/peer';
import type { Transport } from './net/transport';
import { ISKELE } from './level/iskele';
import { Controls } from './ui/controls';
import { Debug2D } from './render/debug2d';

export type Role = 'host' | 'guest';

/** E2E testleri ve hata ayıklama için pencereye açılan durum. */
export interface SlDebug {
  state: 'menu' | 'lobby' | 'playing';
  role: Role | '';
  message: string;
  players: { slot: number; p: { x: number; y: number; z: number } }[];
}

export function debugState(): SlDebug {
  const w = window as unknown as { __sl?: SlDebug };
  w.__sl ??= { state: 'menu', role: '', message: '', players: [] };
  return w.__sl;
}

/** Bir oyun oturumunu (host ya da katılan) döngüye bağlar. */
export interface Game { stop(): void; readonly role: Role }

/** Odayı kuran: simülasyonu yürütür; katılanlar `room` üzerinden gelir. */
export async function startHost(canvas: HTMLCanvasElement, room: Room | null, controls: Controls, onGuest: (joined: boolean) => void, first?: Transport): Promise<Game & { session: HostSession }> {
  const sim = await GameSim.create(ISKELE, (Math.random() * 2 ** 31) | 0);
  sim.addPlayer(0);
  const session = new HostSession(sim, null);
  session.onGuest = onGuest;
  if (first) session.attach(first);
  room?.onGuest((t) => session.attach(t));
  const view = new Debug2D(canvas, ISKELE);
  const dbg = debugState();
  const loop = new FixedLoop(
    () => { session.tick(controls.frame()); },
    () => draw(view, sim.snapshot(true), 0, dbg),
  );
  loop.start();
  const bye = () => { session.close(); room?.close(); };
  addEventListener('pagehide', bye);
  return {
    role: 'host',
    session,
    stop() { loop.stop(); removeEventListener('pagehide', bye); bye(); },
  };
}

/** Katılan: kendi karakterini tahminle yürütür, dünyayı host'tan alır. */
export async function startGuest(canvas: HTMLCanvasElement, t: Transport, controls: Controls, onClosed: (reason: string) => void): Promise<Game> {
  const world = await PhysicsWorld.create();
  buildLevelStatics(world, ISKELE);
  world.step();
  const ctrl = new PlayerController(world, ISKELE.checkpoints.landing[1]);
  const guest = new GuestSession(t, ctrl, { world });
  const view = new Debug2D(canvas, ISKELE);
  const dbg = debugState();
  let loop: FixedLoop | null = null;
  guest.onClosed = (reason) => { loop?.stop(); onClosed(reason); };
  loop = new FixedLoop(
    () => { guest.onFrame(controls.frame()); },
    () => { const v = guest.view(performance.now()); if (v) draw(view, v, 1, dbg); },
  );
  loop.start();
  const bye = () => guest.close();
  addEventListener('pagehide', bye);
  return {
    role: 'guest',
    stop() { loop?.stop(); removeEventListener('pagehide', bye); bye(); },
  };
}

function draw(view: Debug2D, s: Snapshot, slot: 0 | 1, dbg: SlDebug) {
  view.draw(s, slot);
  dbg.players = s.players.map((p) => ({ slot: p.slot, p: { ...p.move.p } }));
}
