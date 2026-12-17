import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Comprobación explícita de lectura. Sin el setup de la suite, que prepara datos de prueba.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '..'), 'server-only': path.resolve(__dirname, '../tests/mocks/server-only.ts') } },
  test: { include: [process.env.ADS_CHECK_MODE==='paused'?'scripts/ads-test.paused.ts':'scripts/ads-test.check.ts'], testTimeout: 90000, setupFiles: [] },
});
