import type { GameEvent } from '../sim/events';
import type { MaterialKind } from '../sim/materials';
import type { Vec3 } from '../sim/physics';

/** Bir karede en fazla bu kadar ses çalınır; en gürültülüler seçilir. */
export const MAX_VOICES_PER_FRAME = 12;

export type Voice =
  | 'shot' | 'shotSuppressed' | 'ricochet'
  | 'hitMetal' | 'hitWood' | 'hitConcrete' | 'hitPlastic' | 'hitGlass' | 'hitFlesh'
  | 'break' | 'glass' | 'water' | 'explosion' | 'mag' | 'ignite' | 'grenade' | 'door';

/** Kaynakta (1 m'de) göreli gürlük; önceliklendirme ve karışım için. */
const LOUD: Record<Voice, number> = {
  explosion: 4, shot: 1.6, shotSuppressed: 0.45, ricochet: 0.6, hitMetal: 0.55, hitWood: 0.45, hitConcrete: 0.45,
  hitPlastic: 0.4, hitGlass: 0.5, hitFlesh: 0.25, break: 0.9, glass: 1, water: 0.5, mag: 0.3, ignite: 0.8, grenade: 0.3, door: 0.7,
};

const HIT_VOICE: Record<MaterialKind, Voice> = {
  metal: 'hitMetal', wood: 'hitWood', concrete: 'hitConcrete', plastic: 'hitPlastic', glass: 'hitGlass', flesh: 'hitFlesh',
};

const REF_DIST = 2;
const ROLLOFF = 1;

export interface PlannedVoice { voice: Voice; at: Vec3; gain: number }

const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** PannerNode 'inverse' modeliyle aynı azalma. */
const atten = (d: number) => REF_DIST / (REF_DIST + ROLLOFF * (Math.max(d, REF_DIST) - REF_DIST));

/**
 * Sentezlenmiş, konumsal sesler (ses dosyası yok). Olaylardan sesleri seçer,
 * her birini kendi PannerNode'unda çalar; mesafeyle azalır.
 */
export class Sound {
  private master: GainNode;
  private noise: AudioBuffer;
  private _volume = 0.8;

  constructor(private ctx: AudioContext) {
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this._volume;
    this.master.connect(comp);
    const n = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) >>> 0; d[i] = (seed / 2 ** 32) * 2 - 1; }
  }

  get volume(): number { return this._volume; }
  set volume(v: number) { this._volume = Math.max(0, Math.min(1, v)); this.master.gain.value = this._volume; }

  /** Olaylardan çalınacak sesler: en gürültülü 12 tanesi (dinleyiciye göre). */
  plan(events: GameEvent[], listener: Vec3): PlannedVoice[] {
    const out: PlannedVoice[] = [];
    const add = (voice: Voice, at: Vec3) => out.push({ voice, at, gain: LOUD[voice] * atten(dist(at, listener)) });
    for (const e of events) {
      switch (e.t) {
        case 'shot': add(e.suppressed ? 'shotSuppressed' : 'shot', e.origin); break;
        case 'hit': add(e.hit.result === 'ricochet' ? 'ricochet' : HIT_VOICE[e.hit.material], e.hit.point); break;
        case 'break': add(e.kind === 'glassPane' ? 'glass' : e.kind === 'waterBarrier' ? 'water' : 'break', e.pieces[0]?.p ?? listener); break;
        case 'explode': add('explosion', e.at); break;
        case 'leak': add('water', e.at); break;
        case 'magDrop': add('mag', e.at); break;
        case 'grenade': add('grenade', e.from); break;
        case 'ignite': break; // konumu olayda yok: patlama/sızıntı sesleri yeter
        case 'door': if (e.open) add('door', listener); break;
      }
    }
    out.sort((a, b) => b.gain - a.gain);
    return out.slice(0, MAX_VOICES_PER_FRAME);
  }

  /** Bu karenin olaylarını çal. `facing`: dinleyicinin baktığı yön (radyan, +z ileri). */
  onEvents(events: GameEvent[], listener: Vec3, facing: number): void {
    if (!events.length) return;
    const voices = this.plan(events, listener);
    if (!voices.length) return;
    this.placeListener(listener, facing);
    for (const v of voices) this.play(v);
  }

  private placeListener(p: Vec3, facing: number) {
    const L = this.ctx.listener;
    const fx = Math.sin(facing), fz = Math.cos(facing);
    if (L.positionX) {
      L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
      L.forwardX.value = fx; L.forwardY.value = 0; L.forwardZ.value = fz;
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(p.x, p.y, p.z);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  private play(v: PlannedVoice) {
    const ctx = this.ctx;
    const pan = ctx.createPanner();
    pan.panningModel = 'equalpower';
    pan.distanceModel = 'inverse';
    pan.refDistance = REF_DIST;
    pan.rolloffFactor = ROLLOFF;
    pan.maxDistance = 120;
    if (pan.positionX) { pan.positionX.value = v.at.x; pan.positionY.value = v.at.y; pan.positionZ.value = v.at.z; } else pan.setPosition(v.at.x, v.at.y, v.at.z);
    const out = ctx.createGain();
    out.gain.value = LOUD[v.voice];
    out.connect(pan);
    pan.connect(this.master);
    const t = ctx.currentTime + 0.005;
    const r = Math.random;
    switch (v.voice) {
      case 'shot':
        this.noiseHit(out, t, 'lowpass', 3200, 0.7, 0.22, 1);
        this.tone(out, t, 'sine', 70, 40, 0.18, 0.9);
        this.noiseHit(out, t + 0.03, 'bandpass', 900, 0.8, 0.45, 0.18); // yankı kuyruğu
        break;
      case 'shotSuppressed':
        this.noiseHit(out, t, 'bandpass', 1500, 1.2, 0.07, 0.9);
        this.tone(out, t, 'square', 1800, 1200, 0.02, 0.15); // mekanizma
        break;
      case 'ricochet':
        this.tone(out, t, 'sine', 3200 + r() * 800, 700, 0.35, 0.35);
        this.noiseHit(out, t, 'highpass', 2500, 0.7, 0.05, 0.5);
        break;
      case 'hitMetal':
        for (const f of [2100, 3370, 5210]) this.tone(out, t, 'sine', f * (0.95 + r() * 0.1), f, 0.45, 0.22);
        this.noiseHit(out, t, 'highpass', 3000, 0.7, 0.02, 0.6);
        break;
      case 'hitWood':
        this.noiseHit(out, t, 'bandpass', 650, 2, 0.08, 1);
        this.tone(out, t, 'sine', 230, 180, 0.06, 0.5);
        break;
      case 'hitConcrete':
        this.noiseHit(out, t, 'highpass', 1500, 0.7, 0.05, 1);
        break;
      case 'hitPlastic':
        this.noiseHit(out, t, 'bandpass', 900, 3, 0.07, 0.8);
        this.tone(out, t, 'triangle', 420, 380, 0.08, 0.35);
        break;
      case 'hitGlass':
      case 'glass':
        for (let i = 0; i < (v.voice === 'glass' ? 9 : 4); i++) this.tone(out, t + r() * (v.voice === 'glass' ? 0.25 : 0.04), 'sine', 3000 + r() * 5000, 3000, 0.15 + r() * 0.3, 0.12);
        this.noiseHit(out, t, 'highpass', 4000, 0.7, v.voice === 'glass' ? 0.35 : 0.05, 0.6);
        break;
      case 'hitFlesh':
        this.noiseHit(out, t, 'lowpass', 400, 0.7, 0.06, 0.8);
        break;
      case 'break':
        this.noiseHit(out, t, 'lowpass', 1200, 0.7, 0.4, 0.9);
        for (let i = 0; i < 6; i++) this.noiseHit(out, t + r() * 0.3, 'bandpass', 500 + r() * 1500, 4, 0.03, 0.5);
        break;
      case 'water':
        this.noiseHit(out, t, 'bandpass', 1100, 0.9, 1.1, 0.5, 0.15);
        break;
      case 'explosion':
        this.noiseHit(out, t, 'lowpass', 900, 0.7, 1.6, 1, 0, 90);
        this.tone(out, t, 'sine', 55, 28, 0.9, 1);
        break;
      case 'mag':
        this.noiseHit(out, t, 'bandpass', 2200, 3, 0.03, 0.6);
        this.noiseHit(out, t + 0.06, 'bandpass', 900, 3, 0.05, 0.7);
        break;
      case 'ignite':
        this.noiseHit(out, t, 'lowpass', 300, 0.7, 0.7, 0.6, 0.25, 2200);
        break;
      case 'grenade':
        this.tone(out, t, 'square', 2600, 2400, 0.015, 0.2);
        break;
      case 'door':
        this.tone(out, t, 'sawtooth', 75, 60, 1.1, 0.25, 0.3);
        this.noiseHit(out, t + 1, 'lowpass', 300, 0.7, 0.3, 0.8);
        break;
    }
  }

  /** Süzülmüş gürültü vuruşu. `freqEnd` verilirse süzgeç kayar; `attack` yükselme süresi. */
  private noiseHit(out: AudioNode, t: number, type: BiquadFilterType, freq: number, q: number, decay: number, gain: number, attack = 0, freqEnd?: number) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + decay);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(attack ? 0.0001 : gain, t);
    if (attack) g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + attack + decay + 0.05);
  }

  private tone(out: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, decay: number, gain: number, attack = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(attack ? 0.0001 : gain, t);
    if (attack) g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }
}
