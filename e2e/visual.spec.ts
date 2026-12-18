import { test, expect } from '@playwright/test';
import type { SlDebug } from '../src/game';

type W = { __sl?: SlDebug };
const FRAME_BUDGET_MS = 22; // 45 fps

test('night scene renders 300 bodies under 22 ms per frame', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  // ?bench=300: tek başına oyun, oyuncunun önüne 300 sandık (orta kalite)
  await page.goto('/?bench=300&quality=medium');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sl?.state), { timeout: 30_000 }).toBe('playing');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sl?.bodies ?? 0), { timeout: 30_000 }).toBeGreaterThanOrEqual(300);
  await expect(page.locator('#game')).toBeVisible();
  const sl0 = await page.evaluate(() => (window as unknown as W).__sl!);
  expect(sl0.renderer).toBe('webgl');

  await page.waitForTimeout(2000); // ısınma
  const wallMs = await page.evaluate(() => new Promise<number>((res) => {
    const times: number[] = [];
    let last = performance.now();
    const t0 = last;
    const f = () => {
      const now = performance.now();
      times.push(now - last);
      last = now;
      if (now - t0 < 3000) requestAnimationFrame(f); else res(times.reduce((a, b) => a + b, 0) / times.length);
    };
    requestAnimationFrame(f);
  }));
  const sl = await page.evaluate(() => (window as unknown as W).__sl!);
  await page.screenshot({ path: 'e2e/out/scene.png' });
  // CPU payı: çizim kapalıyken (yazılımsal GPU çekirdekleri meşgul etmesin) simülasyon + sahne güncelleme
  await page.evaluate(() => { (window as unknown as W).__sl!.skipRender = true; });
  await page.waitForTimeout(2500);
  const cpu = await page.evaluate(() => { const s = (window as unknown as W).__sl!; return { sim: s.simMs!, apply: s.applyMs! }; });
  await page.evaluate(() => { (window as unknown as W).__sl!.skipRender = false; });
  const cpuMs = cpu.sim + cpu.apply;
  const note = `GPU: ${sl.gpu}; kare: ${wallMs.toFixed(1)} ms (çizim çağrısı ${sl.renderMs!.toFixed(1)} ms, ${sl.drawCalls} çağrı); CPU payı (çizim kapalı): simülasyon adımı ${cpu.sim.toFixed(1)} ms + sahne güncelleme ${cpu.apply.toFixed(1)} ms`;
  info.annotations.push({ type: 'performance', description: note });
  console.log(note);
  expect(errors).toEqual([]);

  if (/swiftshader|llvmpipe|software/i.test(sl.gpu ?? '')) {
    // Yazılımsal GPU'da kare süresi ekran kartını değil işlemciyi ölçer: hedef doğrulanamaz.
    // Ölçülebilen kısım: bir kare başına simülasyon + sahne güncelleme, bütçenin yarısından az olmalı.
    info.annotations.push({ type: 'skip-note', description: 'Donanım GPU yok: 22 ms kare hedefi bu makinede doğrulanamadı.' });
    expect(cpuMs).toBeLessThan(FRAME_BUDGET_MS / 2);
  } else {
    expect(wallMs).toBeLessThan(FRAME_BUDGET_MS);
  }
});
