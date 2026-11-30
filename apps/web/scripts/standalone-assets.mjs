// 29 Nov (Railway right-sizing): the standalone server does not serve public/ or .next/static
// unless they sit beside it. Copy both after `next build`. Safe to run twice.
import { cpSync, existsSync } from 'node:fs';

const out = '.next/standalone';
if (!existsSync(`${out}/server.js`)) {
  console.log('[standalone-assets] no standalone build; nothing to copy');
  process.exit(0);
}
cpSync('public', `${out}/public`, { recursive: true });
cpSync('.next/static', `${out}/.next/static`, { recursive: true });
console.log('[standalone-assets] copied public/ and .next/static beside server.js');
