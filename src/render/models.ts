import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import type { ShapeDef } from '../sim/physics';
import type { MaterialKind } from '../sim/materials';
import { concreteTexture, plasticTexture, rustTexture, woodTexture, asphaltTexture } from './textures';

/**
 * Kodla üretilen modeller. Çok sayıda olan nesneler (varil, sandık, bariyer, palet, çit)
 * tek geometri + malzeme dizisi olarak kurulur; sahne bunları InstancedMesh ile çizer.
 */
export interface ModelDef { geo: THREE.BufferGeometry; mats: THREE.Material[] }

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

let _mats: ReturnType<typeof buildMats> | null = null;
function buildMats() {
  return {
    wood: std({ map: woodTexture(), color: 0xb89870, roughness: 0.85 }),
    woodDark: std({ map: woodTexture(), color: 0x7a6248, roughness: 0.9 }),
    concrete: std({ map: concreteTexture(), color: 0xb8b4ac, roughness: 0.95 }),
    asphalt: std({ map: asphaltTexture(), color: 0x9a9a9a, roughness: 0.92 }),
    steel: std({ color: 0x3b4146, roughness: 0.55, metalness: 0.75 }),
    darkSteel: std({ color: 0x1c2024, roughness: 0.5, metalness: 0.8 }),
    rubber: std({ color: 0x15171a, roughness: 0.9 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x9fc4d6, roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.28, depthWrite: false }),
    barrelRed: std({ map: rustTexture(0xa3241b), roughness: 0.55, metalness: 0.55 }),
    barrelBlue: std({ map: rustTexture(0x1f4f8a), roughness: 0.55, metalness: 0.55 }),
    barrelGreen: std({ map: rustTexture(0x2f5a2a), roughness: 0.55, metalness: 0.55 }),
    plasticOrange: std({ map: plasticTexture(0xe0661c), roughness: 0.45 }),
    plasticWhite: std({ map: plasticTexture(0xe8e4da), roughness: 0.45 }),
    hazard: std({ color: 0xd8b21a, roughness: 0.6 }),
  };
}
export function mats() { return (_mats ??= buildMats()); }

/** Parça ve ragdoll gibi tek tek çizilen gövdeler için malzemeye göre renk. */
export function materialFor(m: MaterialKind | undefined, kind?: string): THREE.Material {
  const M = mats();
  if (kind === 'barrelRed') return M.barrelRed;
  switch (m) {
    case 'wood': return M.wood;
    case 'concrete': return M.concrete;
    case 'plastic': return M.plasticOrange;
    case 'glass': return M.glass;
    case 'metal': return M.steel;
    default: return M.darkSteel;
  }
}

function group(parts: [THREE.BufferGeometry, number][], materials: THREE.Material[]): ModelDef {
  const geos = parts.map(([g]) => g.index ? g.toNonIndexed() : g);
  for (const g of geos) { g.deleteAttribute('uv1'); g.deleteAttribute('uv2'); }
  const geo = mergeGeometries(geos, true);
  // merge sonrası grup sırası parça sırası; her grubun malzeme indisini ayarla
  geo.groups.forEach((gr, i) => { gr.materialIndex = parts[i][1]; });
  geo.computeBoundingSphere();
  return { geo, mats: materials };
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function barrel(paint: THREE.Material): ModelDef {
  const r = 0.29, hh = 0.44;
  const body = new THREE.CylinderGeometry(r, r, hh * 2, 24, 1, true);
  const lid = new THREE.CylinderGeometry(r * 0.985, r * 0.985, 0.02, 24).translate(0, hh - 0.01, 0);
  const bottom = new THREE.CylinderGeometry(r * 0.985, r * 0.985, 0.02, 24).translate(0, -hh + 0.01, 0);
  const ribs = [-0.15, 0.15].map((y) => new THREE.TorusGeometry(r + 0.004, 0.012, 6, 24).rotateX(Math.PI / 2).translate(0, y, 0));
  const rim = new THREE.TorusGeometry(r - 0.01, 0.015, 6, 24).rotateX(Math.PI / 2).translate(0, hh, 0);
  const bung = new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8).translate(0.15, hh + 0.005, 0.05);
  return group([[body, 0], [lid, 0], [bottom, 0], [ribs[0], 0], [ribs[1], 0], [rim, 1], [bung, 1]], [paint, mats().darkSteel]);
}

function crate(): ModelDef {
  const s = 0.8, h = s / 2, t = 0.06;
  const parts: [THREE.BufferGeometry, number][] = [[box(s - 0.02, s - 0.02, s - 0.02), 0]];
  // çerçeve çıtaları her yüzde
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([box(t, s, t, sx * (h - t / 2), 0, sz * (h - t / 2)), 1]);
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) parts.push([box(s, t, t, 0, sy * (h - t / 2), sz * (h - t / 2)), 1]);
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) parts.push([box(t, t, s, sx * (h - t / 2), sy * (h - t / 2), 0), 1]);
  // çapraz destek (ön/arka)
  for (const sz of [-1, 1]) parts.push([box(s * 1.25, t, 0.02, 0, 0, sz * (h + 0.005)).rotateZ(Math.PI / 4 * sz), 1]);
  return group(parts, [mats().wood, mats().woodDark]);
}

function fence(): ModelDef {
  const parts: [THREE.BufferGeometry, number][] = [];
  for (const x of [-1.45, 0, 1.45]) parts.push([box(0.1, 1.1, 0.1, x, 0, 0), 1]);
  for (const y of [-0.35, 0.05, 0.42]) parts.push([box(3, 0.16, 0.035, 0, y, 0.035), 0]);
  return group(parts, [mats().wood, mats().woodDark]);
}

function waterBarrier(): ModelDef {
  const body = box(1.8, 0.7, 0.6, 0, -0.1, 0);
  const top = box(1.7, 0.2, 0.36, 0, 0.35, 0);
  const band = box(1.82, 0.12, 0.62, 0, 0.05, 0);
  const feet = [-0.6, 0.6].map((x) => box(0.3, 0.08, 0.64, x, -0.41, 0));
  return group([[body, 0], [top, 0], [band, 1], [feet[0], 0], [feet[1], 0]], [mats().plasticOrange, mats().plasticWhite]);
}

function concreteBarrier(): ModelDef {
  // New Jersey profili
  const s = new THREE.Shape();
  s.moveTo(-0.3, -0.45); s.lineTo(0.3, -0.45); s.lineTo(0.3, -0.33); s.lineTo(0.13, -0.15); s.lineTo(0.08, 0.45);
  s.lineTo(-0.08, 0.45); s.lineTo(-0.13, -0.15); s.lineTo(-0.3, -0.33); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 2, bevelEnabled: false }).translate(0, 0, -1).rotateY(Math.PI / 2);
  const stripe = box(2.002, 0.06, 0.17, 0, 0.36, 0);
  return group([[g, 0], [stripe, 1]], [mats().concrete, mats().hazard]);
}

function pallet(): ModelDef {
  const parts: [THREE.BufferGeometry, number][] = [];
  for (let i = 0; i < 7; i++) parts.push([box(1.2, 0.025, 0.1, 0, 0.055, -0.45 + i * 0.15), 0]);
  for (const z of [-0.45, 0, 0.45]) parts.push([box(1.2, 0.09, 0.1, 0, -0.02, z), 1]);
  for (let i = 0; i < 3; i++) parts.push([box(1.2, 0.02, 0.1, 0, -0.06, -0.45 + i * 0.45), 0]);
  return group(parts, [mats().wood, mats().woodDark]);
}

/** Örneklemeli (instanced) çizilen nesne türleri. */
export const INSTANCED_MODELS: Record<string, () => ModelDef> = {
  barrelRed: () => barrel(mats().barrelRed),
  barrelBlue: () => barrel(mats().barrelBlue),
  barrelGreen: () => barrel(mats().barrelGreen),
  crate,
  fence,
  waterBarrier,
  concreteBarrier,
  pallet,
};

const CONTAINER_COLORS = [0x1d4e7a, 0x8c2a1e, 0x2e5a34, 0xb4621c, 0x6a6e70];

/** Tek tek çizilen nesneler: konteyner, cam, kapı, parçalar, bez bebek, el bombası. */
export function singleMesh(kind: string | undefined, shape: ShapeDef, material: MaterialKind | undefined, seed: number): THREE.Object3D {
  const M = mats();
  if (kind === 'container' && shape.kind === 'box') {
    const { x, y, z } = shape.half;
    const g = new THREE.Group();
    const paint = std({ map: rustTexture(CONTAINER_COLORS[seed % CONTAINER_COLORS.length]), roughness: 0.6, metalness: 0.5 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(x * 2, y * 2, z * 2), paint));
    // kapı tarafı: dikey kilit çubukları
    for (const sz of [-0.6, -0.2, 0.2, 0.6]) g.add(new THREE.Mesh(box(0.03, y * 1.9, 0.04, x + 0.02, 0, sz * z), M.darkSteel));
    // köşe dökümleri
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) g.add(new THREE.Mesh(box(0.18, 0.12, 0.16, sx * (x - 0.08), sy * (y - 0.05), sz * (z - 0.07)), M.darkSteel));
    return g;
  }
  if (kind === 'glassPane' && shape.kind === 'box') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(shape.half.x * 2, shape.half.y * 2, shape.half.z * 2), M.glass);
    m.castShadow = false;
    return m;
  }
  if (kind === 'door' && shape.kind === 'box') {
    const { x, y, z } = shape.half;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(x * 2, y * 2, z * 2), std({ map: rustTexture(0x4a5258), roughness: 0.6, metalness: 0.6 })));
    for (let i = -6; i <= 6; i++) g.add(new THREE.Mesh(box(x * 2 + 0.02, 0.02, z * 2, 0, (i / 6.5) * y, 0), M.darkSteel)); // panjur çizgileri
    return g;
  }
  return new THREE.Mesh(shapeGeometry(shape), kind === 'ragdoll' ? militiaCloth(seed) : kind === 'grenade' ? std({ color: 0x3a4a2a, roughness: 0.6 }) : materialFor(material, kind));
}

export function shapeGeometry(shape: ShapeDef): THREE.BufferGeometry {
  switch (shape.kind) {
    case 'box': return new THREE.BoxGeometry(shape.half.x * 2, shape.half.y * 2, shape.half.z * 2);
    case 'cylinder': return new THREE.CylinderGeometry(shape.radius, shape.radius, shape.halfHeight * 2, 16);
    case 'capsule': return new THREE.CapsuleGeometry(shape.radius, shape.halfHeight * 2, 4, 8);
    case 'ball': return new THREE.SphereGeometry(shape.radius, 10, 8);
    case 'convex': {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < shape.points.length; i += 3) pts.push(new THREE.Vector3(shape.points[i], shape.points[i + 1], shape.points[i + 2]));
      try { return new ConvexGeometry(pts); } catch { return new THREE.BoxGeometry(0.1, 0.1, 0.1); }
    }
  }
}

function militiaCloth(seed: number) {
  const c = [0x5b5444, 0x4a4f3a, 0x6a5a48][seed % 3];
  return std({ color: c, roughness: 0.9 });
}

/** Sahne zemini ve sabit yapılar için malzeme. */
export function staticMaterial(tag: string, material: MaterialKind): THREE.Material {
  const M = mats();
  if (tag === 'ground') return M.asphalt;
  if (tag === 'pier' || tag === 'rail' || tag === 'shelf') return M.woodDark;
  return material === 'wood' ? M.wood : M.concrete;
}

// ── insan figürü ───────────────────────────────────────────────────────────
export interface Figure { root: THREE.Group; hips: THREE.Object3D; legL: THREE.Object3D; legR: THREE.Object3D; armL: THREE.Object3D; armR: THREE.Object3D; torso: THREE.Object3D; phase: number }

/** Köşe renkli parça: birleştirilince tek malzeme, tek çizim çağrısı. */
function tinted(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const n = ng.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  ng.deleteAttribute('uv');
  return ng;
}

const figMat = () => (_figMat ??= std({ vertexColors: true, roughness: 0.85, metalness: 0.1 }));
let _figMat: THREE.MeshStandardMaterial | null = null;
const figCache = new Map<string, { torso: THREE.BufferGeometry; leg: THREE.BufferGeometry; arm: THREE.BufferGeometry }>();

function figureGeometry(kind: 'operator' | 'operator2' | 'militia', seed: number) {
  const key = `${kind}-${seed % 3}`;
  const hit = figCache.get(key);
  if (hit) return hit;
  const cloth = kind === 'militia' ? [0x5b5444, 0x4a4f3a, 0x6a5a48][seed % 3] : kind === 'operator' ? 0xcfd2d3 : 0xc4ad84;
  const vest = kind === 'militia' ? [0x2e3a4f, 0x3b3328, 0x283028][seed % 3] : kind === 'operator' ? 0x25282b : 0x3a382c;
  const skin = [0xc9a07e, 0xa47a58, 0x8a6446][seed % 3];
  const helmet = kind === 'militia' ? 0x1f1f1f : kind === 'operator' ? 0xf2f2ef : 0xb89c6c;
  const steel = 0x1c2024;
  const parts = [
    tinted(new THREE.CapsuleGeometry(0.17, 0.32, 3, 8).scale(1.15, 1, 0.75).translate(0, 0.28, 0), cloth),
    tinted(new THREE.BoxGeometry(0.36, 0.34, 0.26).translate(0, 0.3, 0), vest),
    tinted(new THREE.SphereGeometry(0.11, 12, 10).translate(0, 0.68, 0), skin),
    tinted(new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.7, 0), helmet),
    // tüfek: gövde, şarjör, namlu
    tinted(box(0.05, 0.08, 0.55, 0.12, 0.4, 0.37), steel),
    tinted(box(0.03, 0.12, 0.05, 0.12, 0.32, 0.37), steel),
    tinted(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8).rotateX(Math.PI / 2).translate(0.12, 0.41, 0.77), steel),
  ];
  const torso = mergeGeometries(parts)!;
  const leg = tinted(new THREE.CapsuleGeometry(0.075, 0.72, 3, 6).translate(0, -0.36 - 0.075, 0), cloth);
  const arm = tinted(new THREE.CapsuleGeometry(0.06, 0.5, 3, 6).translate(0, -0.25 - 0.06, 0), cloth);
  const g = { torso, leg, arm };
  figCache.set(key, g);
  return g;
}

/** Basit eklemli figür (operatör ya da milis) + tüfek: 5 çizim çağrısı. Kök: ayak hizası, +z ileri. */
export function figure(kind: 'operator' | 'operator2' | 'militia', seed = 0): Figure {
  const g = figureGeometry(kind, seed);
  const m = figMat();
  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.92; root.add(hips);
  const torso = new THREE.Mesh(g.torso, m); hips.add(torso);
  const limb = (geo: THREE.BufferGeometry) => { const pivot = new THREE.Mesh(geo, m); return pivot; };
  const legL = limb(g.leg), legR = limb(g.leg);
  legL.position.set(-0.1, 0, 0); legR.position.set(0.1, 0, 0);
  hips.add(legL, legR);
  const armL = limb(g.arm), armR = limb(g.arm);
  armL.position.set(-0.24, 0.48, 0); armR.position.set(0.24, 0.48, 0);
  armL.rotation.x = -1.2; armR.rotation.x = -1.3; armL.rotation.z = -0.5; armR.rotation.z = 0.1;
  torso.add(armL, armR);
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return { root, hips, legL, legR, armL, armR, torso, phase: 0 };
}

/** Yürüme/çömelme duruşu. speed m/s. */
export function poseFigure(f: Figure, speed: number, stance: string, dt: number): void {
  const crouch = stance === 'crouch' || stance === 'slide';
  const moving = Math.min(1, speed / 2.5);
  // adım sıklığı hızla artar; koşuda daha uzun ve hızlı adım
  f.phase += dt * Math.min(13, 3 + speed * 1.9) * (speed > 0.15 ? 1 : 0);
  const s = Math.sin(f.phase), c = Math.cos(f.phase);
  const swing = moving * (speed > 5 ? 1.0 : 0.75);
  f.legL.rotation.x = s * swing - (crouch ? 1.1 : 0);
  f.legR.rotation.x = -s * swing - (crouch ? 1.1 : 0);
  // gövde her adımda hafifçe iner-kalkar ve yana sallanır
  f.hips.position.y = (crouch ? 0.6 : 0.92) + Math.abs(c) * 0.05 * moving;
  f.hips.rotation.z = s * 0.06 * moving;
  f.torso.rotation.x = crouch ? 0.35 : speed > 5 ? 0.28 : 0.05 + 0.05 * moving;
  f.torso.rotation.y = -s * 0.12 * moving;
  // tüfeği tutan kollar adımla birlikte hafifçe sallanır
  f.armL.rotation.x = -1.2 + c * 0.12 * moving;
  f.armR.rotation.x = -1.3 - c * 0.12 * moving;
}
