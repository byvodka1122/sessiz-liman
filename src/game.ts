import { FixedLoop } from './core/loop';
import { GameSim, buildLevelStatics, STATIC_TAGS, type Snapshot } from './sim/gamesim';
import { PhysicsWorld } from './sim/physics';
import { PlayerController } from './sim/player';
import { HostSession, GuestSession } from './net/session';
import type { Room } from './net/peer';
import type { Transport } from './net/transport';
import type { GameEvent } from './sim/events';
import { ISKELE } from './level/iskele';
import type { Controls } from './ui/controls';
import type { Quality } from './ui/settings';
import { Renderer } from './render/scene';

export type Role = 'host' | 'guest';

/** E2E testleri ve hata ayıklama için pencereye açılan durum. */
export interface SlDebug {
  state: 'menu' | 'lobby' | 'playing';
  role: Role | '';
  message: string;
  players: { slot: number; p: { x: number; y: number; z: number } }[];
  /** çizilen hareketli gövde sayısı (sabit yapılar hariç) */
  bodies?: number;
  renderer?: 'webgl' | '';
  /** GPU adı (yazılımsal çizimi ayırt etmek için) */
  gpu?: string;
  /** kayan ortalamalar, ms: bir simülasyon adımı, sahne güncelleme, çizim çağrısı */
  simMs?: number;
  applyMs?: number;
  renderMs?: number;
  drawCalls?: number;
  /** bu oturumda görülen olay sayıları, türe göre */
  events?: Record<string, number>;
  /** ölçüm: true iken sahne güncellenir ama GPU'ya çizim gönderilmez */
  skipRender?: boolean;
}

const avg = (prev: number | undefined, x: number) => (prev === undefined ? x : prev * 0.95 + x * 0.05);

export function debugState(): SlDebug {
  const w = window as unknown as { __sl?: SlDebug };
  w.__sl ??= { state: 'menu', role: '', message: '', players: [] };
  return w.__sl;
}

/** Bir oyun oturumu (host ya da katılan). */
export interface Game { stop(): void; readonly role: Role; readonly renderer: Renderer }

export interface StartOptions {
  canvas: HTMLCanvasElement;
  controls: Controls;
  quality: Quality;
  /** her çizim karesinde: arayüz, ses, telsiz için görünüm ve bu karenin olayları */
  onFrame?: (s: Snapshot, events: GameEvent[], slot: 0 | 1) => void;
}

/** Görüntü ile kontrol arasındaki ortak kare işi. */
class View {
  readonly renderer: Renderer;
  private dbg = debugState();
  constructor(private o: StartOptions, private slot: 0 | 1) {
    this.renderer = new Renderer(o.canvas, o.quality);
    this.renderer.loadLevel(ISKELE);
    o.controls.aimResolver = (cx, cy) => {
      const me = this.me;
      const at = this.renderer.screenToWorld(cx, cy, me ? me.y + 1.0 : 1); // me: ayak; bel hizasındaki düzlem
      if (!at) return null;
      const h = this.renderer.pickHeight(cx, cy);
      return h === null ? at : { ...at, aimY: h };
    };
    this.dbg.renderer = 'webgl';
    this.dbg.gpu = this.renderer.gpuName();
  }
  private me: { x: number; y: number; z: number } | null = null;
  draw(s: Snapshot, events: GameEvent[]) {
    const pl = s.players.find((p) => p.slot === this.slot);
    this.me = pl ? pl.move.p : null;
    if (this.me) this.o.controls.resolveAim(this.me);
    const t0 = performance.now();
    this.renderer.onEvents(events);
    this.renderer.apply(s, this.slot, this.o.controls.aimPoint ?? this.me ?? { x: 0, y: 0, z: 0 }, this.o.controls.aiming);
    const t1 = performance.now();
    if (!this.dbg.skipRender) this.renderer.render();
    this.o.onFrame?.(s, events, this.slot);
    const ev = (this.dbg.events ??= {});
    for (const e of events) ev[e.t] = (ev[e.t] ?? 0) + 1;
    const t2 = performance.now();
    this.dbg.applyMs = avg(this.dbg.applyMs, t1 - t0);
    this.dbg.renderMs = avg(this.dbg.renderMs, t2 - t1);
    this.dbg.drawCalls = this.renderer.gl.info.render.calls;
    this.dbg.players = s.players.map((p) => ({ slot: p.slot, p: { ...p.move.p } }));
    let n = 0;
    for (const b of s.bodies) if (!STATIC_TAGS.has(b.kind ?? '') && b.kind !== 'door') n++;
    this.dbg.bodies = n;
  }
  dispose() { this.o.controls.aimResolver = null; this.renderer.dispose(); }
}

/** Odayı kuran: simülasyonu yürütür; katılanlar `room` üzerinden gelir. */
export async function startHost(o: StartOptions, room: Room | null, onGuest: (joined: boolean) => void, first?: Transport, setup?: (sim: GameSim) => void): Promise<Game & { session: HostSession; sim: GameSim }> {
  const sim = await GameSim.create(ISKELE, (Math.random() * 2 ** 31) | 0);
  sim.addPlayer(0);
  setup?.(sim);
  const session = new HostSession(sim, null);
  session.onGuest = onGuest;
  if (first) session.attach(first);
  room?.onGuest((t) => session.attach(t));
  const view = new View(o, 0);
  const dbg = debugState();
  let pending: GameEvent[] = [];
  const loop = new FixedLoop(
    () => { const a = performance.now(); pending.push(...session.tick(o.controls.frame())); dbg.simMs = avg(dbg.simMs, performance.now() - a); },
    () => { view.draw(sim.snapshot(true), pending); pending = []; },
  );
  loop.start();
  const bye = () => { session.close(); room?.close(); };
  addEventListener('pagehide', bye);
  return {
    role: 'host', session, sim, renderer: view.renderer,
    stop() { loop.stop(); removeEventListener('pagehide', bye); bye(); view.dispose(); },
  };
}

/** Katılan: kendi karakterini tahminle yürütür, dünyayı host'tan alır. */
export async function startGuest(o: StartOptions, t: Transport, onClosed: (reason: string) => void): Promise<Game> {
  const world = await PhysicsWorld.create();
  buildLevelStatics(world, ISKELE);
  world.step();
  const ctrl = new PlayerController(world, ISKELE.checkpoints.landing[1]);
  const guest = new GuestSession(t, ctrl, { world });
  const view = new View(o, 1);
  const dbg = debugState();
  let loop: FixedLoop | null = null;
  guest.onClosed = (reason) => { loop?.stop(); onClosed(reason); };
  loop = new FixedLoop(
    () => { const a = performance.now(); guest.onFrame(o.controls.frame()); dbg.simMs = avg(dbg.simMs, performance.now() - a); },
    () => { const v = guest.view(performance.now()); if (v) view.draw(v, guest.events()); },
  );
  loop.start();
  const bye = () => guest.close();
  addEventListener('pagehide', bye);
  return {
    role: 'guest', renderer: view.renderer,
    stop() { loop?.stop(); removeEventListener('pagehide', bye); bye(); view.dispose(); },
  };
}
