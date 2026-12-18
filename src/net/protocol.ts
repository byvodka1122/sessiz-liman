import type { InputFrame } from '../sim/input';
import type { GameEvent } from '../sim/events';

export const PROTOCOL_VERSION = 1;

/** Mesajın ilk baytı. */
export const Msg = {
  Hello: 1, // katılan → host (güvenilir)
  Welcome: 2, // host → katılan (güvenilir)
  Full: 3, // host → katılan: tam anlık görüntü (güvenilir)
  Snap: 4, // host → katılan: konumlar (güvenilmez)
  Struct: 5, // host → katılan: yeni/silinen gövdeler (güvenilir)
  Events: 6, // host → katılan (güvenilir)
  Input: 7, // katılan → host: son girdiler (güvenilmez, yedekli)
  Bye: 8,
} as const;

// ── ikili yazıcı / okuyucu ─────────────────────────────────────────────────
export class Writer {
  private buf = new ArrayBuffer(1024);
  private dv = new DataView(this.buf);
  private u8 = new Uint8Array(this.buf);
  private o = 0;
  private need(n: number) {
    if (this.o + n <= this.buf.byteLength) return;
    let cap = this.buf.byteLength * 2;
    while (cap < this.o + n) cap *= 2;
    const nb = new ArrayBuffer(cap);
    new Uint8Array(nb).set(this.u8.subarray(0, this.o));
    this.buf = nb; this.dv = new DataView(nb); this.u8 = new Uint8Array(nb);
  }
  u8w(v: number) { this.need(1); this.dv.setUint8(this.o, v); this.o += 1; return this; }
  u16(v: number) { this.need(2); this.dv.setUint16(this.o, v, true); this.o += 2; return this; }
  i16(v: number) { this.need(2); this.dv.setInt16(this.o, v, true); this.o += 2; return this; }
  u32(v: number) { this.need(4); this.dv.setUint32(this.o, v >>> 0, true); this.o += 4; return this; }
  i32(v: number) { this.need(4); this.dv.setInt32(this.o, v, true); this.o += 4; return this; }
  f32(v: number) { this.need(4); this.dv.setFloat32(this.o, v, true); this.o += 4; return this; }
  f64(v: number) { this.need(8); this.dv.setFloat64(this.o, v, true); this.o += 8; return this; }
  str(s: string) { const b = new TextEncoder().encode(s); this.u32(b.length); this.need(b.length); this.u8.set(b, this.o); this.o += b.length; return this; }
  bytes(b: Uint8Array) { this.u32(b.length); this.need(b.length); this.u8.set(b, this.o); this.o += b.length; return this; }
  done(): ArrayBuffer { return this.buf.slice(0, this.o); }
}

export class Reader {
  private dv: DataView;
  private u8: Uint8Array;
  o = 0;
  constructor(buf: ArrayBuffer) { this.dv = new DataView(buf); this.u8 = new Uint8Array(buf); }
  get left() { return this.dv.byteLength - this.o; }
  u8r() { const v = this.dv.getUint8(this.o); this.o += 1; return v; }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  i16() { const v = this.dv.getInt16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  i32() { const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }
  f64() { const v = this.dv.getFloat64(this.o, true); this.o += 8; return v; }
  str() { const n = this.u32(); const s = new TextDecoder().decode(this.u8.subarray(this.o, this.o + n)); this.o += n; return s; }
  bytes() { const n = this.u32(); const b = this.u8.slice(this.o, this.o + n); this.o += n; return b; }
}

// ── olaylar: JSON (Float32Array korunur) ────────────────────────────────────
const replacer = (_k: string, v: unknown) => (v instanceof Float32Array ? { __f32: Array.from(v) } : v);
const reviver = (_k: string, v: unknown) => (v && typeof v === 'object' && '__f32' in (v as object) ? new Float32Array((v as { __f32: number[] }).__f32) : v);

export function encodeEvents(seq: number, events: GameEvent[]): ArrayBuffer {
  return new Writer().u8w(Msg.Events).u32(seq).str(JSON.stringify(events, replacer)).done();
}
export function decodeEvents(r: Reader): { seq: number; events: GameEvent[] } {
  const seq = r.u32();
  return { seq, events: JSON.parse(r.str(), reviver) as GameEvent[] };
}

export function encodeJson(type: number, obj: unknown): ArrayBuffer {
  return new Writer().u8w(type).str(JSON.stringify(obj, replacer)).done();
}
export function decodeJson<T>(r: Reader): T { return JSON.parse(r.str(), reviver) as T; }

// ── girdiler: son N kare, yedekli ───────────────────────────────────────────
export interface NetInput { f: InputFrame; /** katılanın o an gördüğü sunucu tick'i (kesirli) */ viewTick: number }

export function encodeInputs(frames: NetInput[]): ArrayBuffer {
  const w = new Writer().u8w(Msg.Input).u8w(frames.length);
  for (const { f, viewTick } of frames) {
    w.u32(f.seq).f32(f.moveX).f32(f.moveZ).f32(f.aimX).f32(f.aimZ).f32(f.aimY).u16(f.buttons).u8w(f.tacticalSprint ? 1 : 0).f64(viewTick);
  }
  return w.done();
}
export function decodeInputs(r: Reader): NetInput[] {
  const n = r.u8r();
  const out: NetInput[] = [];
  for (let i = 0; i < n; i++) {
    const seq = r.u32(), moveX = r.f32(), moveZ = r.f32(), aimX = r.f32(), aimZ = r.f32(), aimY = r.f32(), buttons = r.u16(), tacticalSprint = r.u8r() === 1, viewTick = r.f64();
    out.push({ f: { seq, moveX, moveZ, aimX, aimZ, aimY, buttons, tacticalSprint }, viewTick });
  }
  return out;
}
