// Cereb (patch 0027): the chip and the sidebar say whether Cereb can answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');

test('the four states of the gateway are said, anything else is a lost page', async () => {
  const bundle = await build({ entryPoints: [resolve(root, 'src/components/CerebState.tsx')], bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic' });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  const { availabilityOf, STATE_TEXT } = mod.exports;
  for (const word of ['libre', 'occupe', 'essais', 'maintenance']) assert.equal(availabilityOf({ cereb: word }), word);
  for (const lost of [null, undefined, {}, { cereb: 'autre' }]) assert.equal(availabilityOf(lost), 'absent');
  assert.equal(STATE_TEXT.occupe, 'Occupé, réponse dans un instant');
});

test('the sidebar shows it on every screen', async () => {
  assert.match(await readFile(resolve(root, 'src/app/Sidebar.tsx'), 'utf8'), /<CerebState collapsed=\{collapsed\}\/>/);
});
