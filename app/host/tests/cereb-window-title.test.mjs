// Cereb (patch 0039): the window title never shows Strata Control's version as the app's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

async function load() {
  const out = await build({ stdin: { contents: "export * from './src/lib/app-version';", resolveDir: process.cwd() }, bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
}

test('while setup loads, the title shows the engine only, never Control as the app', async () => {
  const { appVersionLabel, formatWindowTitle } = await load();
  assert.equal(appVersionLabel(undefined, '0.1.79'), undefined);
  assert.equal(appVersionLabel(null, '0.1.79'), undefined);
  // The name itself is Cereb's (patch 0055).
  assert.equal(formatWindowTitle(appVersionLabel(undefined, '0.1.79'), '0.1.81'), 'Cereb \u00b7 Engine 0.1.81');
  assert.equal(formatWindowTitle(appVersionLabel('0.2.32', '0.1.79'), '0.1.81'), 'Cereb v0.2.32 \u00b7 Engine 0.1.81');
});

test('a source checkout still falls back to Control', async () => {
  const { appVersionLabel } = await load();
  assert.equal(appVersionLabel('dev', '0.1.79'), '0.1.79');
  assert.equal(appVersionLabel('dev', null), 'dev');
});
