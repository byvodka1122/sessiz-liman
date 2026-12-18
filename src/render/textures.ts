import * as THREE from 'three';
import { mulberry32 } from '../core/rng';

/**
 * Kodla üretilen dokular (dosya yok). Node'da (testler) `document` olmadığından null döner;
 * malzemeler o zaman düz renkle çalışır.
 */
const hasDom = () => typeof document !== 'undefined';
const cache = new Map<string, THREE.Texture | null>();

function make(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number, rnd: () => number) => void, repeat = 1, srgb = true): THREE.Texture | null {
  if (!hasDom()) return null;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size, mulberry32(hashStr(key)));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Değer gürültüsü (döşenebilir), birkaç oktav. */
function noiseField(size: number, rnd: () => number, octaves = 4): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = 4 << o;
    const grid = new Float32Array(cells * cells).map(() => rnd());
    const at = (x: number, y: number) => grid[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
      const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
      out[y * size + x] += (a + (b - a) * sy) * amp;
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function paintNoise(g: CanvasRenderingContext2D, s: number, n: Float32Array, color: (v: number, x: number, y: number) => [number, number, number]) {
  const img = g.createImageData(s, s);
  for (let i = 0; i < s * s; i++) {
    const [r, gg, b] = color(n[i], i % s, (i / s) | 0);
    img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

const hex = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function concreteTexture(): THREE.Texture | null {
  return make('concrete', 256, (g, s, rnd) => {
    const n = noiseField(s, rnd, 5);
    paintNoise(g, s, n, (v) => { const k = 70 + v * 60 + (rnd() - 0.5) * 18; return [k, k * 0.98, k * 0.95]; });
    g.strokeStyle = 'rgba(20,20,20,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) { g.beginPath(); let x = rnd() * s, y = rnd() * s; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (rnd() - 0.5) * 30; y += (rnd() - 0.5) * 30; g.lineTo(x, y); } g.stroke(); }
  }, 1);
}

export function asphaltTexture(): THREE.Texture | null {
  return make('asphalt', 256, (g, s, rnd) => {
    const n = noiseField(s, rnd, 5);
    paintNoise(g, s, n, (v) => { const k = 96 + v * 30 + (rnd() < 0.04 ? 18 : 0); return [k * 0.8, k * 0.93, k * 1.06]; }); // gündüz: açık arduvaz beton
  }, 1);
}

export function woodTexture(): THREE.Texture | null {
  return make('wood', 256, (g, s, rnd) => {
    const n = noiseField(s, rnd, 3);
    const a = hex(0x6b4a2b), b = hex(0x3d2814);
    paintNoise(g, s, n, (v, x, y) => {
      const ring = Math.sin((y / s) * 60 + v * 8) * 0.5 + 0.5;
      return mix(a, b, ring * 0.7 + (x % 64 < 2 ? 0.5 : 0));
    });
  });
}

export function rustTexture(base: number): THREE.Texture | null {
  return make(`rust-${base}`, 256, (g, s, rnd) => {
    const n = noiseField(s, rnd, 5);
    const paint = hex(base), rust = hex(0x5a2e15), dark = hex(0x2a1a10);
    paintNoise(g, s, n, (v, _x, y) => {
      const r = Math.max(0, (v - 0.55) * 4) + Math.max(0, (y / s - 0.8) * 2) * v; // alt kenarlarda daha çok pas
      const c = mix(paint, rust, Math.min(1, r));
      return mix(c, dark, (rnd() - 0.5) * 0.1 + 0.05);
    });
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 0; x < s; x += 16) g.fillRect(x, 0, 3, s); // oluklu sac
  });
}

export function plasticTexture(base: number): THREE.Texture | null {
  return make(`plastic-${base}`, 128, (g, s, rnd) => {
    const n = noiseField(s, rnd, 2);
    const c = hex(base);
    paintNoise(g, s, n, (v) => mix(c, [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], v * 0.4));
  });
}

/** Mermi deliği: koyu merkez, yırtık kenar, saydam dış. Beyaz tonlu: renk örnek başına verilir. */
export function decalTexture(): THREE.Texture | null {
  return make('decal', 64, (g, s, rnd) => {
    g.clearRect(0, 0, s, s);
    const c = s / 2;
    const grad = g.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(10,10,10,1)');
    grad.addColorStop(0.18, 'rgba(25,25,25,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 12) { const r = c * (0.55 + rnd() * 0.45); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
    g.fill();
  }, 1);
}

/** Yumuşak yuvarlak leke (duman, toz, ışık parlaması için). */
export function puffTexture(): THREE.Texture | null {
  return make('puff', 64, (g, s) => {
    const c = s / 2;
    const grad = g.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }, 1);
}
