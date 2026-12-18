import RAPIER from '@dimforge/rapier3d-compat';
import { DT, GRAVITY } from '../config';
import { MATERIALS, type MaterialKind } from './materials';

export type EntityId = number;
export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export type ShapeDef =
  | { kind: 'box'; half: Vec3 }
  | { kind: 'cylinder'; radius: number; halfHeight: number }
  | { kind: 'capsule'; radius: number; halfHeight: number }
  | { kind: 'ball'; radius: number }
  | { kind: 'convex'; points: Float32Array };

export interface BodyDef {
  shape: ShapeDef;
  position: Vec3;
  rotation?: Quat;
  material: MaterialKind;
  mass?: number;
  dynamic: boolean;
  tag?: string;
  /** hızlı nesneler (parçalar, bez bebek) için sürekli çarpışma */
  ccd?: boolean;
  /** kinematik (karakter) gövde */
  kinematic?: boolean;
  /** içi boş nesnelerin (varil, konteyner) duvar kalınlığı, m */
  hollow?: number;
}

export interface RayHit { id: EntityId; point: Vec3; normal: Vec3; dist: number }

interface Entry {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  material: MaterialKind;
  def: BodyDef;
  createdTick: number;
}

let initPromise: Promise<void> | null = null;

export class PhysicsWorld {
  readonly raw: RAPIER.World;
  readonly R = RAPIER;
  private entries = new Map<EntityId, Entry>();
  private byCollider = new Map<number, EntityId>();
  private nextId = 1;
  tick = 0;

  private constructor() {
    this.raw = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    this.raw.timestep = DT;
  }

  static async create(): Promise<PhysicsWorld> {
    if (!initPromise) initPromise = RAPIER.init();
    await initPromise;
    return new PhysicsWorld();
  }

  step(): void {
    this.raw.step();
    this.tick++;
  }

  add(def: BodyDef, forcedId?: EntityId): EntityId {
    const rb = def.kinematic
      ? RAPIER.RigidBodyDesc.kinematicPositionBased()
      : def.dynamic
        ? RAPIER.RigidBodyDesc.dynamic()
        : RAPIER.RigidBodyDesc.fixed();
    rb.setTranslation(def.position.x, def.position.y, def.position.z);
    if (def.rotation) rb.setRotation(def.rotation);
    if (def.ccd) rb.setCcdEnabled(true);
    const body = this.raw.createRigidBody(rb);
    const cd = PhysicsWorld.colliderDesc(def.shape);
    const m = MATERIALS[def.material];
    cd.setFriction(m.friction).setRestitution(m.restitution);
    if (def.mass !== undefined) cd.setMass(def.mass);
    else cd.setDensity(m.density);
    const collider = this.raw.createCollider(cd, body);
    const id = forcedId ?? this.nextId++;
    if (forcedId !== undefined) this.nextId = Math.max(this.nextId, forcedId + 1);
    this.entries.set(id, { body, collider, material: def.material, def, createdTick: this.tick });
    this.byCollider.set(collider.handle, id);
    return id;
  }

  static colliderDesc(s: ShapeDef): RAPIER.ColliderDesc {
    if (s.kind === 'box') return RAPIER.ColliderDesc.cuboid(s.half.x, s.half.y, s.half.z);
    if (s.kind === 'cylinder') return RAPIER.ColliderDesc.cylinder(s.halfHeight, s.radius);
    if (s.kind === 'capsule') return RAPIER.ColliderDesc.capsule(s.halfHeight, s.radius);
    if (s.kind === 'ball') return RAPIER.ColliderDesc.ball(s.radius);
    const d = RAPIER.ColliderDesc.convexHull(s.points);
    if (!d) throw new Error('convex hull failed');
    return d;
  }

  remove(id: EntityId): void {
    const e = this.entries.get(id);
    if (!e) return;
    this.byCollider.delete(e.collider.handle);
    this.raw.removeRigidBody(e.body);
    this.entries.delete(id);
  }

  has(id: EntityId): boolean { return this.entries.has(id); }
  body(id: EntityId): RAPIER.RigidBody { return this.get(id).body; }
  collider(id: EntityId): RAPIER.Collider { return this.get(id).collider; }
  def(id: EntityId): BodyDef { return this.get(id).def; }
  createdTick(id: EntityId): number { return this.get(id).createdTick; }
  idOfCollider(handle: number): EntityId | undefined { return this.byCollider.get(handle); }

  private get(id: EntityId): Entry {
    const e = this.entries.get(id);
    if (!e) throw new Error(`no body ${id}`);
    return e;
  }

  transform(id: EntityId): { p: Vec3; q: Quat } {
    const b = this.get(id).body;
    const t = b.translation(), r = b.rotation();
    return { p: { x: t.x, y: t.y, z: t.z }, q: { x: r.x, y: r.y, z: r.z, w: r.w } };
  }

  setTransform(id: EntityId, p: Vec3, q?: Quat): void {
    const b = this.get(id).body;
    b.setTranslation(p, true);
    if (q) b.setRotation(q, true);
  }

  velocity(id: EntityId): Vec3 {
    const v = this.get(id).body.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  angularVelocity(id: EntityId): Vec3 {
    const v = this.get(id).body.angvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  setVelocity(id: EntityId, v: Vec3, w?: Vec3): void {
    const b = this.get(id).body;
    b.setLinvel(v, true);
    if (w) b.setAngvel(w, true);
  }

  applyImpulse(id: EntityId, impulse: Vec3, at?: Vec3): void {
    const b = this.get(id).body;
    if (!b.isDynamic()) return;
    if (at) b.applyImpulseAtPoint(impulse, at, true);
    else b.applyImpulse(impulse, true);
  }

  private exclusionPredicate(exclude?: EntityId[]) {
    if (!exclude || exclude.length === 0) return undefined;
    const set = new Set(exclude);
    return (c: RAPIER.Collider) => !set.has(this.byCollider.get(c.handle) ?? -1);
  }

  castRay(from: Vec3, dir: Vec3, maxDist: number, exclude?: EntityId[]): RayHit | null {
    const ray = new RAPIER.Ray(from, dir);
    const hit = this.raw.castRayAndGetNormal(ray, maxDist, true, undefined, undefined, undefined, undefined, this.exclusionPredicate(exclude));
    if (!hit) return null;
    const id = this.byCollider.get(hit.collider.handle);
    if (id === undefined) return null;
    const pt = ray.pointAt(hit.timeOfImpact);
    return { id, point: { x: pt.x, y: pt.y, z: pt.z }, normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z }, dist: hit.timeOfImpact };
  }

  /** Işın boyunca her gövdenin giriş noktası, mesafeye göre sıralı. */
  castRayAll(from: Vec3, dir: Vec3, maxDist: number, exclude?: EntityId[]): RayHit[] {
    const ray = new RAPIER.Ray(from, dir);
    const hits: RayHit[] = [];
    this.raw.intersectionsWithRay(ray, maxDist, true, (h) => {
      const id = this.byCollider.get(h.collider.handle);
      if (id !== undefined) {
        const pt = ray.pointAt(h.timeOfImpact);
        hits.push({ id, point: { x: pt.x, y: pt.y, z: pt.z }, normal: { x: h.normal.x, y: h.normal.y, z: h.normal.z }, dist: h.timeOfImpact });
      }
      return true;
    }, undefined, undefined, undefined, undefined, this.exclusionPredicate(exclude));
    hits.sort((a, b) => a.dist - b.dist);
    return hits;
  }

  /** Bir gövdenin içinden çıkış noktası (kalınlık hesabı için). */
  exitDistance(id: EntityId, from: Vec3, dir: Vec3, maxDist: number): number | null {
    const c = this.get(id).collider;
    const far = { x: from.x + dir.x * maxDist, y: from.y + dir.y * maxDist, z: from.z + dir.z * maxDist };
    const back = new RAPIER.Ray(far, { x: -dir.x, y: -dir.y, z: -dir.z });
    const t = c.castRay(back, maxDist, true);
    if (t < 0) return null;
    return maxDist - t;
  }

  overlapSphere(center: Vec3, r: number): EntityId[] {
    const out: EntityId[] = [];
    this.raw.intersectionsWithShape(center, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Ball(r), (c) => {
      const id = this.byCollider.get(c.handle);
      if (id !== undefined) out.push(id);
      return true;
    });
    return out;
  }

  material(id: EntityId): MaterialKind { return this.get(id).material; }
  mass(id: EntityId): number { return this.get(id).body.mass(); }
  isDynamic(id: EntityId): boolean { return this.get(id).body.isDynamic(); }
  isSleeping(id: EntityId): boolean { return this.get(id).body.isSleeping(); }

  activeCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.body.isDynamic()) n++;
    return n;
  }

  ids(): Iterable<EntityId> { return this.entries.keys(); }
}
