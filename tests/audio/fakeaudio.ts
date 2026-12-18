/** Testler için en küçük sahte AudioContext: düğümleri sayar, ses çıkarmaz. */
export function fakeAudioContext() {
  const counts = { started: 0, panners: 0 };
  const param = () => ({ value: 0, setValueAtTime() { return this; }, linearRampToValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; }, setTargetAtTime() { return this; }, cancelScheduledValues() { return this; } });
  const node = (extra: Record<string, unknown> = {}): Record<string, unknown> => {
    const base: Record<string, unknown> = { connect: (n: unknown) => n, disconnect() {}, start() { counts.started++; }, stop() {}, onended: null, ...extra };
    return new Proxy(base, { get(t, k: string) { if (!(k in t)) t[k] = param(); return t[k]; }, set(t, k: string, v) { t[k] = v; return true; } });
  };
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    state: 'running',
    destination: node(),
    listener: node({ setPosition() {}, setOrientation() {} }),
    createGain: () => node(),
    createOscillator: () => node({ type: 'sine' }),
    createBufferSource: () => node({ buffer: null, loop: false }),
    createBiquadFilter: () => node({ type: 'lowpass' }),
    createDynamicsCompressor: () => node(),
    createPanner: () => { counts.panners++; return node({ panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1, maxDistance: 100, rolloffFactor: 1, setPosition() {} }); },
    createBuffer: (_c: number, n: number) => { const d = new Float32Array(n); return { length: n, getChannelData: () => d }; },
    resume: async () => {},
  };
  return { ctx: ctx as unknown as AudioContext, counts };
}
