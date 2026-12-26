import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Cuenta DEMO de SEO v2: sembrar, ver o borrar (docs/seo/SEO-V2-DEMO.md). Sin el setup de la suite.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '..'), 'server-only': path.resolve(__dirname, '../tests/mocks/server-only.ts') } },
  test: { include: ['scripts/seo-demo.run.ts'], testTimeout: 900_000, setupFiles: [] }
});
