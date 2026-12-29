import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations(join(import.meta.dirname, '../../packages/db/migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: '../../wrangler.jsonc' },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations, MFA_KEY: btoa('0123456789abcdef0123456789abcdef') } },
      }),
    ],
    test: { setupFiles: ['./test/setup.ts'], testTimeout: 30_000 },
  };
});
