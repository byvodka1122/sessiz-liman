import { test, expect, type Browser, type Page } from '@playwright/test';

// Yerel bağlantı sunucusu (scripts/peer-server.mjs) ve VITE_PEER_HOST=localhost ile kurulmuş önizleme üzerinde çalışır.

import type { SlDebug as SlState } from '../src/game';


// Bu testler ağı ölçer, çizimi değil: GPU'suz makinede yazılımsal çizim döngüyü yavaşlatmasın diye
// küçük pencere ve düşük kalite.
async function page(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 320 } });
  const p = await ctx.newPage();
  await p.goto('/?quality=low');
  return p;
}

async function createRoom(host: Page): Promise<string> {
  await host.getByRole('button', { name: 'Oda kur' }).click();
  const code = host.locator('#room-code');
  await expect(code).toHaveText(/^[A-Z2-9]{6}$/, { timeout: 15_000 });
  return (await code.textContent())!;
}

async function join(guest: Page, code: string) {
  await guest.getByRole('button', { name: 'Katıl' }).first().click();
  await guest.locator('#join-code').fill(code);
  await guest.locator('#join-go').click();
}

/** Brifing ekranında "Başla" (host lobide arkadaşını bekliyorsa ya da katılan bağlandıysa). */
async function start(p: Page) {
  await p.locator('#briefing').getByRole('button', { name: 'Başla' }).click({ timeout: 20_000 });
}

const playerCount = (p: Page) => p.evaluate(() => (window as unknown as { __sl?: SlState }).__sl?.players.length ?? 0);
const slot1 = (p: Page) => p.evaluate(() => (window as unknown as { __sl: SlState }).__sl.players.find((q) => q.slot === 1)!.p);

test('host creates room and guest joins', async ({ browser }) => {
  const host = await page(browser);
  const code = await createRoom(host);
  const guest = await page(browser);
  await join(guest, code);
  await start(host); // host lobide: arkadaş katılınca brifing, "Başla" ile operasyon
  await start(guest);
  await expect.poll(() => playerCount(guest), { timeout: 20_000 }).toBe(2);
  await expect.poll(() => playerCount(host), { timeout: 5_000 }).toBe(2);

  const before = await slot1(host);
  await guest.locator('#game').click({ position: { x: 240, y: 60 } });
  // başlangıç iskelenin ucunda: W (ekranın üstü) korkuluğa çıkar, S karaya doğru açık
  await guest.keyboard.down('s');
  await guest.waitForTimeout(1000);
  await guest.keyboard.up('s');
  await guest.waitForTimeout(500);
  const after = await slot1(host);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThanOrEqual(2);
});

test('join timeout message', async ({ browser }) => {
  const guest = await page(browser);
  const t0 = Date.now();
  await join(guest, 'ZZZZZZ');
  await expect(guest.locator('#msg')).toHaveText('Oda bulunamadı. Kodu kontrol et.', { timeout: 10_000 });
  expect(Date.now() - t0).toBeLessThan(10_000);
  expect(await guest.evaluate(() => (window as unknown as { __sl?: SlState }).__sl?.state)).toBe('menu');
});

test('guest reconnects with same code', async ({ browser }) => {
  const host = await page(browser);
  const code = await createRoom(host);
  const g1 = await page(browser);
  await join(g1, code);
  await start(host);
  await expect.poll(() => playerCount(host), { timeout: 20_000 }).toBe(2);
  await g1.context().close();
  await expect.poll(() => playerCount(host), { timeout: 20_000 }).toBe(1);
  expect(await host.evaluate(() => (window as unknown as { __sl: SlState }).__sl.state)).toBe('playing');

  const g2 = await page(browser);
  await join(g2, code);
  await expect.poll(() => playerCount(g2), { timeout: 20_000 }).toBe(2);
  await expect.poll(() => playerCount(host), { timeout: 5_000 }).toBe(2);
});

test("host leaves → guest sees 'Oda kapandı.'", async ({ browser }) => {
  const host = await page(browser);
  const code = await createRoom(host);
  const guest = await page(browser);
  await join(guest, code);
  await start(host);
  await expect.poll(() => playerCount(guest), { timeout: 20_000 }).toBe(2);
  await host.close({ runBeforeUnload: true });
  await expect(guest.locator('#msg')).toHaveText('Oda kapandı.', { timeout: 15_000 });
});
