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

test('the five states of the gateway are said, anything else is a lost page', async () => {
  const { readingOf, CerebState } = await chip();
  for (const word of ['libre', 'partage', 'occupe', 'chargement', 'maintenance']) assert.equal(readingOf({ cereb: word }).state, word);
  // A word the gateway no longer says ('utilisateurs' left it on 2026-12-28) is a page that lost Cereb.
  for (const lost of [null, undefined, {}, { cereb: 'autre' }, { cereb: 'utilisateurs' }]) assert.equal(readingOf(lost).state, 'absent');
  // Its line is held before the first reading: the buttons below it do not move under a finger.
  const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server');
  const { createElement } = createRequire(import.meta.url)('react');
  const waiting = renderToStaticMarkup(createElement(CerebState, { collapsed: false }));
  assert.match(waiting, /visibility:hidden/);
});

test('the word says what becomes of a message sent now; the people there are only counted', async () => {
  const { readingOf, stateText, stateHint, STATE_COLOR } = await chip();
  const said = (agent) => stateText(readingOf(agent));
  const hint = (agent) => stateHint(readingOf(agent));
  assert.equal(said({ cereb: 'libre', cereb_why: '', cereb_turns: 0, cereb_users: 0 }), 'Libre');
  assert.equal(said({ cereb: 'libre', cereb_users: 2 }), 'Libre · 2 en ligne');
  assert.equal(said({ cereb: 'partage', cereb_turns: 1 }), '1 réponse en cours');
  assert.equal(said({ cereb: 'occupe', cereb_why: 'complet', cereb_turns: 2, cereb_users: 1 }), 'Occupé : 2 réponses en cours · 1 en ligne');
  assert.equal(said({ cereb: 'occupe', cereb_why: 'banc' }), 'Occupé : banc');
  assert.equal(said({ cereb: 'occupe', cereb_why: 'traitement' }), 'Occupé : traitement lourd');
  assert.equal(said({ cereb: 'chargement' }), 'Démarrage…');
  assert.equal(said({ cereb: 'maintenance' }), 'En maintenance');
  assert.equal(said(null), 'Reconnexion…');
  // A reason or a count the page does not know is not shown as it came.
  assert.equal(said({ cereb: 'occupe', cereb_why: '<b>x</b>', cereb_turns: 'x' }), 'Occupé : 1 réponse en cours');
  assert.equal(said({ cereb: 'libre', cereb_users: 'beaucoup' }), 'Libre');
  assert.equal(said({ cereb: 'libre', cereb_users: 2.7 }), 'Libre');
  assert.match(hint({ cereb: 'libre' }), /part tout de suite\.$/);
  assert.match(hint({ cereb: 'partage', cereb_turns: 1 }), /vitesse partagée/);
  assert.match(hint({ cereb: 'occupe', cereb_why: 'complet', cereb_turns: 2 }), /attend la fin/);
  assert.match(hint({ cereb: 'occupe', cereb_why: 'banc' }), /passe devant le banc/);
  const { libre, partage, occupe, chargement, maintenance, absent } = STATE_COLOR;
  assert.equal(new Set([libre, partage, occupe]).size, 3);
  assert.deepEqual([chargement, absent, maintenance], [partage, partage, occupe]);
});

test('the chip above the message box says the same words as the sidebar', async () => {
  const status = await readFile(resolve(root, 'src/components/CerebStatus.tsx'), 'utf8');
  assert.match(status, /stateText\(between\)/);
  assert.match(status, /STATE_COLOR\[between\.state\]/);
});

test('the sidebar shows it on every screen', async () => {
  assert.match(await readFile(resolve(root, 'src/app/Sidebar.tsx'), 'utf8'), /<CerebState collapsed=\{collapsed\} answering=\{answering\}\/>/);
});
