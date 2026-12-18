import * as THREE from 'three';
import { MAX_DECALS } from '../config';
import type { MaterialKind } from '../sim/materials';
import type { EntityId, Quat, Vec3 } from '../sim/physics';
import { decalTexture } from './textures';

/** Malzemeye göre iz rengi ve boyutu (m). */
const LOOK: Record<MaterialKind, { color: number; size: number }> = {
  concrete: { color: 0x3a3836, size: 0.14 },
  metal: { color: 0x9aa3a8, size: 0.09 },
  wood: { color: 0x2a1a0e, size: 0.11 },
  plastic: { color: 0x1a1a1a, size: 0.1 },
  glass: { color: 0xd8e6ee, size: 0.22 },
  flesh: { color: 0x6a0b08, size: 0.08 },
};

interface Slot { serial: number; alive: boolean; body: EntityId; lp: THREE.Vector3; ln: THREE.Vector3; wp: THREE.Vector3; size: number }

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _n = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);

/**
 * Mermi izleri: tek bir InstancedMesh, en fazla 500 iz; dolunca en eskisi silinir.
 * Bir gövdeye yapışan izler gövdeyle hareket eder, gövde kırılınca kaybolur.
 */
export class DecalPool {
  readonly mesh: THREE.InstancedMesh;
  private slots: (Slot | null)[] = [];
  private next = 0;
  private alive = 0;
  private byBody = new Map<EntityId, Set<number>>();

  constructor(parent: THREE.Object3D, private readonly max = MAX_DECALS) {
    const geo = new THREE.PlaneGeometry(1, 1);
    const tex = decalTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.9 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = max;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, _m); this.slots.push(null); }
    parent.add(this.mesh);
  }

  get count(): number { return this.alive; }

  /** Yeni iz; `body` verilirse ona yapışır. Döndürülen sayı izin kimliğidir. */
  add(point: Vec3, normal: Vec3, material: MaterialKind, body?: { id: EntityId; p: Vec3; q: Quat }, scale = 1): number {
    const serial = this.next++;
    const i = serial % this.max;
    const old = this.slots[i];
    if (old?.alive) this.kill(i);
    const look = LOOK[material];
    const size = scale * look.size * (0.8 + ((serial * 2654435761) % 1000) / 2500);
    const s: Slot = { serial, alive: true, body: -1, lp: new THREE.Vector3(point.x, point.y, point.z), ln: new THREE.Vector3(normal.x, normal.y, normal.z).normalize(), wp: new THREE.Vector3(point.x, point.y, point.z), size };
    if (body) {
      s.body = body.id;
      _q.set(body.q.x, body.q.y, body.q.z, body.q.w).invert();
      s.lp.sub(_s.set(body.p.x, body.p.y, body.p.z)).applyQuaternion(_q);
      s.ln.applyQuaternion(_q);
      let set = this.byBody.get(body.id);
      if (!set) this.byBody.set(body.id, (set = new Set()));
      set.add(i);
    }
    this.slots[i] = s;
    this.alive++;
    this.mesh.setColorAt(i, new THREE.Color(look.color));
    this.mesh.instanceColor!.needsUpdate = true;
    this.place(i, s.wp, s.ln, size, serial);
    return serial;
  }

  has(serial: number): boolean {
    const s = this.slots[serial % this.max];
    return !!s && s.alive && s.serial === serial;
  }

  positionOf(serial: number): Vec3 | null {
    if (!this.has(serial)) return null;
    const p = this.slots[serial % this.max]!.wp;
    return { x: p.x, y: p.y, z: p.z };
  }

  /** Gövde hareket etti: ona yapışık izleri taşı. */
  follow(id: EntityId, p: Vec3, q: Quat): void {
    const set = this.byBody.get(id);
    if (!set) return;
    _q.set(q.x, q.y, q.z, q.w);
    for (const i of set) {
      const s = this.slots[i]!;
      s.wp.copy(s.lp).applyQuaternion(_q).add(_s.set(p.x, p.y, p.z));
      _n.copy(s.ln).applyQuaternion(_q);
      this.place(i, s.wp, _n, s.size, s.serial);
    }
  }

  /** Gövde kırıldı/silindi: izleri de gitsin. */
  dropBody(id: EntityId): void {
    const set = this.byBody.get(id);
    if (!set) return;
    for (const i of [...set]) this.kill(i);
    this.byBody.delete(id);
  }

  hasBody(id: EntityId): boolean { return this.byBody.has(id); }

  private kill(i: number) {
    const s = this.slots[i];
    if (!s?.alive) return;
    s.alive = false;
    this.alive--;
    if (s.body >= 0) this.byBody.get(s.body)?.delete(i);
    _m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(i, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private place(i: number, p: THREE.Vector3, n: THREE.Vector3, size: number, serial: number) {
    _q.setFromUnitVectors(_z, _n.copy(n).normalize());
    // her izin kendi açısı olsun
    _q.multiply(new THREE.Quaternion().setFromAxisAngle(_z, (serial * 1.618) % (Math.PI * 2)));
    _m.compose(_s.copy(p).addScaledVector(_n, 0.004), _q, new THREE.Vector3(size, size, size));
    this.mesh.setMatrixAt(i, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
