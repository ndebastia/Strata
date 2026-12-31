// Cereb (patch 0127): which goals wait for the person, the version in the title, the list of models of the API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { askingGoals, heldGoals } from '../src/lib/cereb-goals.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a goal waits for the person until they answer it, and only with something to answer', () => {
  const goals = [
    { id: 'a', title: 'A', status: 'en attente', proposal: 'cause et remede' },
    { id: 'b', title: 'B', status: 'en attente', proposal: 'fait', applied: 1 },
    { id: 'c', title: 'C', status: 'en attente' },
    { id: 'd', title: 'D', status: 'ouvert', proposal: 'en cours' },
  ];
  assert.deepEqual(heldGoals(goals).map(goal => goal.id), ['a', 'b']);
  assert.deepEqual(askingGoals(goals).map(goal => goal.id), ['a']);
  assert.deepEqual(askingGoals(undefined), []);
});

test('an answer can be taken back: only the one already given is closed', () => {
  const kit = source('src/components/CerebKit.tsx');
  assert.match(kit, /disabled=\{busy \|\| heard === 'encourager'\}/);
  assert.match(kit, /disabled=\{busy \|\| heard === 'ecarter'\}/);
});

test('the title names Cereb by its own version, and the API lists the models it answers with', () => {
  assert.match(source('src/app/App.tsx'), /formatWindowTitle\(cereb, servedEngine\)/);
  assert.doesNotMatch(source('src/app/App.tsx'), /cereb \?\? appVersion/);   // patch 0158: never Strata's version under Cereb's name
  assert.match(source('src/components/CerebKit.tsx'), /if \(version \|\| isRemote\(\)\) return undefined;/);   // patch 0162: a closed route is not asked from afar
  assert.match(source('server/index.mjs'), /CEREB_GATEWAY_URL&&method==='GET'&&path==='\/v1\/models'/);
});

test('what a proposal names between backticks is set as code (patch 0139)', async () => {
  const bundle = await build({
    stdin: { contents: `import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { coded } from './src/components/CerebKit.tsx'; export const render = text => renderToStaticMarkup(React.createElement('p', null, coded(text)));`, resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', loader: { '.json': 'json' },
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  assert.equal(module.exports.render('la cause est `max_tokens`, ligne 12'), '<p>la cause est <code class="md-code">max_tokens</code>, ligne 12</p>');
  assert.equal(module.exports.render('coupe au `mauvais'), '<p>coupe au `mauvais</p>');
});
