import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/lib/page-version.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { pageWasReplaced } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const page = (src) => `<!doctype html><head><script type="module" crossorigin src="${src}"></script></head>`;

test('cereb: an open page learns that another build is served', () => {
  assert.equal(pageWasReplaced('/assets/index-a1.js', page('/assets/index-b2.js')), true);
  assert.equal(pageWasReplaced('/assets/index-a1.js', page('/assets/index-a1.js')), false);
});

test('cereb: a sign-in page or a dev server is not a new version', () => {
  assert.equal(pageWasReplaced('/assets/index-a1.js', '<html>Sign in</html>'), false);
  assert.equal(pageWasReplaced('/src/main.tsx', page('/assets/index-b2.js')), false);
  assert.equal(pageWasReplaced('', page('/assets/index-b2.js')), false);
});
