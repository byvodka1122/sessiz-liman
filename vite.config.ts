import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  test: {
    globals: true,
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
  },
} as never);
