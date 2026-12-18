import { test, expect, type Browser, type Page } from '@playwright/test';
import type { SlDebug } from '../src/game';
import type { SlTestApi } from '../src/debugapi';

// Yerel bağlantı sunucusu + iki sayfa. Sayfalar ?debug=1 ile test arabirimini (window.__slDebug) açar;
// katılan ?lag=150 ile iki yönde 150 ms gecikmeyle oynar.
type W = { __sl?: SlDebug; __slDebug?: SlTestApi };
const FRAME_BUDGET_MS = 22;

async function open(browser: Browser, query: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 320 } });
  const p = await ctx.newPage();
  await p.goto(`/?quality=low&debug=1${query}`);
  return p;
}
const sl = (p: Page) => p.evaluate(() => (window as unknown as W).__sl!);
const api = <T>(p: Page, fn: (a: SlTestApi) => T) => p.evaluate(`(${fn.toString()})(window.__slDebug)`) as Promise<T>;
const events = async (p: Page, t: string) => ((await sl(p)).events?.[t] ?? 0);

test('co-op: red barrel chain is identical on both screens, door opens together, guest frame budget at 150 ms lag', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  const host = await open(browser, '');
  const guest = await open(browser, '&lag=150');
  for (const p of [host, guest]) p.on('pageerror', (e) => errors.push(String(e)));

  await host.getByRole('button', { name: 'Oda kur' }).click();
  await expect(host.locator('#room-code')).toHaveText(/^[A-Z2-9]{6}$/, { timeout: 15_000 });
  const code = (await host.locator('#room-code').textContent())!;
  await guest.getByRole('button', { name: 'Katıl' }).first().click();
  await guest.locator('#join-code').fill(code);
  await guest.locator('#join-go').click();
  await host.locator('#briefing').getByRole('button', { name: 'Başla' }).click({ timeout: 20_000 });
  await guest.locator('#briefing').getByRole('button', { name: 'Başla' }).click({ timeout: 20_000 });
  await expect.poll(async () => (await sl(guest)).players.length, { timeout: 20_000 }).toBe(2);

  // konteyner sahası: düşmanlar sahneden alınır (sonuç belirlenimli olsun), kırmızı varilin etrafına 3 boş varil
  await api(host, (a) => { a.jumpTo('containers'); a.killEnemies(); });
  const red = await api(host, (a) => a.nearest('barrelRed', 6, -11.5));
  expect(red).not.toBeNull();
  const ids = await api(host, (a) => [a.spawn('barrel', 4.4, -11.5, false), a.spawn('barrel', 6, -9.9, false), a.spawn('barrel', 6.4, -13.1, false)]);
  await api(host, (a) => { a.teleport(0, 0, -21); a.teleport(1, 13.5, -11.5); });
  await expect.poll(async () => (await api(guest, (a) => a.bodies())).filter((b) => ['barrel', 'barrelRed'].includes(b.kind)).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
  await host.waitForTimeout(1500);
  const start = await api(host, (a) => a.bodies());

  // katılan kırmızı varile ateş eder → sızar, tutuşur, patlar
  const target = start.find((b) => b.id === red!.id)!;
  await guest.evaluate(([x, z]) => { const a = (window as unknown as W).__slDebug!; a.aimAt(x, 0.44, z); a.hold(1); }, [target.p.x, target.p.z]);
  await expect.poll(() => events(host, 'leak'), { timeout: 20_000 }).toBeGreaterThan(0);
  await api(guest, (a) => a.hold(0));
  await expect.poll(() => events(host, 'explode'), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => events(guest, 'explode'), { timeout: 10_000 }).toBeGreaterThan(0);

  // parçalar ve variller dursun; iki ekranda da aynı yerde olmalılar (±5 cm)
  // yuvarlanan variller dursun: 500 ms arayla iki ölçüm 1 cm'den az farklı olana dek bekle
  const pos = async () => Object.fromEntries((await api(host, (a) => a.bodies())).filter((b) => ids.includes(b.id)).map((b) => [b.id, b.p]));
  await expect.poll(async () => {
    const a = await pos(); await host.waitForTimeout(500); const b = await pos();
    return Math.max(...ids.map((id) => (a[id] && b[id] ? Math.hypot(a[id].x - b[id].x, a[id].y - b[id].y, a[id].z - b[id].z) : 1)));
  }, { timeout: 30_000, intervals: [500] }).toBeLessThan(0.01);
  await host.waitForTimeout(1000);
  const hostEnd = await api(host, (a) => a.bodies());
  const guestEnd = await api(guest, (a) => a.bodies());
  for (const id of ids) {
    const h = hostEnd.find((b) => b.id === id)!, g = guestEnd.find((b) => b.id === id)!, s = start.find((b) => b.id === id)!;
    expect(h, `host barrel ${id}`).toBeTruthy();
    expect(g, `guest barrel ${id}`).toBeTruthy();
    expect(Math.hypot(h.p.x - s.p.x, h.p.z - s.p.z), `barrel ${id} was thrown`).toBeGreaterThan(0.1);
    expect(Math.hypot(h.p.x - g.p.x, h.p.y - g.p.y, h.p.z - g.p.z), `barrel ${id} same on both`).toBeLessThan(0.05);
  }

  // depo kapısı: ikisi birlikte E
  await api(host, (a) => { a.jumpTo('door'); a.killEnemies(); a.teleport(0, 28.9, 9.5); a.teleport(1, 28.9, 10.5); });
  await host.waitForTimeout(800);
  await api(host, (a) => a.hold(128));
  await api(guest, (a) => a.hold(128));
  await expect.poll(() => events(host, 'door'), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect.poll(() => events(guest, 'door'), { timeout: 10_000 }).toBeGreaterThan(0);
  await api(host, (a) => a.hold(0));
  await api(guest, (a) => a.hold(0));

  // katılanın kare süresi (150 ms gecikme altında)
  const wallMs = await guest.evaluate(() => new Promise<number>((res) => {
    const ts: number[] = []; let last = performance.now(); const t0 = last;
    const f = () => { const n = performance.now(); ts.push(n - last); last = n; if (n - t0 < 2000) requestAnimationFrame(f); else res(ts.reduce((a, b) => a + b, 0) / ts.length); };
    requestAnimationFrame(f);
  }));
  const g = await sl(guest);
  await guest.evaluate(() => { (window as unknown as W).__sl!.skipRender = true; });
  await guest.waitForTimeout(2500);
  const cpu = await guest.evaluate(() => { const s = (window as unknown as W).__sl!; return s.simMs! + s.applyMs!; });
  await guest.evaluate(() => { (window as unknown as W).__sl!.skipRender = false; });
  info.annotations.push({ type: 'performance', description: `katılan, GPU: ${g.gpu}; kare ${wallMs.toFixed(1)} ms; CPU payı (çizim kapalı) ${cpu.toFixed(1)} ms` });
  if (/swiftshader|llvmpipe|software/i.test(g.gpu ?? '')) expect(cpu).toBeLessThan(FRAME_BUDGET_MS / 2);
  else expect(wallMs).toBeLessThan(FRAME_BUDGET_MS);
  expect(errors).toEqual([]);
});
