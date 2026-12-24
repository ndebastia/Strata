// Cereb (patch 0059): the thumb under an answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');

async function load(contents) {
  const bundle = await build({
    stdin: { contents, resolveDir: root, loader: 'tsx' }, bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    plugins: [{ name: 'store-stub', setup(b) {
      b.onResolve({ filter: /lib\/store$/ }, () => ({ path: 'store', namespace: 'test-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({ contents: 'export const getState = () => ({ sessions: [] }); export const rateAnswer = () => {};' }));
    } }],
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  return mod.exports;
}

test('the thumb goes to the gateway with the decisions and the question it judges', async () => {
  const { sendThumb, questionOf, REASONS } = await load("export * from './src/lib/cereb-feedback.ts';");
  const chat = [{ id: '1', role: 'user', content: 'premiere' }, { id: '2', role: 'assistant', content: 'a' }, { id: '3', role: 'user', content: 'seconde' }, { id: '4', role: 'assistant', content: 'b' }];
  assert.equal(questionOf(chat, '2'), 'premiere');
  assert.equal(questionOf(chat, '4'), 'seconde');
  assert.equal(questionOf(chat, 'absent'), '');
  const seen = [];
  const keep = async (url, init) => { seen.push([url, JSON.parse(init.body)]); return { ok: true }; };
  assert.equal(await sendThumb({ vote: -1, reason: 'faux' }, ['0a1b2c3d'], 'seconde', keep), true);
  assert.deepEqual(seen, [['http://127.0.0.1:8012/api/turns/feedback', { vote: -1, reason: 'faux', decisions: ['0a1b2c3d'], question: 'seconde' }]]);
  assert.equal(await sendThumb({ vote: 1 }, ['0a1b2c3d'], '', async () => ({ ok: false })), false);
  assert.equal(await sendThumb({ vote: 1 }, ['0a1b2c3d'], '', async () => { throw new Error('coupe'); }), false);
  assert.deepEqual(REASONS.map(([reason]) => reason), ['faux', 'incomplet', 'hors-sujet', 'trop-long', 'lent', 'autre']);
});

test('every answer has its thumbs, one whose turn is forgotten too; a given thumb shows pressed', async () => {
  const { render } = await load(`import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { AnswerThumbs } from './src/components/CerebThumbs.tsx'; export const render = (message) => renderToStaticMarkup(React.createElement(AnswerThumbs, { message, sessionId: 's' }));`);
  // Seen by the operator on 2026-12-24: every chat older than the thumbs showed none.
  const asked = render({ id: '1' });
  assert.equal(render({ id: '1', decisions: ['0a1b2c3d'] }), asked);
  assert.match(asked, /aria-pressed="false"[^>]*aria-label="Bonne réponse"|aria-label="Bonne réponse"/);
  assert.match(asked, /Mauvaise réponse/);
  assert.match(render({ id: '1', decisions: ['0a1b2c3d'], thumb: { vote: 1 } }), /aria-pressed="true"/);
});

test('the answer row holds the thumbs and the store keeps them', async () => {
  assert.match(await readFile(resolve(root, 'src/screens/Chat.tsx'), 'utf8'), /<AnswerThumbs message=\{m\} sessionId=\{activeSession\}\/>/);
  assert.match(await readFile(resolve(root, 'src/lib/store.ts'), 'utf8'), /thumb \} : m\) \}\), false\);/, 'saved at once: a page closed right after the thumb keeps it');
});
