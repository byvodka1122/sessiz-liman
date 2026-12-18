import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import { JOIN_TIMEOUT_MS, PEER_ID_PREFIX, PEER_SERVER } from '../config';
import { makeRoomCode } from './roomcode';
import type { Channel, Transport } from './transport';

export { makeRoomCode };

export const ERR_NOT_FOUND = 'Oda bulunamadı. Kodu kontrol et.';
export const ERR_P2P = 'Bağlantı kurulamadı. Ağın bu tür bağlantıları engelliyor olabilir; başka bir ağ dene.';
export const ERR_SERVICE = 'Bağlantı servisine ulaşılamıyor. Biraz sonra tekrar dene.';
export const ERR_CLOSED = 'Oda kapandı.';

/** Türkçe, oyuncuya gösterilecek bağlantı hatası. */
export class NetError extends Error {}

function peerOptions(): PeerOptions {
  if (!PEER_SERVER) return { debug: 0 };
  const { host, port, path, secure } = PEER_SERVER;
  // yerel sunucuda dış STUN'a gerek yok (ve çoğu zaman ulaşılamaz)
  return { host, port, path, secure, debug: 0, config: { iceServers: [] } };
}

const LABEL_R = 'r';
const LABEL_U = 'u';

/** İki DataConnection'ı (güvenilir + güvenilmez) tek bir Transport olarak sunar. */
class PeerTransport implements Transport {
  private msg: ((ch: Channel, d: ArrayBuffer) => void)[] = [];
  private closeCbs: (() => void)[] = [];
  private closed = false;
  /** Dinleyici bağlanana kadar gelen mesajlar (host brifingdeyken katılanın Hello'su kaybolmasın). */
  private early: [Channel, ArrayBuffer][] = [];

  constructor(private r: DataConnection, private u: DataConnection) {
    const recv = (ch: Channel) => (d: unknown) => {
      const buf = toArrayBuffer(d);
      if (!buf) return;
      if (!this.msg.length) { if (ch === 'reliable' || this.early.length < 64) this.early.push([ch, buf]); return; }
      for (const cb of this.msg) cb(ch, buf);
    };
    r.on('data', recv('reliable'));
    u.on('data', recv('unreliable'));
    for (const c of [r, u]) {
      c.on('close', () => this.finish());
      c.on('error', () => this.finish());
      // RTCPeerConnection kopunca (sekme kapandı, ağ gitti) kanal 'close' vermeyebilir
      c.peerConnection?.addEventListener('connectionstatechange', () => {
        const s = c.peerConnection?.connectionState;
        if (s === 'failed' || s === 'closed' || s === 'disconnected') this.finish();
      });
    }
  }

  send(ch: Channel, data: ArrayBuffer): void {
    if (this.closed) return;
    const c = ch === 'reliable' ? this.r : this.u;
    if (!c.open) return;
    try { c.send(data); } catch { /* kanal kapanıyor */ }
  }
  onMessage(cb: (ch: Channel, d: ArrayBuffer) => void): void {
    this.msg.push(cb);
    const early = this.early;
    this.early = [];
    for (const [ch, d] of early) cb(ch, d);
  }
  onClose(cb: () => void): void {
    if (this.closed) { queueMicrotask(cb); return; }
    this.closeCbs.push(cb);
  }
  close(): void {
    if (this.closed) return;
    // son mesajlar (Bye) gidebilsin diye kanallar biraz sonra kapatılır
    setTimeout(() => { this.r.close(); this.u.close(); }, 100);
    this.finish();
  }
  private finish() {
    if (this.closed) return;
    this.closed = true;
    for (const cb of this.closeCbs) cb();
  }
}

function toArrayBuffer(d: unknown): ArrayBuffer | null {
  if (d instanceof ArrayBuffer) return d;
  if (ArrayBuffer.isView(d)) return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer;
  return null;
}

function serviceError(type: string): boolean {
  return type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed' || type === 'browser-incompatible';
}

export interface Room {
  code: string;
  onGuest(cb: (t: Transport) => void): void;
  close(): void;
}

/** Oda kurar: `sessizliman-<kod>` kimliğiyle bağlantı sunucusuna kaydolur. */
export async function hostRoom(): Promise<Room> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeRoomCode();
    const peer = new Peer(PEER_ID_PREFIX + code, peerOptions());
    const ok = await new Promise<boolean | NetError>((resolve) => {
      const timer = setTimeout(() => resolve(new NetError(ERR_SERVICE)), JOIN_TIMEOUT_MS);
      peer.once('open', () => { clearTimeout(timer); resolve(true); });
      peer.once('error', (e) => {
        clearTimeout(timer);
        resolve(e.type === 'unavailable-id' ? false : new NetError(ERR_SERVICE));
      });
    });
    if (ok instanceof NetError) { peer.destroy(); throw ok; }
    if (!ok) { peer.destroy(); continue; } // kod dolu, başka kod dene
    return openRoom(peer, code);
  }
  throw new NetError(ERR_SERVICE);
}

function openRoom(peer: Peer, code: string): Room {
  let listener: (t: Transport) => void = () => {};
  const pending = new Map<string, { r?: DataConnection; u?: DataConnection }>();
  let destroyed = false;
  peer.on('connection', (conn) => {
    const slot = pending.get(conn.peer) ?? {};
    pending.set(conn.peer, slot);
    if (conn.label === LABEL_R) slot.r = conn; else if (conn.label === LABEL_U) slot.u = conn; else { conn.close(); return; }
    conn.on('open', () => {
      if (slot.r?.open && slot.u?.open) {
        pending.delete(conn.peer);
        listener(new PeerTransport(slot.r, slot.u));
      }
    });
  });
  // bağlantı sunucusundan kopulursa kodu korumak için yeniden bağlan
  peer.on('disconnected', () => { if (!destroyed) setTimeout(() => { if (!destroyed && peer.disconnected) peer.reconnect(); }, 1000); });
  peer.on('error', () => { /* tek tek bağlantı hataları oturumu düşürmez */ });
  return {
    code,
    onGuest(cb) { listener = cb; },
    close() { destroyed = true; setTimeout(() => peer.destroy(), 200); },
  };
}

/** Koda göre odaya katılır. 10 s içinde bağlanamazsa anlaşılır bir hatayla reddedilir. */
export function joinRoom(code: string, timeoutMs = JOIN_TIMEOUT_MS): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(peerOptions());
    let done = false;
    let signalled = false;
    const fail = (msg: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      peer.destroy();
      reject(new NetError(msg));
    };
    const timer = setTimeout(() => fail(signalled ? ERR_P2P : ERR_SERVICE), timeoutMs);
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') fail(ERR_NOT_FOUND);
      else if (serviceError(e.type)) fail(signalled ? ERR_P2P : ERR_SERVICE);
      else if (e.type === 'webrtc') fail(ERR_P2P);
    });
    peer.on('open', () => {
      signalled = true;
      const target = PEER_ID_PREFIX + code;
      const r = peer.connect(target, { label: LABEL_R, reliable: true, serialization: 'raw' });
      const u = peer.connect(target, { label: LABEL_U, reliable: false, serialization: 'raw' });
      const check = () => {
        if (done || !r.open || !u.open) return;
        done = true;
        clearTimeout(timer);
        const t = new PeerTransport(r, u);
        // sinyal sunucusuna artık gerek yok; açık veri kanalları kalır
        t.onClose(() => setTimeout(() => peer.destroy(), 200));
        resolve(t);
      };
      r.on('open', check);
      u.on('open', check);
    });
  });
}
