// Cereb (patch 0091): while the engine loads, the window's title named the engine the app had installed, not the one Cereb serves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({ entryPoints: [fileURLToPath(new URL('../src/lib/app-version.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { formatWindowTitle, namedEngine } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

test('the title names the engine that answers, and none until it does', () => {
  assert.equal(formatWindowTitle('0.2.44', namedEngine(null, '0.1.91')), 'Cereb v0.2.44');
  assert.equal(formatWindowTitle('0.2.44', namedEngine({ engine: null }, '0.1.91')), 'Cereb v0.2.44');
  assert.equal(formatWindowTitle('0.2.44', namedEngine({ engine: '0.1.94' }, '0.1.91')), 'Cereb v0.2.44 · Engine 0.1.94');
});

test('a host that does not look for the served engine keeps the installed one', () => {
  assert.equal(namedEngine(undefined, '0.1.91'), '0.1.91');
});
