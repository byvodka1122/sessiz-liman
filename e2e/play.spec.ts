import { test, expect } from '@playwright/test';
import type { SlDebug } from '../src/game';

type W = { __sl?: SlDebug };

test('single player: menu → briefing → game, first radio line and objective', async ({ browser }) => {
  // GPU'suz makinede yazılımsal çizim döngüyü yavaşlatmasın: küçük pencere, düşük kalite
  const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Oda kur' }).click();
  await expect(page.locator('#room-code')).toHaveText(/^[A-Z2-9]{6}$/, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Arkadaşını beklemeden başla' }).click();

  const brief = page.locator('#briefing');
  await expect(brief).toBeVisible();
  await expect(brief).toContainText('İskele');
  await brief.getByRole('button', { name: 'Başla' }).click();
  await expect(brief).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sl?.state), { timeout: 15_000 }).toBe('playing');

  await expect(page.locator('#hud-objective')).toHaveText('İskeleden sessizce karaya çık', { timeout: 10_000 });
  await expect(page.locator('#dialogue')).toContainText('bot sizi bıraktı', { timeout: 10_000 });
  await expect(page.locator('#dialogue')).toContainText('Merkez');

  // komut dosyasıyla girdi: karaya doğru yürü, Tab ile haritayı aç/kapat
  await page.locator('#game').click({ position: { x: 320, y: 80 } });
  await page.keyboard.down('s');
  await page.waitForTimeout(800);
  await page.keyboard.up('s');
  await page.keyboard.down('Tab');
  await expect(page.locator('#hud-map')).toBeVisible();
  await page.keyboard.up('Tab');
  await expect(page.locator('#hud-map')).toBeHidden();
  expect(await page.locator('#hud-ammo').textContent()).toMatch(/^\d+ \/ \d+$/);
  expect(errors).toEqual([]);
});

test('mission end shows the results screen with stats', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
  const page = await ctx.newPage();
  // ?debugStep=warehouse: tek başına oyun, depoda başlar; telsize E ile ulaşınca görev biter
  await page.goto('/?quality=low&debugStep=warehouse');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sl?.state), { timeout: 15_000 }).toBe('playing');
  await page.evaluate(() => (window as unknown as { __slFinish?: () => void }).__slFinish?.());
  const res = page.locator('#results');
  await expect(res).toBeVisible({ timeout: 20_000 }); // son telsiz satırları için 4 s bekler
  await expect(res).toContainText('Süre');
  await expect(res).toContainText('İsabet oranı');
  await expect(res).toContainText('Yıkılan nesne');
  await expect(res.getByRole('button', { name: 'Tekrar oyna' })).toBeVisible();
});
