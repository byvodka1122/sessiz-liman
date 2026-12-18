import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Snapshot, SnapshotBody } from '../sim/gamesim';
import type { GameEvent } from '../sim/events';
import type { EntityId, Vec3 } from '../sim/physics';
import type { LevelDef } from '../level/leveldef';
import type { Quality } from '../ui/settings';
import { STATIC_TAGS } from '../sim/gamesim';
import { DecalPool } from './decals';
import { Particles } from './particles';
import { INSTANCED_MODELS, figure, poseFigure, singleMesh, staticMaterial, mats, type Figure, type ModelDef } from './models';

const SEA_Y = -1.6;
const CAM_TILT = (70 * Math.PI) / 180;
const CAM_DIST = { low: 12, medium: 12, high: 12 };
/** güneş gölgesi harita boyutu; 0: gölge yok */
const SUN_SHADOW: Record<Quality, number> = { low: 0, medium: 1024, high: 2048 };
const PIXEL_RATIO: Record<Quality, number> = { low: 0.75, medium: 1, high: 2 };

/** Liman lambaları (görsel; fizikte yok). */
const LAMPS: Vec3[] = [
  { x: -34, y: 0, z: -27.5 },
  { x: -8, y: 0, z: -24 },
  { x: 14, y: 0, z: 6 },
  { x: 26, y: 0, z: 16 },
];

class InstancedKind {
  mesh: THREE.InstancedMesh;
  private index = new Map<EntityId, number>();
  private ids: EntityId[] = [];
  constructor(private parent: THREE.Object3D, private def: ModelDef, private cap = 32) {
    this.mesh = this.make(cap);
  }
  private make(cap: number) {
    const m = new THREE.InstancedMesh(this.def.geo, this.def.mats, cap);
    m.count = 0;
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parent.add(m);
    return m;
  }
  has(id: EntityId) { return this.index.has(id); }
  set(id: EntityId, mat: THREE.Matrix4) {
    let i = this.index.get(id);
    if (i === undefined) {
      if (this.ids.length >= this.cap) {
        const old = this.mesh;
        this.cap *= 2;
        this.mesh = this.make(this.cap);
        for (let k = 0; k < this.ids.length; k++) { old.getMatrixAt(k, _m); this.mesh.setMatrixAt(k, _m); }
        this.parent.remove(old);
        old.dispose();
      }
      i = this.ids.length;
      this.ids.push(id);
      this.index.set(id, i);
      this.mesh.count = this.ids.length;
    }
    this.mesh.setMatrixAt(i, mat);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  remove(id: EntityId) {
    const i = this.index.get(id);
    if (i === undefined) return;
    const last = this.ids.length - 1;
    if (i !== last) {
      this.mesh.getMatrixAt(last, _m);
      this.mesh.setMatrixAt(i, _m);
      this.ids[i] = this.ids[last];
      this.index.set(this.ids[i], i);
    }
    this.ids.pop();
    this.index.delete(id);
    this.mesh.count = this.ids.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

interface Actor { fig: Figure; light?: THREE.SpotLight; last: THREE.Vector3; seen: boolean; speed?: number }
interface Tracer { line: THREE.Line; left: number }

/**
 * Three.js görüntüsü: anlık görüntüyü (Snapshot) ve olayları okur, simülasyona dokunmaz.
 * Kamera ~60° eğik, yerel oyuncuyu izler, nişan yönüne 2 m (nişanda 5 m) kayar.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private world = new THREE.Group();
  private kinds = new Map<string, InstancedKind>();
  private kindOf = new Map<EntityId, string>();
  private singles = new Map<EntityId, THREE.Object3D>();
  private bodies = new Map<EntityId, SnapshotBody>();
  private actors = new Map<string, Actor>();
  private decals: DecalPool;
  readonly particles: Particles;
  private flashes: { light: THREE.PointLight; left: number }[] = [];
  private tracers: Tracer[] = [];
  private camTarget = new THREE.Vector3();
  private camOffset = new THREE.Vector3();
  private shake = 0;
  private clock = new THREE.Clock();
  private arrow: HTMLDivElement;
  private view: Snapshot | null = null;
  private localSlot: 0 | 1 = 0;
  private lasers: THREE.Line[] = [];
  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** yerel oyuncunun üstünde yumuşak dolgu ışığı: karakter karanlıkta da okunur */
  private fill = new THREE.PointLight(0x9ab8d0, 0, 1, 1.5);
  /** gündüz güneşi: gölgesi kamera hedefini izler */
  private sun = new THREE.DirectionalLight(0xfff1dc, 2.6);

  constructor(private canvas: HTMLCanvasElement, private quality: Quality) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, PIXEL_RATIO[quality]));
    this.gl.shadowMap.enabled = SUN_SHADOW[quality] > 0;
    this.gl.shadowMap.type = quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.0;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(0x24323d);
    this.scene.fog = new THREE.Fog(0x24323d, 45, 90);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 120);
    this.scene.add(this.world);
    this.decals = new DecalPool(this.world);
    this.particles = new Particles(this.world, quality, (x, z) => (z < -30.5 && !(x > -44 && x < -36 && z > -40) ? SEA_Y : 0));
    this.lights();
    this.arrow = document.createElement('div');
    this.arrow.setAttribute('aria-hidden', 'true');
    this.arrow.style.cssText = 'position:fixed;width:0;height:0;border-left:11px solid transparent;border-right:11px solid transparent;border-bottom:22px solid #7dff9a;display:none;pointer-events:none;filter:drop-shadow(0 0 4px #000)';
    (canvas.parentElement ?? document.body).append(this.arrow);
    if (quality === 'high') this.setupSSAO();
    this.resize();
    addEventListener('resize', this.onResize);
  }

  private onResize = () => this.resize();

  private setupSSAO() {
    this.composer = new EffectComposer(this.gl);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const ssao = new SSAOPass(this.scene, this.camera, 1, 1);
    ssao.kernelRadius = 0.6;
    ssao.minDistance = 0.002;
    ssao.maxDistance = 0.06;
    this.composer.addPass(ssao);
    this.composer.addPass(new OutputPass());
  }

  private lights() {
    // videodaki atış alanı gibi aydınlık, yumuşak gün ışığı
    this.scene.add(new THREE.HemisphereLight(0xe8eef4, 0x3c4650, 1.9));
    this.sun.position.set(-8, 20, 6);
    const n = SUN_SHADOW[this.quality];
    if (n) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(n, n);
      const c = this.sun.shadow.camera;
      c.left = -22; c.right = 22; c.top = 22; c.bottom = -22; c.near = 1; c.far = 60;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.03;
    }
    this.scene.add(this.sun, this.sun.target);
    const pole = mats().darkSteel;
    LAMPS.forEach((l) => {
      // liman lambaları: gündüz yanmaz, yalnızca direk olarak durur
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 8, 8), pole);
      post.position.set(l.x - 0.4, 4, l.z - 0.4);
      post.castShadow = true;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.9), pole);
      arm.position.set(l.x - 0.2, 7.95, l.z - 0.2);
      arm.rotation.y = Math.PI / 4;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), pole);
      head.position.set(l.x, 7.85, l.z);
      this.world.add(post, arm, head);
    });
  }

  /** Bölümün sabit yapıları (zemin, duvarlar, iskele) ve deniz. */
  loadLevel(level: LevelDef): void {
    for (const s of level.statics) {
      const geo = worldUvBox(s.half.x * 2, s.half.y * 2, s.half.z * 2, s.tag === 'ground' ? 6 : 2);
      const m = new THREE.Mesh(geo, staticMaterial(s.tag, s.material));
      m.position.set(s.at.x, s.at.y, s.at.z);
      m.rotation.y = s.yaw ?? 0;
      m.receiveShadow = true;
      m.castShadow = s.tag !== 'ground' && s.tag !== 'pier';
      this.world.add(m);
    }
    // deniz
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 160), new THREE.MeshStandardMaterial({ color: 0x1f5468, roughness: 0.35, metalness: 0.2 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, SEA_Y, -110.5);
    this.world.add(sea);
    // iskele ayakları
    for (const x of [-43.6, -36.4]) for (let z = -39.5; z <= -30.5; z += 3) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3, 8), mats().woodDark);
      leg.position.set(x, -1.7, z);
      this.world.add(leg);
    }
  }

  /** Her çizim karesinde: görünecek dünyayı, yerel oyuncuyu ve nişan noktasını ver. */
  apply(view: Snapshot, localSlot: 0 | 1, aim: Vec3, aiming: boolean): void {
    this.view = view;
    this.localSlot = localSlot;
    const seen = new Set<EntityId>();
    for (const b of view.bodies) {
      seen.add(b.id);
      const prev = this.bodies.get(b.id);
      if (prev && samePose(prev, b)) continue; // uyuyan gövde: bir şey değişmedi
      const full = prev ? { ...prev, p: b.p, q: b.q } : b;
      this.bodies.set(b.id, full);
      if (!full.shape || STATIC_TAGS.has(full.kind ?? '')) continue;
      this.placeBody(full);
      if (this.decals.hasBody(b.id)) this.decals.follow(b.id, full.p, full.q);
    }
    for (const id of [...this.bodies.keys()]) if (!seen.has(id)) this.removeBody(id);
    this.syncActors(view);
    // kamera hedefi
    const me = view.players.find((p) => p.slot === localSlot);
    if (me) {
      const p = me.move.p;
      const dx = aim.x - p.x, dz = aim.z - p.z;
      const l = Math.hypot(dx, dz) || 1;
      const k = aiming ? 5 : 2;
      this.camTarget.set(p.x, p.y, p.z); // p: ayak
      this.fill.position.set(p.x, p.y + 3.9, p.z + 1.5);
      this.camOffset.lerp(_p.set((dx / l) * k, 0, (dz / l) * k), 0.08);
    }
  }

  private kindKey(b: SnapshotBody): string | null {
    if (b.kind === 'barrel') return b.id % 2 ? 'barrelBlue' : 'barrelGreen';
    return b.kind && INSTANCED_MODELS[b.kind] ? b.kind : null;
  }

  private placeBody(b: SnapshotBody) {
    const key = this.kindKey(b);
    if (key) {
      let k = this.kinds.get(key);
      if (!k) { k = new InstancedKind(this.world, INSTANCED_MODELS[key]()); this.kinds.set(key, k); }
      _m.compose(_p.set(b.p.x, b.p.y, b.p.z), _q.set(b.q.x, b.q.y, b.q.z, b.q.w), _one);
      k.set(b.id, _m);
      this.kindOf.set(b.id, key);
      return;
    }
    let o = this.singles.get(b.id);
    if (!o) {
      o = singleMesh(b.kind, b.shape!, b.material, b.id);
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = b.kind !== 'glassPane'; c.receiveShadow = true; } });
      this.singles.set(b.id, o);
      this.world.add(o);
    }
    o.position.set(b.p.x, b.p.y, b.p.z);
    o.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w);
  }

  private removeBody(id: EntityId) {
    this.bodies.delete(id);
    const key = this.kindOf.get(id);
    if (key) { this.kinds.get(key)!.remove(id); this.kindOf.delete(id); }
    const o = this.singles.get(id);
    if (o) {
      this.world.remove(o);
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).geometry.dispose(); });
      this.singles.delete(id);
    }
    this.decals.dropBody(id);
  }

  private syncActors(view: Snapshot) {
    const dt = Math.min(0.05, this.clock.getDelta());
    for (const a of this.actors.values()) a.seen = false;
    const upsert = (key: string, kind: 'operator' | 'operator2' | 'militia', seed: number, p: Vec3, facing: number, stance: string, torch: boolean) => {
      let a = this.actors.get(key);
      if (!a) {
        a = { fig: figure(kind, seed), last: new THREE.Vector3(p.x, p.y, p.z), seen: true };
        void torch; // gündüz: el feneri yok
        this.actors.set(key, a);
        this.world.add(a.fig.root);
      }
      a.seen = true;
      // görüntü karesiyle simülasyon adımı aynı anda gelmeyebilir: hızı yumuşat
      const raw = Math.hypot(p.x - a.last.x, p.z - a.last.z) / Math.max(dt, 1e-3);
      a.speed = (a.speed ?? 0) + (Math.min(raw, 9) - (a.speed ?? 0)) * Math.min(1, dt * 10);
      const speed = a.speed;
      a.last.set(p.x, p.y, p.z);
      a.fig.root.position.set(p.x, p.y, p.z); // p: ayak
      a.fig.root.rotation.y = facing;
      poseFigure(a.fig, speed, stance, dt);
    };
    for (const pl of view.players) {
      if (pl.life === 'dead') continue;
      upsert(`p${pl.slot}`, pl.slot === 0 ? 'operator' : 'operator2', pl.slot, pl.move.p, pl.move.facing, pl.life === 'downed' ? 'crouch' : pl.move.stance, true);
    }
    for (const e of view.enemies) if (e.state !== 'dead') upsert(`e${e.id}`, 'militia', e.id, e.p, e.facing, e.stance, false);
    for (const [k, a] of this.actors) if (!a.seen) { this.world.remove(a.fig.root); this.actors.delete(k); }
    // keskin nişancı lazerleri
    for (const l of this.lasers) this.world.remove(l);
    this.lasers = [];
    for (const e of view.enemies) if (e.laser) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(e.laser.from.x, e.laser.from.y, e.laser.from.z), new THREE.Vector3(e.laser.to.x, e.laser.to.y, e.laser.to.z)]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.9, toneMapped: false, fog: false }));
      this.lasers.push(line);
      this.world.add(line);
    }
  }

  onEvents(events: GameEvent[]): void {
    for (const e of events) {
      switch (e.t) {
        case 'hit': {
          const h = e.hit;
          const b = this.bodies.get(h.id);
          const attach = b && !STATIC_TAGS.has(b.kind ?? '') ? { id: h.id, p: b.p, q: b.q } : undefined;
          if (h.material !== 'flesh') this.decals.add(h.point, h.normal, h.material, attach);
          if (h.material === 'metal') this.particles.sparks(h.point, h.result === 'ricochet' ? reflect(h.dir, h.normal) : h.normal, h.result === 'ricochet' ? 20 : 10);
          else if (h.material === 'flesh') {
            this.particles.blood(h.point, h.dir);
            // arkadaki zemine sıçrayan kan
            const k = 0.6 + Math.random() * 1.2;
            this.decals.add({ x: h.point.x + h.dir.x * k, y: 0.01, z: h.point.z + h.dir.z * k }, { x: 0, y: 1, z: 0 }, 'flesh', undefined, 3 + Math.random() * 2);
          }
          else if (h.material === 'glass') this.particles.splash(h.point, 12);
          else this.particles.dust(h.point, h.normal, h.material === 'wood' ? 0x7a5a38 : h.material === 'plastic' ? 0xd06a2a : 0x8a8478);
          break;
        }
        case 'shot': {
          const o = e.origin, d = e.dir;
          this.flash(new THREE.Vector3(o.x + d.x * 0.6, o.y, o.z + d.z * 0.6), e.suppressed ? 0.35 : 1);
          this.tracer(o, d);
          const right = { x: -d.z, y: 0, z: d.x };
          this.particles.casing({ x: o.x + right.x * 0.1, y: o.y - 0.05, z: o.z + right.z * 0.1 }, right);
          if (!e.suppressed) this.particles.smoke({ x: o.x + d.x * 0.7, y: o.y, z: o.z + d.z * 0.7 }, 2, 0.25, 0.5);
          break;
        }
        case 'break': {
          this.decals.dropBody(e.id);
          const b = this.bodies.get(e.id);
          if (!b) break;
          if (e.kind === 'waterBarrier') this.particles.splash(b.p, 80);
          else if (e.kind === 'glassPane') this.particles.splash(b.p, 40);
          else this.particles.dust(b.p, { x: 0, y: 1, z: 0 }, e.kind === 'concreteBarrier' ? 0x8a8478 : 0x7a5a38, 24);
          break;
        }
        case 'explode':
          this.particles.explosion(e.at);
          this.flash(new THREE.Vector3(e.at.x, e.at.y + 1, e.at.z), 6, 0.35);
          this.shake = Math.max(this.shake, 0.6 / Math.max(1, this.camTarget.distanceTo(_p.set(e.at.x, e.at.y, e.at.z)) / 6));
          break;
        case 'leak': this.particles.stream(e.at, e.dir, e.fluid); break;
        case 'ignite': { const b = this.bodies.get(e.id); if (b) this.particles.fire({ x: b.p.x, y: b.p.y + 0.45, z: b.p.z }, 6); break; }
        case 'magDrop': this.particles.mag(e.at); break;
        case 'death': {
          // yere yığılan gövdenin altında kan gölü
          const at = (e.ragdoll.parts.find((x) => x.bone === 'pelvis') ?? e.ragdoll.parts[0])?.p;
          if (at) for (let i = 0; i < 3; i++) this.decals.add({ x: at.x + (Math.random() - 0.5) * 0.5, y: 0.01, z: at.z + (Math.random() - 0.5) * 0.5 }, { x: 0, y: 1, z: 0 }, 'flesh', undefined, 7 + Math.random() * 4);
          break;
        }
      }
    }
  }

  private flash(at: THREE.Vector3, power: number, seconds = 0.05) {
    let f = this.flashes.find((x) => x.left <= 0);
    if (!f) {
      if (this.flashes.length >= 4) f = this.flashes[0];
      else { f = { light: new THREE.PointLight(0xffb066, 0, 14, 2), left: 0 }; this.scene.add(f.light); this.flashes.push(f); }
    }
    f.light.position.copy(at);
    f.light.intensity = 40 * power;
    f.left = seconds;
  }

  private tracer(o: Vec3, d: Vec3) {
    const start = new THREE.Vector3(o.x + d.x * 1, o.y, o.z + d.z * 1);
    const end = start.clone().add(new THREE.Vector3(d.x, d.y, d.z).multiplyScalar(40));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending }));
    this.world.add(line);
    this.tracers.push({ line, left: 0.06 });
  }

  /** İmlecin altındaki nesnenin (varil, sandık, düşman, duvar) çarpma yüksekliği; açık zeminde null. */
  pickHeight(clientX: number, clientY: number, maxDist = 45): number | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const targets: THREE.Object3D[] = [];
    for (const k of this.kinds.values()) targets.push(k.mesh);
    for (const o of this.singles.values()) targets.push(o);
    for (const [key, a] of this.actors) if (key !== `p${this.localSlot}` && a.fig.root.visible) targets.push(a.fig.root);
    const hit = this.raycaster.intersectObjects(targets, true).find((h) => h.distance <= maxDist + 30);
    if (!hit) return null;
    return Math.max(0.15, Math.min(2.2, hit.point.y));
  }

  /** İmlecin dünya üzerindeki noktası (oyuncunun ayak hizasındaki düzlemde). */
  screenToWorld(clientX: number, clientY: number, planeY: number): Vec3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    this.aimPlane.constant = -planeY;
    const hit = this.raycaster.ray.intersectPlane(this.aimPlane, new THREE.Vector3());
    return hit ? { x: hit.x, y: hit.y, z: hit.z } : null;
  }

  render(): void {
    const dt = Math.min(0.05, 1 / 60);
    this.particles.update(dt);
    this.particles.sync();
    for (const f of this.flashes) { f.left -= dt; if (f.left <= 0) f.light.intensity = 0; else f.light.intensity *= 0.75; }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.left -= dt;
      if (t.left <= 0) { this.world.remove(t.line); t.line.geometry.dispose(); this.tracers.splice(i, 1); }
    }
    // kamera
    const target = this.camTarget.clone().add(this.camOffset);
    const d = CAM_DIST[this.quality];
    const desired = target.clone().add(new THREE.Vector3(0, Math.sin(CAM_TILT) * d, Math.cos(CAM_TILT) * d));
    this.camera.position.lerp(desired, 0.12);
    if (this.shake > 0.001) {
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake, 0));
      this.shake *= 0.88;
    }
    this.camera.lookAt(this.camera.position.clone().sub(new THREE.Vector3(0, Math.sin(CAM_TILT), Math.cos(CAM_TILT))));
    this.updateArrow();
    this.followSun();
    this.cullActors();
    if (this.composer) this.composer.render(); else this.gl.render(this.scene, this.camera);
  }

  /** Güneş gölgesi kamera hedefini izler (gölge kutusu 44 m). */
  private followSun() {
    const t = this.camTarget;
    this.sun.position.set(t.x - 8, t.y + 20, t.z + 6);
    this.sun.target.position.set(t.x, t.y, t.z);
  }

  /** Kamera hedefinden 38 m'den uzak figürler çizilmez (sis zaten gizler). */
  private cullActors() {
    for (const a of this.actors.values()) {
      const dx = a.last.x - this.camTarget.x, dz = a.last.z - this.camTarget.z;
      a.fig.root.visible = dx * dx + dz * dz < 38 * 38;
    }
  }

  /** Arkadaş ekran dışındaysa ekran kenarında onu gösteren ok. */
  private updateArrow() {
    const friend = this.view?.players.find((p) => p.slot !== this.localSlot);
    if (!friend) { this.arrow.style.display = 'none'; return; }
    const v = new THREE.Vector3(friend.move.p.x, friend.move.p.y + 1.2, friend.move.p.z).project(this.camera);
    const inside = v.z < 1 && Math.abs(v.x) <= 0.95 && Math.abs(v.y) <= 0.95;
    if (inside) { this.arrow.style.display = 'none'; return; }
    let x = v.x, y = v.y;
    if (v.z > 1) { x = -x; y = -y; }
    const m = Math.max(Math.abs(x), Math.abs(y)) || 1;
    x = (x / m) * 0.92; y = (y / m) * 0.92;
    const r = this.canvas.getBoundingClientRect();
    const sx = r.left + ((x + 1) / 2) * r.width, sy = r.top + ((1 - y) / 2) * r.height;
    const ang = Math.atan2(x, y);
    this.arrow.style.display = 'block';
    this.arrow.style.left = `${sx - 11}px`;
    this.arrow.style.top = `${sy - 11}px`;
    this.arrow.style.transform = `rotate(${ang}rad)`;
    this.arrow.style.borderBottomColor = friend.slot === 0 ? '#5fb6ff' : '#7dff9a';
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }

  bodyCount(): number { return this.bodies.size; }

  gpuName(): string {
    const g = this.gl.getContext();
    const ext = g.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER));
  }

  dispose(): void {
    removeEventListener('resize', this.onResize);
    this.arrow.remove();
    this.gl.dispose();
  }
}

/** Kutu; dokular gerçek boyuta göre döşenir (uzamaz). `tile`: bir doku tekrarının metre boyu. */
function worldUvBox(w: number, h: number, d: number, tile: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // yüz sırası: +x, -x, +y, -y, +z, -z; her yüz 4 köşe
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
  }
  return g;
}

function samePose(a: SnapshotBody, b: SnapshotBody): boolean {
  return a.p.x === b.p.x && a.p.y === b.p.y && a.p.z === b.p.z && a.q.x === b.q.x && a.q.y === b.q.y && a.q.z === b.q.z && a.q.w === b.q.w;
}

function reflect(d: Vec3, n: Vec3): Vec3 {
  const k = 2 * (d.x * n.x + d.y * n.y + d.z * n.z);
  return { x: d.x - k * n.x, y: d.y - k * n.y, z: d.z - k * n.z };
}
