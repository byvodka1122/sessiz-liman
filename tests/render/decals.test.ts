import * as THREE from 'three';
import { DecalPool } from '../../src/render/decals';
import { MAX_DECALS } from '../../src/config';

const up = { x: 0, y: 1, z: 0 };

describe('DecalPool', () => {
  it('decal pool caps at 500 evicting oldest', () => {
    const pool = new DecalPool(new THREE.Group());
    const ids: number[] = [];
    for (let i = 0; i < 520; i++) ids.push(pool.add({ x: i * 0.1, y: 0, z: 0 }, up, 'concrete'));
    expect(MAX_DECALS).toBe(500);
    expect(pool.count).toBe(500);
    for (let i = 0; i < 20; i++) expect(pool.has(ids[i])).toBe(false);
    expect(pool.has(ids[20])).toBe(true);
    expect(pool.has(ids[519])).toBe(true);
    // en yeni iz gerçekten çizim listesinde: matrisi kendi konumunu taşır
    expect(pool.positionOf(ids[519])!.x).toBeCloseTo(51.9, 3);
  });

  it('decals on a body follow it and vanish when it breaks', () => {
    const pool = new DecalPool(new THREE.Group());
    const body = { id: 7, p: { x: 0, y: 0.5, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
    const d = pool.add({ x: 0.3, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }, 'metal', body);
    pool.follow(7, { x: 2, y: 0.5, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
    expect(pool.positionOf(d)!.x).toBeCloseTo(2.3, 3);
    // 90° döndü: yerel +x → dünya -z
    const s = Math.SQRT1_2;
    pool.follow(7, { x: 2, y: 0.5, z: 0 }, { x: 0, y: s, z: 0, w: s });
    expect(pool.positionOf(d)!.z).toBeCloseTo(-0.3, 3);
    pool.dropBody(7);
    expect(pool.has(d)).toBe(false);
    expect(pool.count).toBe(0);
  });
});
