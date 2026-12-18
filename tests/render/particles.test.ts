import * as THREE from 'three';
import { Particles, MAX_CASINGS } from '../../src/render/particles';

describe('Particles', () => {
  it('casings cap at 400', () => {
    const p = new Particles(new THREE.Group(), 'high');
    expect(MAX_CASINGS).toBe(400);
    for (let i = 0; i < 450; i++) p.casing({ x: 0, y: 1.3, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(p.casingCount).toBe(400);
  });

  it('casings fall, bounce and come to rest on the ground', () => {
    const p = new Particles(new THREE.Group(), 'high');
    for (let i = 0; i < 20; i++) p.casing({ x: 0, y: 1.3, z: 0 }, { x: 1, y: 0, z: 0 });
    let bounced = false;
    let prevVy = 0;
    for (let i = 0; i < 60 * 3; i++) {
      p.update(1 / 60);
      const vy = p.casingState(0).v.y;
      if (prevVy < -0.5 && vy > 0) bounced = true;
      prevVy = vy;
    }
    expect(bounced).toBe(true);
    for (let i = 0; i < 20; i++) {
      const c = p.casingState(i);
      expect(c.p.y).toBeGreaterThanOrEqual(0);
      expect(c.p.y).toBeLessThan(0.03);
      expect(Math.hypot(c.v.x, c.v.y, c.v.z)).toBeLessThan(0.05);
      expect(c.p.x).toBeGreaterThan(0.2); // atıldığı yöne savruldu
    }
  });

  it('short-lived effects expire', () => {
    const p = new Particles(new THREE.Group(), 'medium');
    p.sparks({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 });
    p.dust({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
    expect(p.liveCount).toBeGreaterThan(0);
    for (let i = 0; i < 60 * 10; i++) p.update(1 / 60);
    expect(p.liveCount).toBe(0);
  });
});
