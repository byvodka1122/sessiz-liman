import type { Vec3 } from '../sim/physics';
import { propDef, type PropKind } from './props';
import type { LevelDef, LevelEnemy, LevelProp, LevelStatic } from './leveldef';

/**
 * Birinci bölüm, "İskele". Yaklaşık 120×80 m.
 * Güney (z < −30) deniz; batıda bot iskelesi. Ortada konteyner sahası, doğuda depo.
 * Bütün yerleşim kodla yazılır (model dosyası yok); siper noktaları nesnelerden üretilir.
 */

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const box = (at: Vec3, half: Vec3, material: LevelStatic['material'], tag: string, yaw = 0): LevelStatic => ({ at, half, material, tag, yaw });

// ── yapılar ─────────────────────────────────────────────────────────────
const statics: LevelStatic[] = [
  box(v(0, -0.5, 5), v(60, 0.5, 35), 'concrete', 'ground'),
  box(v(-40, -0.25, -35), v(4, 0.25, 5), 'wood', 'pier'),
  // dış sınır
  box(v(0, 1.5, 40.25), v(60.5, 1.5, 0.25), 'concrete', 'wall'),
  box(v(-60.25, 1.5, 5), v(0.25, 1.5, 35), 'concrete', 'wall'),
  box(v(60.25, 1.5, 5), v(0.25, 1.5, 35), 'concrete', 'wall'),
  // rıhtım duvarı ve iskele korkulukları (1.5 m: üstünden atlanmaz)
  box(v(-52.125, 0.75, -30.25), v(7.875, 0.75, 0.25), 'concrete', 'seawall'),
  box(v(12.125, 0.75, -30.25), v(47.875, 0.75, 0.25), 'concrete', 'seawall'),
  box(v(-44.25, 0.75, -35.25), v(0.25, 0.75, 5), 'wood', 'rail'),
  box(v(-35.75, 0.75, -35.25), v(0.25, 0.75, 5), 'wood', 'rail'),
  box(v(-40, 0.75, -40.25), v(4.5, 0.75, 0.25), 'wood', 'rail'),
  // depo: x 30..56, z −10..30, duvar 5 m; batıda kapı (z 8.5..11.5), güneyde üç pencere
  box(v(30, 2.5, -0.75), v(0.25, 2.5, 9.25), 'concrete', 'wall'),
  box(v(30, 2.5, 20.75), v(0.25, 2.5, 9.25), 'concrete', 'wall'),
  box(v(30, 4, 10), v(0.25, 1, 1.5), 'concrete', 'wall'),
  box(v(56, 2.5, 10), v(0.25, 2.5, 20.25), 'concrete', 'wall'),
  box(v(43, 2.5, 30), v(13.25, 2.5, 0.25), 'concrete', 'wall'),
  box(v(43, 0.5, -10), v(13, 0.5, 0.25), 'concrete', 'wall'),
  box(v(43, 3.6, -10), v(13, 1.4, 0.25), 'concrete', 'wall'),
  box(v(32.625, 1.6, -10), v(2.625, 0.6, 0.25), 'concrete', 'wall'),
  box(v(39.5, 1.6, -10), v(2.75, 0.6, 0.25), 'concrete', 'wall'),
  box(v(46.5, 1.6, -10), v(2.75, 0.6, 0.25), 'concrete', 'wall'),
  box(v(53.375, 1.6, -10), v(2.625, 0.6, 0.25), 'concrete', 'wall'),
  // depo rafları
  box(v(40, 1.5, 0), v(4, 1.5, 0.5), 'wood', 'shelf'),
  box(v(40, 1.5, 20), v(4, 1.5, 0.5), 'wood', 'shelf'),
  box(v(50, 1.5, 4), v(0.5, 1.5, 3), 'wood', 'shelf'),
];

// ── nesneler ────────────────────────────────────────────────────────────
const p = (kind: PropKind, x: number, z: number, yaw = 0, full?: boolean, y?: number): LevelProp => {
  const h = propDef(kind, v(0, 0, 0), 0).shape;
  const half = h.kind === 'box' ? h.half.y : h.kind === 'cylinder' ? h.halfHeight : 0.4;
  return { kind, at: v(x, y ?? half, z), yaw, full };
};
const Q = Math.PI / 2;

const props: LevelProp[] = [
  // iniş bölgesi
  p('crate', -50, -22), p('crate', -49.1, -22), p('crate', -49.55, -22, 0.2, undefined, 1.21),
  p('pallet', -46, -17), p('barrel', -54, -15), p('barrel', -53.4, -15.5), p('barrel', -31, -23, 0, false),
  p('fence', -38, -18), p('concreteBarrier', -44, -23), p('waterBarrier', -30, -16, Q),
  // iskele çıkışının batısında atış köşesi (yolu kapatmaz): çitler, boş su bariyerleri, boş variller, beton bariyer
  p('fence', -54, -25.4), p('fence', -50.6, -25.4),
  p('waterBarrier', -57, -27.6, 0, false), p('waterBarrier', -55.2, -27.6, 0, false),
  p('barrel', -52.6, -27.9, 0, false), p('barrel', -51.9, -27.3, 0, false), p('barrel', -51.1, -28, 0, false),
  p('concreteBarrier', -48.4, -27.6), p('crate', -47, -26.4),
  // konteyner sahası
  p('container', -15, -18), p('container', 2, -18), p('container', -15, -6), p('container', 14, -6),
  p('container', -4, 6), p('container', 16, 8), p('container', 22, -16, Q),
  p('barrelRed', -8, -12.6), p('barrelRed', -7.3, -12.9), p('barrelRed', 6, -11.5), p('barrelRed', 9, 0.5),
  p('barrelRed', -12, 1), p('barrelRed', 18, -1.5), p('barrelRed', 1, 12),
  p('barrel', -5, -24), p('barrel', 11, -24), p('barrel', 11.6, -23.6), p('barrel', -20, 10),
  p('waterBarrier', -1, -12), p('waterBarrier', 8, -1.5, 0.3), p('waterBarrier', -10, 12), p('waterBarrier', 12, 2, Q),
  p('concreteBarrier', -18, -11.5), p('concreteBarrier', 3, 0), p('concreteBarrier', 12, 13), p('concreteBarrier', 18, -24), p('concreteBarrier', -21, -1, Q),
  p('fence', -20, 4, Q), p('fence', 6, -24),
  p('crate', -12, -12.4), p('crate', -11.1, -12.4), p('crate', 15, 2.5), p('crate', -3, 12.5), p('crate', 24, 4), p('crate', 5, -13),
  p('pallet', 0, -1.5), p('pallet', -6, 10),
  // depo
  p('glassPane', 36, -10, 0, undefined, 1.6), p('glassPane', 43, -10, 0, undefined, 1.6), p('glassPane', 50, -10, 0, undefined, 1.6),
  p('crate', 35, 4), p('crate', 35.9, 4), p('crate', 46, 14), p('crate', 46, 15),
  p('barrel', 54, -7), p('barrelRed', 45, 25), p('pallet', 38, 26),
];

// ── düşmanlar (25: 17 tüfekli, 5 pompalı, 3 keskin nişancı) ─────────────
const e = (kind: LevelEnemy['kind'], zone: LevelEnemy['zone'], x: number, z: number, patrol: [number, number][] = []): LevelEnemy =>
  ({ kind, zone, at: v(x, 0, z), patrol: patrol.map(([px, pz]) => v(px, 0, pz)) });

const enemies: LevelEnemy[] = [
  e('rifleman', 'landing', -48, -19, [[-48, -19], [-34, -19]]),
  e('rifleman', 'landing', -33, -14, [[-33, -14], [-33, -24]]),
  e('shotgunner', 'landing', -56, -20),
  e('rifleman', 'landing', -27, -20, [[-27, -20], [-27, -14]]),

  e('rifleman', 'containers', -10, -12, [[-10, -12], [8, -12]]),
  e('rifleman', 'containers', 0, -22, [[0, -22], [-20, -22]]),
  e('rifleman', 'containers', 10, -10),
  e('rifleman', 'containers', -18, -2, [[-18, -2], [-18, 10]]),
  e('rifleman', 'containers', 5, 3, [[5, 3], [5, 12]]),
  e('rifleman', 'containers', 17, 0),
  e('rifleman', 'containers', -8, 8),
  e('rifleman', 'containers', 24, -24, [[24, -24], [24, -6]]),
  e('rifleman', 'containers', 14, 12),
  e('rifleman', 'containers', -22, -24),
  e('shotgunner', 'containers', 2, -8),
  e('shotgunner', 'containers', 20, 4),
  e('sniper', 'containers', -15, 14),
  e('sniper', 'containers', 8, 15),

  e('rifleman', 'warehouse', 38, 8, [[38, 8], [38, 14]]),
  e('rifleman', 'warehouse', 52, -4),
  e('rifleman', 'warehouse', 44, 26, [[44, 26], [34, 26]]),
  e('rifleman', 'warehouse', 34, -6),
  e('shotgunner', 'warehouse', 47, 10),
  e('shotgunner', 'warehouse', 36, 16),
  e('sniper', 'warehouse', 54, 28),
];

// ── siper noktaları: siper olabilecek her nesnenin iki yanına ────────────
const COVER_KINDS = new Set<PropKind>(['concreteBarrier', 'waterBarrier', 'crate', 'fence', 'barrel', 'container']);
const OFFSET = 0.65; // nesne yüzeyinden gövde merkezine

interface Rect { at: Vec3; hx: number; hz: number; yaw: number }
const rects: Rect[] = [
  ...statics.filter((s) => s.tag !== 'ground' && s.tag !== 'pier').map((s) => ({ at: s.at, hx: s.half.x, hz: s.half.z, yaw: s.yaw ?? 0 })),
  ...props.map((pr) => {
    const sh = propDef(pr.kind, pr.at, pr.yaw).shape;
    const hx = sh.kind === 'box' ? sh.half.x : sh.kind === 'cylinder' ? sh.radius : 0.3;
    const hz = sh.kind === 'box' ? sh.half.z : sh.kind === 'cylinder' ? sh.radius : 0.3;
    return { at: pr.at, hx, hz, yaw: pr.yaw };
  }),
];
const inside = (pt: Vec3, r: Rect, pad: number) => {
  const dx = pt.x - r.at.x, dz = pt.z - r.at.z, c = Math.cos(r.yaw), s = Math.sin(r.yaw);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) < r.hx + pad && Math.abs(lz) < r.hz + pad;
};
const local = (r: Rect, lx: number, lz: number): Vec3 => {
  const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
  return v(r.at.x + lx * c + lz * s, 0, r.at.z - lx * s + lz * c);
};

function coverPointsFor(): Vec3[] {
  const out: Vec3[] = [];
  const sources: Rect[] = [
    ...props.filter((pr) => COVER_KINDS.has(pr.kind)).map((pr) => rects[statics.filter((s) => s.tag !== 'ground' && s.tag !== 'pier').length + props.indexOf(pr)]),
    ...statics.filter((s) => s.tag === 'shelf').map((s) => ({ at: s.at, hx: s.half.x, hz: s.half.z, yaw: s.yaw ?? 0 })),
  ];
  for (const r of sources) {
    const xs: number[] = [];
    if (r.hx > 1.5) for (let x = -r.hx + 0.6; x <= r.hx - 0.6 + 1e-6; x += 2.5) xs.push(x);
    else xs.push(0);
    for (const sz of [1, -1]) for (const x of xs) out.push(local(r, x, sz * (r.hz + OFFSET)));
    if (r.hx > 1.5) for (const sx of [1, -1]) out.push(local(r, sx * (r.hx + OFFSET), 0));
  }
  return out.filter((pt) =>
    Math.abs(pt.x) < 59.4 && pt.z > -29.4 && pt.z < 39.4 &&
    !rects.some((r) => inside(pt, r, 0.3)) &&
    !out.some((q) => q !== pt && q.x === pt.x && q.z === pt.z && out.indexOf(q) < out.indexOf(pt)));
}

export const ISKELE: LevelDef = {
  name: 'İskele',
  size: { x: 60, z: 40 },
  statics,
  props,
  enemies,
  coverPoints: coverPointsFor(),
  door: { at: v(30, 1.5, 10), half: v(0.12, 1.5, 1.5), yaw: 0 },
  checkpoints: {
    landing: [v(-40.8, 0, -38), v(-39.2, 0, -38)],
    containers: [v(-24, 0, -28), v(-24, 0, -26.5)],
    door: [v(26, 0, 9), v(26, 0, 11)],
    warehouse: [v(33, 0, 9), v(33, 0, 11)],
  },
  triggers: {
    containers: { at: v(-24, 0, -27.5), radius: 4 },
    door: { at: v(27, 0, 10), radius: 5 },
    radio: { at: v(52, 0, 25.5), radius: 2 },
  },
  objectives: {
    landing: 'İskeleden sessizce karaya çık',
    containers: 'Konteyner sahasını geç, depoya ulaş',
    door: 'Depo kapısını birlikte zorla (E)',
    warehouse: 'Depoda keşif ekibinin telsizini bul (E)',
    done: 'Görev tamamlandı',
  },
  dialogue: {
    landing: [
      { who: 'Merkez', line: 'Kuzgun, Atmaca: bot sizi bıraktı. Keşif ekibinin son sinyali iskeledeki depodan geldi.' },
      { who: 'Atmaca', line: 'Susturucular takılı. Sessiz ilerleyelim.' },
      { who: 'Kuzgun', line: 'Anlaşıldı. Ben öndeyim, sen arkamı kolla.' },
    ],
    containers: [
      { who: 'Merkez', line: 'Konteyner sahasına girdiniz. Milis burada kalabalık; gürültü yaparsanız hepsi üstünüze gelir.' },
      { who: 'Atmaca', line: 'Kırmızı varillerin içi dolu. Biri delinirse uzak dur.' },
      { who: 'Kuzgun', line: 'Ya da onları bizim için kullan.' },
    ],
    door: [
      { who: 'Kuzgun', line: 'Depo kapısı paslanmış, tek başına açılmaz.' },
      { who: 'Atmaca', line: 'Yanına geliyorum. Üç deyince yüklen.' },
    ],
    warehouse: [
      { who: 'Merkez', line: 'İçerideyiz. Ekip bir telsiz bırakmış olmalı, sinyal hâlâ geliyor.' },
    ],
    done: [
      { who: 'Telsiz kaydı', line: '...burası Keşif Bir... bizi yakaladılar... fenere götürüyorlar...' },
      { who: 'Telsiz kaydı', line: '...ışık her on saniyede bir yanıyor... oradayız... gelin...' },
      { who: 'Merkez', line: 'Deniz feneri. Bir sonraki hedefiniz orası. İyi iş çıkardınız, Kuzgun, Atmaca.' },
    ],
  },
  route: [v(-40, 0, -38), v(-40, 0, -27.5), v(27, 0, -27.5), v(27, 0, 10), v(28.9, 0, 10), v(33, 0, 10), v(45, 0, 10), v(52, 0, 10), v(52, 0, 24)],
};
