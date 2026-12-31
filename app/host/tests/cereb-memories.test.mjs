// Cereb (patch 0041): the chat shows which memories Cereb used for an answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { turnReading } from '../server/cereb-memories.mjs';

const root = resolve(import.meta.dirname, '..');

async function gateway(reply) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => { seen.push({ path: req.url, method: req.method, body: JSON.parse(body || '{}') }); reply(res); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { root: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise(r => server.close(r)) };
}

test('the gateway is asked for the turn, and only identity, facts and recalls come back, at most 8, 120 characters each', async () => {
  const long = 'x'.repeat(300);
  const memories = [{ kind: 'rappel', text: 'la cle de test est ZEBRE-4471' }, { kind: 'fil', text: 'tour precedent' }, { kind: 'fait', text: long },
    ...Array.from({ length: 10 }, (_, i) => ({ kind: 'identite', text: `prenom ${i}` })), { kind: 'fait', text: '   ' }, null];
  const g = await gateway(res => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ memories, decisions: ['0a1b2c3d', null, ''], folded: 580000 })); });
  try {
    const { memories: got, decisions, folded } = await turnReading(g.root, 'quelle est la cle ?', 1234);
    assert.deepEqual(g.seen, [{ path: '/api/turns/memories', method: 'POST', body: { text: 'quelle est la cle ?', since_ms: 1234 } }]);
    assert.equal(got.length, 8);
    assert.deepEqual(decisions, ['0a1b2c3d']);
    assert.equal(folded, 580000);
    assert.deepEqual(got[0], { kind: 'rappel', text: 'la cle de test est ZEBRE-4471' });
    assert.equal(got[1].text.length, 120);
    assert.ok(got.every(m => ['identite', 'fait', 'rappel'].includes(m.kind)));
  } finally { await g.close(); }
});

test('no gateway, a command, an error or no answer: no chip, and the turn is not held', async () => {
  const nothing = { memories: [], decisions: [], folded: 0, context: null, settings: null };
  assert.deepEqual(await turnReading('', 'bonjour', 0), nothing);
  assert.deepEqual(await turnReading('http://127.0.0.1:1', '/compact', 0), nothing);
  const failing = await gateway(res => { res.writeHead(404); res.end(); });
  try { assert.deepEqual(await turnReading(failing.root, 'bonjour', 0), nothing); } finally { await failing.close(); }
  const silent = await gateway(() => {});
  const started = Date.now();
  try { assert.deepEqual(await turnReading(silent.root, 'bonjour', 0, { timeoutMs: 200 }), nothing); } finally { silent.close(); }
  assert.ok(Date.now() - started < 2000);
});

test('the chip lists the memories under the answer, folded', async () => {
  const bundle = await build({
    stdin: { contents: `import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { MemoriesUsed } from './src/components/CerebMemories.tsx'; export const render = (memories) => renderToStaticMarkup(React.createElement(MemoriesUsed, { message: { cerebMemories: memories } }));`, resolveDir: root },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    plugins: [{ name: 'ui-stub', setup(b) {
      b.onResolve({ filter: /^\.\/ui$/ }, () => ({ path: 'ui', namespace: 'test-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({ contents: 'export const Icon = () => null;' }));
    } }],
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  assert.equal(mod.exports.render([]), '');
  assert.match(mod.exports.render([{ kind: 'rappel', text: 'a' }, { kind: 'fait', text: 'b' }]), /Used 2 memories/);
  assert.match(mod.exports.render([{ kind: 'rappel', text: 'a' }]), /Used 1 memory/);
  assert.match(mod.exports.render([{ kind: 'rappel', text: 'a' }]), /aria-expanded="false"/);
});

test('the counter shows the whole conversation: what the engine read, and what Cereb folded away', async () => {
  const bundle = await build({ entryPoints: [resolve(root, 'src/lib/chat-metrics.ts')], bundle: true, write: false, platform: 'node', format: 'esm' });
  const { chatMetrics } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
  const said = (id, extra) => ({ id, role: 'assistant', content: 'x', at: '2026-12-23T22:00:00Z', remoteModel: true, contextMax: 1048576, ...extra });
  const session = (...messages) => ({ id: 's', messages: [{ id: 'u', role: 'user', content: 'q', at: '2026-12-23T21:59:00Z' }, ...messages] });
  const done = said('a', { inputTokens: 60000, tokens: 100, contextUsed: 60100, contextFolded: 580000 });
  const whole = chatMetrics(session(done), null);
  assert.deepEqual([whole.used, whole.engineUsed, whole.max], [640100, 60100, 1048576]);
  assert.ok(Math.abs(whole.pct - 61.04) < 0.1);
  // While the next answer is written, the part already folded still counts: the figure does not fall back.
  const live = chatMetrics(session(done, said('b', { streaming: true, contextUsed: 61000 })), null);
  assert.deepEqual([live.used, live.engineUsed], [641000, 61000]);
  // Without a compaction (or without Cereb) nothing changes.
  const plain = chatMetrics(session(said('a', { inputTokens: 29000, tokens: 200, contextUsed: 29200 })), null);
  assert.deepEqual([plain.used, plain.engineUsed], [29200, 29200]);
  const popover = await readFile(resolve(root, 'src/components/CerebContext.tsx'), 'utf8');
  assert.match(popover, /m\.engineUsed !== null && m\.used !== null && m\.engineUsed < m\.used \?/);
  const store = await readFile(resolve(root, 'src/lib/store.ts'), 'utf8');
  assert.match(store, /contextFolded: Number\(frame\.folded\) \|\| 0/);
});

test('the host writes the frame after a finished agent turn, and the page keeps it on the answer', async () => {
  const index = await readFile(resolve(root, 'server/index.mjs'), 'utf8');
  assert.match(index, /const read = await turnReading\(cerebRoot\(\), message, started\);\n\s+if \(read\.memories\.length \|\| read\.decisions\.length \|\| read\.folded \|\| read\.context \|\| read\.settings\) write\(\{ type: 'cereb-memories', \.\.\.read \}\);/);
  const store = await readFile(resolve(root, 'src/lib/store.ts'), 'utf8');
  assert.match(store, /type === 'cereb-memories' && Array\.isArray\(frame\.memories\)/);
  const chat = await readFile(resolve(root, 'src/screens/Chat.tsx'), 'utf8');
  assert.match(chat, /<MemoriesUsed message=\{m\}\/>/);
});

const MEASURED = { consignes: 4000, outils: 12000, memoire: 900, echanges: 6000.4, resultats: 30000, lu: 52900, fenetre: 131072, replie: 80000, retires: 7, autre: 'x' };

test('what filled the window comes back as whole numbers, and nothing when it was not measured (patch 0074)', async () => {
  const answer = context => res => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ memories: [], context })); };
  const g = await gateway(answer(MEASURED));
  const none = await gateway(answer({}));
  try {
    const { context } = await turnReading(g.root, 'la suite ?', 0);
    assert.equal(context.echanges, 6000);
    assert.equal(context.lu, 52900);
    assert.equal('autre' in context, false);
    assert.equal((await turnReading(none.root, 'la suite ?', 0)).context, null);
  } finally { await g.close(); await none.close(); }
});

test('the context sheet names each part of the window, leaves out an empty one, and says what was set aside (patch 0074)', async () => {
  const bundle = await build({
    stdin: { contents: `import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { ContextParts } from './src/components/CerebContext.tsx'; export const render = parts => renderToStaticMarkup(React.createElement(ContextParts, { parts }));`, resolveDir: root },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', loader: { '.json': 'json' },
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  const shown = module.exports.render({ ...MEASURED, memoire: 0 });
  for (const words of ['Instructions', 'Tool definitions', 'Words exchanged', 'Tool results', 'Still free', '7 old tool results']) assert.ok(shown.includes(words), words);
  assert.match(shown, /30\s?k/i);
  assert.ok(!shown.includes('Memories recalled'));
  assert.ok(!module.exports.render({ ...MEASURED, retires: 0 }).includes('set aside'));
});
