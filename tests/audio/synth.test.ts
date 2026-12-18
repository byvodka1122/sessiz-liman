import { Sound, MAX_VOICES_PER_FRAME } from '../../src/audio/synth';
import type { GameEvent, ShotHit } from '../../src/sim/events';
import type { MaterialKind } from '../../src/sim/materials';
import { fakeAudioContext } from './fakeaudio';

const here = { x: 0, y: 1, z: 0 };
const hit = (material: MaterialKind, at = { x: 3, y: 1, z: 0 }, result: ShotHit['result'] = 'stop'): GameEvent => ({
  t: 'hit', hit: { id: 1, point: at, normal: { x: -1, y: 0, z: 0 }, material, result, damage: 30, speedAfter: 0, dir: { x: 1, y: 0, z: 0 } },
});

describe('Sound', () => {
  it('metal hit picks metal voice', () => {
    const s = new Sound(fakeAudioContext().ctx);
    expect(s.plan([hit('metal')], here)[0].voice).toBe('hitMetal');
    expect(s.plan([hit('wood')], here)[0].voice).toBe('hitWood');
    expect(s.plan([hit('concrete')], here)[0].voice).toBe('hitConcrete');
    expect(s.plan([hit('metal', undefined, 'ricochet')], here)[0].voice).toBe('ricochet');
    expect(s.plan([{ t: 'shot', shooter: 5, origin: here, dir: { x: 1, y: 0, z: 0 }, suppressed: true, weapon: 'rifle' }], here)[0].voice).toBe('shotSuppressed');
    expect(s.plan([{ t: 'shot', shooter: 5, origin: here, dir: { x: 1, y: 0, z: 0 }, suppressed: false, weapon: 'rifle' }], here)[0].voice).toBe('shot');
    expect(s.plan([{ t: 'explode', at: here }], here)[0].voice).toBe('explosion');
  });

  it('caps 12 sounds per frame, keeping the loudest', () => {
    const { ctx, counts } = fakeAudioContext();
    const s = new Sound(ctx);
    const events: GameEvent[] = [];
    for (let i = 0; i < 30; i++) events.push(hit('concrete', { x: 40 + i, y: 1, z: 0 }));
    events.push({ t: 'explode', at: { x: 60, y: 0, z: 0 } });
    expect(MAX_VOICES_PER_FRAME).toBe(12);
    const planned = s.plan(events, here);
    expect(planned).toHaveLength(12);
    expect(planned.some((v) => v.voice === 'explosion')).toBe(true); // uzakta da olsa en gürültülü
    s.onEvents(events, here, 0);
    expect(counts.panners).toBe(12); // her ses kendi konumunda
  });

  it('distant sounds are quieter', () => {
    const s = new Sound(fakeAudioContext().ctx);
    const [near] = s.plan([hit('wood', { x: 2, y: 1, z: 0 })], here);
    const [far] = s.plan([hit('wood', { x: 30, y: 1, z: 0 })], here);
    expect(far.gain).toBeLessThan(near.gain);
  });
});
