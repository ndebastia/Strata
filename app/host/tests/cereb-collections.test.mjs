// Cereb (patch 0064): the conversations by subject, drawn from the gateway's list; no conversation file is written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');

async function load(contents) {
  const bundle = await build({ stdin: { contents, resolveDir: root, loader: 'tsx' }, bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic' });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  return mod.exports;
}

const KEPT = {
  collections: [{ id: 'c_1', name: 'Jardin' }, { id: 'c_2', name: 'Vide' }],
  chats: { s_1: { collection: 'c_1', title: 'Tailler un pommier', was: 'Pommier' }, s_4: { collection: '' } },
  proposals: [{ chat: 's_gone', with: 's_1', name: 'Jardin', title: '', was: '' }, { chat: 's_2', collection: 'c_1', name: 'Jardin', title: 'Compost', was: 'x' }],
  undo: true,
};
const CHATS = ['s_1', 's_2', 's_3', 's_4'].map((id) => ({ id, title: id, messages: [{}] }));
const answers = (body, ok = true) => async () => ({ ok, json: async () => body });

test('a collection shows its chats and the list keeps the others', async () => {
  const { grouped, loose } = await load("export * from './src/lib/cereb-collections.ts';");
  assert.deepEqual(grouped(CHATS, KEPT).map((g) => [g.name, g.sessions.map((s) => s.id)]), [['Jardin', ['s_1']]]);
  assert.deepEqual(loose(CHATS, KEPT).map((s) => s.id), ['s_2', 's_3', 's_4']);
});

test('no chat is lost: a collection the list does not know leaves its chats where they were', async () => {
  const { loose } = await load("export * from './src/lib/cereb-collections.ts';");
  assert.equal(loose(CHATS, { ...KEPT, collections: [] }).length, 4);
});

test('one question at a time, never about a chat that is gone', async () => {
  const { question } = await load("export * from './src/lib/cereb-collections.ts';");
  assert.equal(question(CHATS, KEPT)?.chat, 's_2');
  assert.equal(question([], KEPT), null);
});

test('a kept title shows only while the chat bears the one it replaces', async () => {
  const { refreshCollections, sessionTitle } = await load("export * from './src/lib/cereb-collections.ts'; export * from './src/lib/session-title.ts';");
  await refreshCollections(answers(KEPT));
  assert.equal(sessionTitle({ id: 's_1', title: 'Pommier', messages: [{}] }), 'Tailler un pommier');
  assert.equal(sessionTitle({ id: 's_1', title: 'Mon verger', messages: [{}] }), 'Mon verger');
  assert.equal(sessionTitle({ id: 's_3', title: 'Autre', messages: [{}] }), 'Autre');
});

test('a silent or refusing gateway changes nothing, and a gesture sends exactly what it does', async () => {
  const { refreshCollections, gesture, getCollections } = await load("export * from './src/lib/cereb-collections.ts';");
  await refreshCollections(answers(KEPT));
  await refreshCollections(async () => { throw new Error('off'); });
  await refreshCollections(answers({ error: 'x' }, false));
  assert.equal(getCollections().collections.length, 2);
  const sent = [];
  const done = await gesture({ action: 'accept', chat: 's_2' }, async (url, init) => { sent.push([url, init.method, JSON.parse(init.body)]); return { ok: true, json: async () => ({ ...KEPT, proposals: [] }) }; });
  assert.equal(done, true);
  assert.deepEqual(sent, [['http://127.0.0.1:8012/api/collections', 'POST', { action: 'accept', chat: 's_2' }]]);
  assert.equal(getCollections().proposals.length, 0);
});

test('the sidebar draws them, and only the operator asks for them', async () => {
  const sidebar = await readFile(resolve(root, 'src/app/Sidebar.tsx'), 'utf8');
  assert.match(sidebar, /<CerebCollections /);
  assert.match(sidebar, /useCollections\(!isAdminDoor\(\) && \(!isRemote\(\) \|\| operator\)\)/);
});
