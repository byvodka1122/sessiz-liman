import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
    // headless Chromium yerel IP'leri mDNS adıyla gizler; iki sekme aynı makinede birbirini bulabilsin
    // projenin Playwright sürümü ortamdaki tarayıcıyla eşleşmiyor: hazır kurulu Chromium kullanılır
    launchOptions: { executablePath: '/opt/pw-browsers/chromium', args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
  },
  webServer: [
    {
      command: 'node scripts/peer-server.mjs',
      url: 'http://127.0.0.1:9000/sl',
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command: 'VITE_PEER_HOST=localhost VITE_PEER_PORT=9000 npx vite build && npx vite preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 120000,
    },
  ],
});
