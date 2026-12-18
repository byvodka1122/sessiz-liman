import * as THREE from 'three';
import type { Vec3 } from '../sim/physics';
import { mulberry32 } from '../core/rng';
import type { Quality } from '../ui/settings';

/** Kovanlar birikir; en fazla 400, en eskisi silinir. */
export const MAX_CASINGS = 400;
const MAX_MAGS = 40;
const CAPACITY: Record<Quality, number> = { low: 800, medium: 2000, high: 4000 };
const G = -9.81;

interface Debris { p: THREE.Vector3; v: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; resting: boolean }
interface Particle { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number; grow: number; color: THREE.Color; alpha: number; drag: number; gravity: number; additive: boolean }
interface Emitter { at: THREE.Vector3; dir: THREE.Vector3; left: number; acc: number; kind: 'fire' | 'water' | 'fuel' }

const VERT = /* glsl */`
attribute float size; attribute vec4 tint;
varying vec4 vTint;
void main() {
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * (projectionMatrix[1][1] * 400.0) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */`
varying vec4 vTint;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(d));
  gl_FragColor = vec4(vTint.rgb, vTint.a * a);
}`;

/**
 * Yalnızca yerel, kozmetik parçacıklar (ağdan gitmez): kovan, şarjör, kıvılcım, duman, toz,
 * su/yakıt fışkırması, yangın. Kendi basit fiziği var: zemine çarpar, seker, durur.
 */
export class Particles {
  private casings: Debris[] = [];
  private mags: Debris[] = [];
  private parts: Particle[] = [];
  private emitters: Emitter[] = [];
  private rnd = mulberry32(99);
  private readonly cap: number;
  private casingMesh: THREE.InstancedMesh;
  private magMesh: THREE.InstancedMesh;
  private soft: { pts: THREE.Points; pos: Float32Array; size: Float32Array; tint: Float32Array };
  private glow: { pts: THREE.Points; pos: Float32Array; size: Float32Array; tint: Float32Array };

  constructor(parent: THREE.Object3D, quality: Quality, private ground: (x: number, z: number) => number = () => 0) {
    this.cap = CAPACITY[quality];
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 0.9, roughness: 0.35 });
    this.casingMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.039, 6), brass, MAX_CASINGS);
    this.magMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.17, 0.07), new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.6, metalness: 0.4 }), MAX_MAGS);
    for (const m of [this.casingMesh, this.magMesh]) { m.count = 0; m.frustumCulled = false; m.castShadow = quality !== 'low'; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); parent.add(m); }
    this.soft = this.points(parent, false);
    this.glow = this.points(parent, true);
  }

  private points(parent: THREE.Object3D, additive: boolean) {
    const n = this.cap;
    const pos = new Float32Array(n * 3), size = new Float32Array(n), tint = new Float32Array(n * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = additive ? 3 : 2;
    parent.add(pts);
    return { pts, pos, size, tint };
  }

  get casingCount(): number { return this.casings.length; }
  /** Süreli efektler (kıvılcım, duman, toz, fışkırma, yangın); kovan ve şarjör hariç. */
  get liveCount(): number { return this.parts.length + this.emitters.length; }

  casingState(i: number): { p: Vec3; v: Vec3 } {
    const c = this.casings[i];
    return { p: { x: c.p.x, y: c.p.y, z: c.p.z }, v: { x: c.v.x, y: c.v.y, z: c.v.z } };
  }

  private r(a: number, b: number) { return a + (b - a) * this.rnd(); }

  /** Boş kovan: `side` yönüne (silahın sağı) ve yukarı fırlar. */
  casing(at: Vec3, side: Vec3): void {
    if (this.casings.length >= MAX_CASINGS) this.casings.shift();
    const v = new THREE.Vector3(side.x, 0, side.z).normalize().multiplyScalar(this.r(1.6, 2.6));
    v.y = this.r(1.4, 2.4);
    v.x += this.r(-0.3, 0.3); v.z += this.r(-0.3, 0.3);
    this.casings.push({ p: new THREE.Vector3(at.x, at.y, at.z), v, rot: new THREE.Euler(this.r(0, 6), this.r(0, 6), 0), spin: new THREE.Vector3(this.r(-25, 25), this.r(-25, 25), this.r(-25, 25)), resting: false });
  }

  /** Boş şarjör yere düşer. */
  mag(at: Vec3): void {
    if (this.mags.length >= MAX_MAGS) this.mags.shift();
    this.mags.push({ p: new THREE.Vector3(at.x, at.y, at.z), v: new THREE.Vector3(this.r(-0.3, 0.3), -0.5, this.r(-0.3, 0.3)), rot: new THREE.Euler(0.2, this.r(0, 6), 0), spin: new THREE.Vector3(this.r(-4, 4), 0, this.r(-4, 4)), resting: false });
  }

  private add(p: Partial<Particle> & { p: THREE.Vector3; v: THREE.Vector3; max: number; color: THREE.Color }) {
    if (this.parts.length >= this.cap) return;
    this.parts.push({ life: 0, size: 0.1, grow: 0, alpha: 1, drag: 0, gravity: 0, additive: false, ...p });
  }

  private spray(at: Vec3, n: Vec3, count: number, speed: number, cone: number, make: (v: THREE.Vector3) => void) {
    const base = new THREE.Vector3(n.x, n.y, n.z).normalize();
    for (let i = 0; i < count; i++) {
      const v = base.clone().add(new THREE.Vector3(this.r(-cone, cone), this.r(-cone, cone), this.r(-cone, cone))).normalize().multiplyScalar(speed * this.r(0.5, 1.2));
      make(v);
    }
    void at;
  }

  /** Metale isabet ya da sekme: parlak, yerçekimine uyan kıvılcımlar. */
  sparks(at: Vec3, normal: Vec3, count = 14): void {
    this.spray(at, normal, count, 7, 0.8, (v) => this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: this.r(0.15, 0.45), size: 0.035, color: new THREE.Color(1, 0.75, 0.35), gravity: 1, drag: 0.5, additive: true }));
  }

  /** Beton/ahşap/zemin isabeti: toz ve küçük kırıntı. */
  dust(at: Vec3, normal: Vec3, tone = 0x8a8478, count = 10): void {
    const c = new THREE.Color(tone);
    this.spray(at, normal, count, 2.2, 0.7, (v) => this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: this.r(0.6, 1.4), size: this.r(0.08, 0.16), grow: 0.5, color: c, alpha: 0.55, drag: 3, gravity: 0.15 }));
    this.spray(at, normal, Math.ceil(count / 2), 4, 0.9, (v) => this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: 0.5, size: 0.025, color: c.clone().multiplyScalar(0.7), gravity: 1, drag: 0.3 }));
  }

  /** Kan: mermi yönünde fışkıran damlalar ve ince bir sis. */
  blood(at: Vec3, dir: Vec3, count = 14): void {
    const dark = new THREE.Color(0x6e0806), mist = new THREE.Color(0x8a1410);
    this.spray(at, dir, count, 3.2, 0.45, (v) => this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: this.r(0.5, 0.9), size: this.r(0.025, 0.05), color: dark, gravity: 1, drag: 0.4 }));
    this.spray(at, dir, Math.ceil(count / 3), 1.2, 0.8, (v) => this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: 0.45, size: this.r(0.1, 0.18), grow: 0.6, color: mist, alpha: 0.6, drag: 3, gravity: 0.1 }));
  }

  /** Duman bulutu (patlama, yangın, namlu). */
  smoke(at: Vec3, count = 18, radius = 1, dark = 0.18): void {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(this.r(-1, 1), this.r(0.4, 1.6), this.r(-1, 1)).multiplyScalar(radius);
      const k = dark + this.rnd() * 0.12;
      this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: this.r(2.5, 5), size: this.r(0.5, 1) * radius, grow: 0.9 * radius, color: new THREE.Color(k, k, k * 1.05), alpha: 0.5, drag: 1.2, gravity: -0.05 });
    }
  }

  /** Patlama: alev topu + kıvılcım + duman. */
  explosion(at: Vec3): void {
    for (let i = 0; i < 40; i++) {
      const v = new THREE.Vector3(this.r(-1, 1), this.r(-0.2, 1), this.r(-1, 1)).normalize().multiplyScalar(this.r(3, 11));
      this.add({ p: new THREE.Vector3(at.x, at.y + 0.5, at.z), v, max: this.r(0.25, 0.6), size: this.r(0.6, 1.3), grow: 1.5, color: new THREE.Color(1, this.r(0.45, 0.7), 0.15), drag: 4, additive: true });
    }
    this.sparks({ x: at.x, y: at.y + 0.5, z: at.z }, { x: 0, y: 1, z: 0 }, 40);
    this.smoke({ x: at.x, y: at.y + 0.6, z: at.z }, 30, 2.2, 0.12);
  }

  /** Delik bir kaptan sızıntı: su ya da yakıt, `seconds` boyunca fışkırır. */
  stream(at: Vec3, dir: Vec3, fluid: 'water' | 'fuel', seconds = 8): void {
    this.emitters.push({ at: new THREE.Vector3(at.x, at.y, at.z), dir: new THREE.Vector3(dir.x, dir.y, dir.z).normalize(), left: seconds, acc: 0, kind: fluid });
  }

  /** Yanan nesne. */
  fire(at: Vec3, seconds = 6): void {
    this.emitters.push({ at: new THREE.Vector3(at.x, at.y, at.z), dir: new THREE.Vector3(0, 1, 0), left: seconds, acc: 0, kind: 'fire' });
  }

  /** Su bariyeri parçalanınca bir anda boşalan su. */
  splash(at: Vec3, count = 60): void {
    this.spray(at, { x: 0, y: 1, z: 0 }, count, 4, 1.1, (v) => this.add({ p: new THREE.Vector3(at.x, at.y, at.z), v, max: this.r(0.6, 1.2), size: this.r(0.05, 0.12), color: new THREE.Color(0.6, 0.75, 0.85), alpha: 0.7, gravity: 1, drag: 0.4 }));
  }

  update(dt: number): void {
    for (const d of this.casings) this.stepDebris(d, dt, 0.35);
    for (const d of this.mags) this.stepDebris(d, dt, 0.15);
    // yayıcılar
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.left -= dt;
      e.acc += dt;
      const rate = e.kind === 'fire' ? 1 / 40 : 1 / 50;
      const fade = Math.min(1, e.left / 2);
      while (e.acc >= rate) {
        e.acc -= rate;
        if (e.kind === 'fire') {
          this.add({ p: e.at.clone().add(new THREE.Vector3(this.r(-0.25, 0.25), 0, this.r(-0.25, 0.25))), v: new THREE.Vector3(this.r(-0.2, 0.2), this.r(1, 2.2), this.r(-0.2, 0.2)), max: this.r(0.4, 0.8), size: this.r(0.3, 0.55) * (0.4 + fade * 0.6), grow: -0.3, color: new THREE.Color(1, this.r(0.35, 0.6), 0.1), additive: true, drag: 1 });
          if (this.rnd() < 0.35) this.add({ p: e.at.clone().setY(e.at.y + 1), v: new THREE.Vector3(this.r(-0.3, 0.3), this.r(0.8, 1.4), this.r(-0.3, 0.3)), max: this.r(2, 4), size: 0.5, grow: 0.8, color: new THREE.Color(0.08, 0.08, 0.08), alpha: 0.45, drag: 0.6 });
        } else {
          const v = e.dir.clone().multiplyScalar(this.r(2.2, 3) * (0.3 + fade * 0.7)).add(new THREE.Vector3(this.r(-0.15, 0.15), this.r(-0.1, 0.2), this.r(-0.15, 0.15)));
          const col = e.kind === 'water' ? new THREE.Color(0.55, 0.7, 0.8) : new THREE.Color(0.35, 0.28, 0.12);
          this.add({ p: e.at.clone(), v, max: 0.9, size: 0.05, color: col, alpha: 0.75, gravity: 1, drag: 0.1 });
        }
      }
      if (e.left <= 0) this.emitters.splice(i, 1);
    }
    // süreli parçacıklar
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life += dt;
      if (p.life >= p.max) { this.parts[i] = this.parts[this.parts.length - 1]; this.parts.pop(); continue; }
      p.v.y += G * p.gravity * dt;
      p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.p.addScaledVector(p.v, dt);
      const gy = this.ground(p.p.x, p.p.z);
      if (p.p.y < gy) { p.p.y = gy; p.v.y *= -0.2; p.v.x *= 0.5; p.v.z *= 0.5; }
      p.size = Math.max(0.005, p.size + p.grow * dt);
    }
  }

  private stepDebris(d: Debris, dt: number, restitution: number) {
    if (d.resting) return;
    d.v.y += G * dt;
    d.p.addScaledVector(d.v, dt);
    d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
    const gy = this.ground(d.p.x, d.p.z);
    if (d.p.y <= gy) {
      d.p.y = gy;
      if (d.v.y < -0.6) {
        d.v.y = -d.v.y * restitution * this.r(0.8, 1.2);
        d.v.x *= 0.6; d.v.z *= 0.6;
        d.spin.multiplyScalar(0.6);
      } else {
        // yerde kayar, sürtünmeyle durur; kovan yan yatar
        d.v.y = 0;
        const h = Math.hypot(d.v.x, d.v.z);
        const nh = Math.max(0, h - 5 * dt);
        if (h > 0) { d.v.x *= nh / h; d.v.z *= nh / h; }
        d.spin.multiplyScalar(Math.max(0, 1 - 8 * dt));
        d.rot.x += (Math.PI / 2 - d.rot.x) * Math.min(1, 10 * dt);
        if (nh < 0.02) { d.v.set(0, 0, 0); d.resting = true; d.rot.x = Math.PI / 2; }
      }
    }
  }

  /** GPU tamponlarını güncelle (her çizim karesinde). */
  sync(): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const debris = (mesh: THREE.InstancedMesh, list: Debris[], lift: number) => {
      list.forEach((d, i) => { m.compose(d.p.clone().setY(d.p.y + lift), q.setFromEuler(d.rot), one); mesh.setMatrixAt(i, m); });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
    };
    debris(this.casingMesh, this.casings, 0.0055);
    debris(this.magMesh, this.mags, 0.035);
    let ns = 0, ng = 0;
    for (const p of this.parts) {
      const t = p.life / p.max;
      const buf = p.additive ? this.glow : this.soft;
      const i = p.additive ? ng++ : ns++;
      buf.pos[i * 3] = p.p.x; buf.pos[i * 3 + 1] = p.p.y; buf.pos[i * 3 + 2] = p.p.z;
      buf.size[i] = p.size;
      const a = p.alpha * (p.additive ? 1 - t : Math.min(1, t * 6) * (1 - t));
      buf.tint[i * 4] = p.color.r; buf.tint[i * 4 + 1] = p.color.g; buf.tint[i * 4 + 2] = p.color.b; buf.tint[i * 4 + 3] = a;
    }
    for (const [b, n] of [[this.soft, ns], [this.glow, ng]] as const) {
      const g = b.pts.geometry;
      g.setDrawRange(0, n);
      for (const k of ['position', 'size', 'tint']) (g.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
