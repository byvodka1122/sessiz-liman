import { DT, SNAPSHOT_HZ, TICK_HZ } from '../config';
import { GameSim, STATIC_TAGS, buildLevelStatics, type Snapshot, type SnapshotBody } from '../sim/gamesim';
import type { PhysicsWorld, EntityId } from '../sim/physics';
import type { PlayerController } from '../sim/player';
import type { InputFrame } from '../sim/input';
import type { GameEvent } from '../sim/events';
import { Msg, PROTOCOL_VERSION, Reader, decodeEvents, decodeInputs, decodeJson, encodeEvents, encodeInputs, encodeJson, type NetInput } from './protocol';
import { encodeSnapshot, decodeSnapshot } from './snapshot';
import { InterpBuffer } from './interp';
import { Predictor } from './predict';
import { LagComp } from './lagcomp';
import type { Transport } from './transport';

export { buildLevelStatics };

const FULL_EVERY_MS = 5000;
const SNAP_EVERY = Math.round(TICK_HZ / SNAPSHOT_HZ);
const INPUT_REDUNDANCY = 8;
const MAX_WAIT_TICKS = 3;

const withType = (type: number, body: ArrayBuffer): ArrayBuffer => {
  const out = new Uint8Array(body.byteLength + 1);
  out[0] = type;
  out.set(new Uint8Array(body), 1);
  return out.buffer;
};
const body = (data: ArrayBuffer) => data.slice(1);

export interface Welcome { version: number; slot: 1; level: string }

// ── host ───────────────────────────────────────────────────────────────────
export interface HostOptions { now?: () => number; lagCompensation?: boolean }

/**
 * Odayı kuranın oturumu: simülasyonu yürütür, katılanın girdilerini sırayla uygular,
 * olayları güvenilir, anlık görüntüleri güvenilmez kanaldan yollar.
 */
export class HostSession {
  private guest = false;
  private queue: NetInput[] = [];
  private lastSeq = 0;
  private waited = 0;
  private viewTick = 0;
  private evSeq = 0;
  private lastFullMs = -Infinity;
  private readonly lag = new LagComp();
  private readonly now: () => number;
  private listeners: ((e: GameEvent[]) => void)[] = [];
  /** katılan bağlandı / ayrıldı */
  onGuest: (joined: boolean) => void = () => {};

  private t: Transport | null = null;

  /** `t` null olabilir: oda kurulur, katılan sonra `attach` ile bağlanır. */
  constructor(readonly sim: GameSim, t: Transport | null, opts: HostOptions = {}) {
    this.now = opts.now ?? (() => performance.now());
    if (opts.lagCompensation !== false) {
      sim.lagHit = (slot, s) => (slot === 1 ? this.lag.rewind(this.viewTick, () => this.lag.raycast(s.origin, s.dir, 300)) : null);
    }
    if (t) this.attach(t);
  }

  get guestConnected(): boolean { return this.guest; }

  /**
   * Yeni bir bağlantı. Oda boşsa katılan olur (eski bağlantı kapatılır);
   * biri zaten bağlıysa yeni gelen 'Oda dolu.' ile reddedilir.
   */
  attach(t: Transport): void {
    if (this.guest && this.t) {
      t.send('reliable', encodeJson(Msg.Bye, { reason: 'full' }));
      t.close();
      return;
    }
    const old = this.t;
    this.t = t;
    if (old) old.close();
    t.onMessage((_ch, data) => { if (this.t === t) this.receive(data); });
    t.onClose(() => { if (this.t === t) { this.leave(); this.t = null; } });
  }

  onLocalEvents(cb: (e: GameEvent[]) => void): void { this.listeners.push(cb); }

  private receive(data: ArrayBuffer) {
    const r = new Reader(data);
    const type = r.u8r();
    if (type === Msg.Hello) {
      const hello = decodeJson<{ version: number }>(r);
      if (hello.version !== PROTOCOL_VERSION) { this.t?.send('reliable', encodeJson(Msg.Bye, { reason: 'version' })); return; }
      this.join();
    } else if (type === Msg.Input && this.guest) {
      for (const ni of decodeInputs(r)) {
        if (ni.f.seq <= this.lastSeq || this.queue.some((q) => q.f.seq === ni.f.seq)) continue;
        this.queue.push(ni);
      }
      this.queue.sort((a, b) => a.f.seq - b.f.seq);
      if (this.queue.length > 30) this.queue.splice(0, this.queue.length - 30);
    } else if (type === Msg.Bye) {
      this.leave();
    }
  }

  private join() {
    if (!this.sim.player(1)) this.sim.addPlayer(1);
    this.guest = true;
    this.queue = []; this.lastSeq = 0; this.waited = 0;
    const w: Welcome = { version: PROTOCOL_VERSION, slot: 1, level: this.sim.level.name };
    this.t?.send('reliable', encodeJson(Msg.Welcome, w));
    this.sendFull();
    this.onGuest(true);
  }

  private leave() {
    if (!this.guest) return;
    this.guest = false;
    this.sim.removePlayer(1);
    this.onGuest(false);
  }

  /** Katılanın sıradaki girdisi: sıra numarası sırasıyla; eksik kare kısa süre beklenir. */
  private nextGuestInput(): NetInput | null {
    if (!this.queue.length) return null;
    const next = this.queue[0];
    if (this.lastSeq === 0 || next.f.seq === this.lastSeq + 1 || this.waited >= MAX_WAIT_TICKS) {
      this.queue.shift();
      this.lastSeq = next.f.seq;
      this.waited = 0;
      return next;
    }
    this.waited++;
    return null;
  }

  /** Bir simülasyon adımı (1/60 s). Yerel (host) oyuncunun girdisi verilebilir. */
  tick(local: InputFrame | null): GameEvent[] {
    const sim = this.sim;
    if (local && sim.player(0)) sim.input(0, local);
    if (this.guest && sim.player(1)) {
      const ni = this.nextGuestInput();
      if (ni) { sim.input(1, ni.f); this.viewTick = ni.viewTick; }
    }
    sim.tick();
    this.lag.record(sim.tickNo, sim.enemies.filter((e) => e.alive).map((e) => ({ id: e.id, p: e.controller.position(), low: e.controller.stance === 'crouch' || e.controller.stance === 'slide' })));
    const ev = sim.drainEvents();
    for (const cb of this.listeners) cb(ev);
    if (this.guest && ev.length) this.t?.send('reliable', encodeEvents(++this.evSeq, ev));
    if (sim.tickNo % SNAP_EVERY === 0) this.sendSnap();
    if (this.guest && this.now() - this.lastFullMs >= FULL_EVERY_MS) this.sendFull();
    return ev;
  }

  private sendSnap() {
    // katılan yokken de çağrılır: silinen gövde listesi birikmesin
    const s = this.sim.snapshot(false);
    const t = this.t;
    if (!this.guest || !t) return;
    const added = s.bodies.filter((b) => b.shape);
    if (added.length || s.removed.length) {
      t.send('reliable', withType(Msg.Struct, encodeSnapshot({ ...s, bodies: added, players: [], enemies: [] })));
    }
    const poses: SnapshotBody[] = s.bodies.map((b) => ({ id: b.id, p: b.p, q: b.q }));
    t.send('unreliable', withType(Msg.Snap, encodeSnapshot({ ...s, bodies: poses, removed: [] })));
  }

  private sendFull() {
    this.lastFullMs = this.now();
    this.t?.send('reliable', withType(Msg.Full, encodeSnapshot(this.sim.snapshot(true))));
  }

  close(): void {
    const t = this.t;
    if (!t) return;
    t.send('reliable', encodeJson(Msg.Bye, { reason: 'closed' }));
    t.close();
  }
}

// ── katılan ────────────────────────────────────────────────────────────────
export interface GuestOptions { world?: PhysicsWorld; now?: () => number; slot?: 0 | 1 }

interface Mirrored { b: SnapshotBody; local?: EntityId }

/** Çarpışma için katılanın dünyasına kopyalanan gövdeler (parçalar, bez bebekler hariç). */
const COLLIDE_TAGS = new Set(['barrel', 'barrelRed', 'crate', 'fence', 'waterBarrier', 'concreteBarrier', 'container', 'glassPane', 'pallet', 'door']);

/**
 * Katılanın oturumu: girdileri yedekli yollar, kendi karakterini tahminle yürütür,
 * dünyayı host'tan gelen görüntülerle 100 ms geriden gösterir.
 */
export class GuestSession {
  readonly slot: 0 | 1;
  private joined = false;
  private closed = false;
  private mirror = new Map<EntityId, Mirrored>();
  private readonly interp = new InterpBuffer();
  readonly predictor: Predictor;
  private recent: NetInput[] = [];
  private latest: Snapshot | null = null;
  private lastSnapTick = -1;
  private lastEvSeq = 0;
  private inbox: GameEvent[] = [];
  private viewTick = 0;
  private readonly now: () => number;
  private readonly world?: PhysicsWorld;
  welcome: Welcome | null = null;
  onClosed: (reason: string) => void = () => {};

  constructor(private t: Transport, ctrl: PlayerController, opts: GuestOptions = {}) {
    this.slot = opts.slot ?? 1;
    this.now = opts.now ?? (() => performance.now());
    this.world = opts.world;
    this.predictor = new Predictor(ctrl);
    t.onMessage((_ch, data) => this.receive(data));
    t.onClose(() => this.end('Oda kapandı.'));
    t.send('reliable', encodeJson(Msg.Hello, { version: PROTOCOL_VERSION }));
  }

  get connected(): boolean { return this.joined && !this.closed; }

  /** Her yerel karede (60 Hz): girdiyi uygula ve yolla. */
  onFrame(f: InputFrame): void {
    if (this.closed) return;
    this.world?.step(); // yeni kopyalanan gövdeler sorgularda görünsün
    this.predictor.local(f, DT);
    this.recent.push({ f, viewTick: this.viewTick });
    if (this.recent.length > INPUT_REDUNDANCY) this.recent.shift();
    this.t.send('unreliable', encodeInputs(this.recent));
  }

  /** Ekranda gösterilecek dünya (kendi karakteri tahminle). */
  view(nowMs: number): Snapshot | null {
    const v = this.interp.sample(nowMs);
    if (!v) return null;
    this.viewTick = v.tick;
    const ctrl = this.predictor.ctrl;
    const players = v.players.map((p) => (p.slot === this.slot ? { ...p, move: { ...ctrl.state(), p: this.predictor.renderPosition() } } : p));
    return { ...v, players };
  }

  /** Gelen olaylar (her biri bir kez, sırayla). */
  events(): GameEvent[] {
    const e = this.inbox;
    this.inbox = [];
    return e;
  }

  private receive(data: ArrayBuffer) {
    const r = new Reader(data);
    const type = r.u8r();
    switch (type) {
      case Msg.Welcome: this.welcome = decodeJson<Welcome>(r); break;
      case Msg.Full: this.applyFull(decodeSnapshot(body(data))); break;
      case Msg.Struct: if (this.joined) this.applyStruct(decodeSnapshot(body(data))); break;
      case Msg.Snap: if (this.joined) this.applySnap(decodeSnapshot(body(data))); break;
      case Msg.Events: {
        const { seq, events } = decodeEvents(r);
        if (seq <= this.lastEvSeq) break;
        this.lastEvSeq = seq;
        if (this.joined) this.inbox.push(...events);
        break;
      }
      case Msg.Bye: {
        let reason = '';
        try { reason = decodeJson<{ reason?: string }>(r).reason ?? ''; } catch { /* boş Bye */ }
        this.end(BYE_TEXT[reason] ?? 'Oda kapandı.');
        break;
      }
    }
  }

  private applyFull(s: Snapshot) {
    const keep = new Set(s.bodies.map((b) => b.id));
    for (const [id, m] of this.mirror) if (!keep.has(id)) this.drop(id, m);
    for (const b of s.bodies) this.upsert(b);
    this.joined = true;
    this.afterSnapshot(s, true);
  }

  private applyStruct(s: Snapshot) {
    for (const id of s.removed) { const m = this.mirror.get(id); if (m) this.drop(id, m); }
    for (const b of s.bodies) this.upsert(b);
  }

  private applySnap(s: Snapshot) {
    if (s.tick <= this.lastSnapTick) return; // eski görüntü
    for (const b of s.bodies) {
      const m = this.mirror.get(b.id);
      if (!m) continue; // şekli henüz gelmedi (Struct yolda)
      m.b = { ...m.b, p: b.p, q: b.q };
      this.moveLocal(m);
    }
    this.afterSnapshot(s, false);
  }

  private afterSnapshot(s: Snapshot, full: boolean) {
    if (s.tick < this.lastSnapTick && !full) return;
    this.lastSnapTick = Math.max(this.lastSnapTick, s.tick);
    this.latest = s;
    const me = s.players.find((p) => p.slot === this.slot);
    if (me) this.predictor.reconcile(me.move, s.ackSeq[this.slot]);
    const complete: Snapshot = { ...s, bodies: [...this.mirror.values()].map((m) => m.b), removed: [] };
    if (full) this.interp.clear();
    this.interp.push(complete, this.now());
  }

  private upsert(b: SnapshotBody) {
    const m = this.mirror.get(b.id);
    if (m) { m.b = { ...m.b, ...b }; this.moveLocal(m); return; }
    const n: Mirrored = { b: { ...b } };
    if (this.world && b.shape && b.kind && COLLIDE_TAGS.has(b.kind) && !STATIC_TAGS.has(b.kind)) {
      n.local = this.world.add({ shape: b.shape, position: b.p, rotation: b.q, material: b.material ?? 'wood', dynamic: false, kinematic: true, tag: b.kind });
    }
    this.mirror.set(b.id, n);
  }

  private moveLocal(m: Mirrored) {
    if (m.local === undefined || !this.world) return;
    const body = this.world.body(m.local);
    body.setTranslation(m.b.p, true);
    body.setRotation(m.b.q, true);
  }

  private drop(id: EntityId, m: Mirrored) {
    if (m.local !== undefined && this.world?.has(m.local)) this.world.remove(m.local);
    this.mirror.delete(id);
  }

  private end(reason: string) {
    if (this.closed) return;
    this.closed = true;
    this.onClosed(reason);
  }

  close(): void {
    this.closed = true;
    this.t.send('reliable', encodeJson(Msg.Bye, { reason: 'left' }));
    this.t.close();
  }
}

const BYE_TEXT: Record<string, string> = {
  full: 'Oda dolu.',
  version: 'Oyun sürümleri farklı. İkiniz de sayfayı yenileyin.',
  closed: 'Oda kapandı.',
};

export { encodeInputs };
