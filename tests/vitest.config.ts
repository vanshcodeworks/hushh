import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Keep the workspace root so `@hushh/*` workspace imports resolve normally.
  root: dirname(fileURLToPath(import.meta.url)),
  test: {
    dir: resolve(dirname(fileURLToPath(import.meta.url)), 'security'),
    include: ['**/*.test.ts'],
  },
});