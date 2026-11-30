/**
 * Component tests: vitest + jsdom + Testing Library.
 *
 * The pure-function tests under `tests/` run on node:test with Node's own
 * type stripping, which cannot read JSX. Anything that renders a React
 * component lives next to the component as `*.test.tsx` and runs here;
 * `npm test` runs both. The two sets are kept apart by path so neither
 * runner picks up the other's files.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Next resolves `server-only` itself; under test it is a no-op.
      'server-only': fileURLToPath(new URL('./node_modules/next/dist/compiled/server-only/empty.js', import.meta.url)),
    },
  },
  // tsconfig says `jsx: preserve` for Next; esbuild needs to be told to
  // compile it here.
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'jsdom',
    // Most component tests are console screens, and the staff session answers console pages only
    // (lib/api.ts, 29 Nov). A test of a public page sets its own address.
    environmentOptions: { jsdom: { url: 'http://localhost:3000/ops' } },
    include: ['src/**/*.test.{ts,tsx}'],
    clearMocks: true,
    unstubGlobals: true,
  },
});
