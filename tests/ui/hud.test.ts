// @vitest-environment jsdom
import { Hud } from '../../src/ui/hud';
import type { Snapshot, PlayerNetState } from '../../src/sim/gamesim';

const player = (slot: 0 | 1, over: Partial<PlayerNetState> = {}): PlayerNetState => ({
  slot, id: slot + 1, hp: 100, life: 'alive', downedLeft: 30, reviveProgress: 0, weapon: 'rifle', mag: 20, reserve: 80, grenades: 2, reloading: false,
  move: { p: { x: 0, y: 0.9, z: 0 }, vx: 0, vy: 0, vz: 0, stamina: 1, exhausted: false, stance: 'stand', tactical: false, running: false, prevButtons: 0, facing: 0, vaultT: 0, vaultFrom: { x: 0, y: 0, z: 0 }, vaultTo: { x: 0, y: 0, z: 0 }, sinceSprint: 0 },
  ...over,
});
const snap = (players: PlayerNetState[]): Snapshot => ({
  tick: 1, bodies: [], removed: [], players, enemies: [], ackSeq: [0, 0],
  mission: { step: 'containers', checkpoint: 'containers', objective: 'Konteyner sahasını geç', doorProgress: 0, timeS: 75 },
});

describe('Hud', () => {
  it('hud shows partner downed countdown', () => {
    const root = document.createElement('div');
    const hud = new Hud(root);
    hud.update(snap([player(0, { mag: 13 }), player(1, { life: 'downed', downedLeft: 23.4 })]), 0);
    expect(root.querySelector('#hud-partner')!.textContent).toBe('Atmaca yerde — 24 s');
    expect(root.querySelector('#hud-ammo')!.textContent).toBe('13 / 80');
    expect(root.querySelector('#hud-objective')!.textContent).toBe('Konteyner sahasını geç');
    hud.update(snap([player(0), player(1)]), 1);
    expect(root.querySelector('#hud-partner')!.textContent).toBe('Kuzgun ayakta');
  });

  it('shows hp, stamina, grenades and weapon name', () => {
    const root = document.createElement('div');
    const hud = new Hud(root);
    hud.update(snap([player(0, { hp: 42, grenades: 1, weapon: 'pistol', reloading: true, move: { ...player(0).move, stamina: 0.25 } })]), 0);
    expect((root.querySelector('#hud-hp') as HTMLElement).style.width).toBe('42%');
    expect((root.querySelector('#hud-stamina') as HTMLElement).style.width).toBe('25%');
    expect(root.querySelector('#hud-grenades')!.textContent).toBe('El bombası: 1');
    expect(root.querySelector('#hud-weapon')!.textContent).toBe('Tabanca — şarjör değişiyor');
    expect(root.querySelector('#hud-partner')!.textContent).toBe('');
  });
});
