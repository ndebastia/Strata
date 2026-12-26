// Cereb (patch 0027): the chip and the sidebar say whether Cereb can answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');

async function chip() {
  const bundle = await build({ entryPoints: [resolve(root, 'src/components/CerebState.tsx')], bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', external: ['react', 'react/*'] });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  return mod.exports;
}

test('the four states of the gateway are said, anything else is a lost page', async () => {
  const { readingOf, CerebState } = await chip();
  for (const word of ['libre', 'utilisateurs', 'occupe', 'maintenance']) assert.equal(readingOf({ cereb: word }).state, word);
  // 'essais' left the gateway on 2026-12-26: a page that still hears it has lost Cereb, like any unknown word.
  for (const lost of [null, undefined, {}, { cereb: 'autre' }, { cereb: 'essais' }]) assert.equal(readingOf(lost).state, 'absent');
  // Its line is held before the first reading: the buttons below it do not move under a finger.
  const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server');
  const { createElement } = createRequire(import.meta.url)('react');
  const waiting = renderToStaticMarkup(createElement(CerebState, { collapsed: false }));
  assert.match(waiting, /visibility:hidden/);
});

test('green when free, orange with the count of the others, red with the reason it is busy', async () => {
  const { readingOf, stateText, STATE_COLOR } = await chip();
  const said = (agent) => stateText(readingOf(agent));
  assert.equal(said({ cereb: 'libre', cereb_why: '', cereb_users: 0 }), 'Libre');
  assert.equal(said({ cereb: 'utilisateurs', cereb_why: '', cereb_users: 1 }), '1 utilisateur');
  assert.equal(said({ cereb: 'utilisateurs', cereb_why: '', cereb_users: 3 }), '3 utilisateurs');
  assert.equal(said({ cereb: 'occupe', cereb_why: 'banc', cereb_users: 2 }), 'Occupé : banc');
  assert.equal(said({ cereb: 'occupe', cereb_why: 'traitement', cereb_users: 0 }), 'Occupé : traitement lourd');
  assert.equal(said({ cereb: 'maintenance', cereb_why: '', cereb_users: 0 }), 'En maintenance');
  assert.equal(said(null), 'Reconnexion…');
  // A reason or a count the page does not know is not shown as it came: the state alone is said.
  assert.equal(said({ cereb: 'occupe', cereb_why: '<b>x</b>' }), 'Occupé');
  assert.equal(said({ cereb: 'utilisateurs', cereb_users: 'beaucoup' }), '1 utilisateur');
  assert.equal(said({ cereb: 'utilisateurs', cereb_users: 2.7 }), '1 utilisateur');
  const [green, orange, red] = [STATE_COLOR.libre, STATE_COLOR.utilisateurs, STATE_COLOR.occupe];
  assert.equal(new Set([green, orange, red]).size, 3);
  assert.equal(STATE_COLOR.maintenance, red);
});

test('the chip above the message box says the same words as the sidebar', async () => {
  const status = await readFile(resolve(root, 'src/components/CerebStatus.tsx'), 'utf8');
  assert.match(status, /stateText\(between\)/);
  assert.match(status, /STATE_COLOR\[between\.state\]/);
});

test('the sidebar shows it on every screen', async () => {
  assert.match(await readFile(resolve(root, 'src/app/Sidebar.tsx'), 'utf8'), /<CerebState collapsed=\{collapsed\}\/>/);
});
