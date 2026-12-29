import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/lib/page-version.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { pageWasReplaced, reloadWhenReplaced } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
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

test('cereb: a screen whose piece went with the old build loads the new page, and only then', async () => {
  const before = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  let missing, reloads = 0, served = '/assets/index-a1.js';
  globalThis.window = { addEventListener: (name, act) => { if (name === 'vite:preloadError') missing = act; }, location: { reload: () => { reloads += 1; } } };
  globalThis.document = { querySelector: () => ({ getAttribute: () => '/assets/index-a1.js' }) };
  globalThis.fetch = async () => { if (!served) throw new Error('host down'); return { ok: true, text: async () => page(served) }; };
  const settle = () => new Promise((done) => setTimeout(done, 5));
  try {
    reloadWhenReplaced();
    missing(); await settle();
    assert.equal(reloads, 0);
    served = '';
    missing(); await settle();
    assert.equal(reloads, 0);
    served = '/assets/index-b2.js';
    missing(); await settle();
    assert.equal(reloads, 1);
  } finally { Object.assign(globalThis, before); }
});
