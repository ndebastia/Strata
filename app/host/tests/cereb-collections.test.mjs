// Cereb (patches 0064 and 0098): one kind of folder, drawn from the host's workspaces and the gateway's list; no conversation file is written.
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

const PLACES = [{ id: 'root', name: 'Vocal', path: 'C:\\C' }, { id: 'ws_1', name: 'Essais', path: 'C:\\projet', aliases: ['C:\\avant'] }];
const FOLDERS = "export * from './src/lib/cereb-folders.ts';";

test('the folders of the disk and those that only sort are one list, and the place of a chat in none is no folder', async () => {
  const { foldersOf } = await load(FOLDERS);
  assert.deepEqual(foldersOf(PLACES, KEPT).map((f) => [f.name, f.path ?? null]), [['Essais', 'C:\\projet'], ['Jardin', null], ['Vide', null]]);
  assert.deepEqual(foldersOf([], { ...KEPT, collections: [] }), []);
});

test('a chat is in one folder or in none, and none is lost', async () => {
  const { folderOfChat } = await load(FOLDERS);
  const at = (id, workspace, from = KEPT) => folderOfChat({ id, workspace }, PLACES, from);
  assert.equal(at('s_1', 'C:\\C'), 'c_1');
  assert.equal(at('s_1', 'C:\\projet'), 'c_1', 'where its person sorted it wins over where it works');
  assert.equal(at('s_3', 'C:\\avant'), 'ws_1');
  for (const [id, workspace] of [['s_3', 'C:\\C'], ['s_3', undefined], ['s_3', ''], ['s_3', 'D:\\retire'], ['s_4', 'C:\\C']]) assert.equal(at(id, workspace), null);
  assert.equal(at('s_1', 'C:\\C', { ...KEPT, collections: [] }), null);
});

test('placing a chat says what the gateway and the host each have to do', async () => {
  const { placing } = await load(FOLDERS);
  const put = (id, workspace, folder) => placing({ id, workspace }, folder, PLACES, KEPT);
  const out = { action: 'move', collection: '' };
  assert.deepEqual(put('s_3', 'C:\\C', 'c_1'), { gesture: { action: 'move', chat: 's_3', collection: 'c_1' } });
  assert.deepEqual(put('s_3', 'C:\\C', 'ws_1'), { gesture: { ...out, chat: 's_3' }, workspace: 'ws_1' });
  assert.deepEqual(put('s_1', 'C:\\C', 'ws_1'), { gesture: { ...out, chat: 's_1' }, workspace: 'ws_1' });
  assert.deepEqual(put('s_1', 'C:\\projet', null), { gesture: { ...out, chat: 's_1' }, workspace: 'root' });
  assert.deepEqual(put('s_1', undefined, null), { gesture: { ...out, chat: 's_1' } });
  assert.deepEqual(put('s_3', 'C:\\avant', null), { gesture: { ...out, chat: 's_3' }, workspace: 'root' });
});

test('a conversation another one replaced leaves the list, and shows again when it goes on', async () => {
  const { isReplaced } = await load(FOLDERS);
  const from = { ...KEPT, hidden: { s_1: 'a' } };
  assert.deepEqual([isReplaced({ id: 's_1', updatedAt: 'a' }, from), isReplaced({ id: 's_1', updatedAt: 'b' }, from), isReplaced({ id: 's_2', updatedAt: 'a' }, from)], [true, false, false]);
  assert.equal(isReplaced({ id: 's_1', updatedAt: undefined }, KEPT), false, 'a gateway without the list hides nothing');
});

test('one question at a time, never about a chat that is gone or that a folder already holds', async () => {
  const { question } = await load(FOLDERS);
  assert.equal(question(CHATS, PLACES, KEPT)?.chat, 's_2');
  assert.equal(question(CHATS.map((c) => ({ ...c, workspace: 'C:\\projet' })), PLACES, KEPT), null);
  assert.equal(question([], PLACES, KEPT), null);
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

test('the sidebar draws one list, and only the operator asks the gateway for it', async () => {
  const sidebar = await readFile(resolve(root, 'src/app/Sidebar.tsx'), 'utf8');
  assert.match(sidebar, /<CerebFolders /);
  assert.match(sidebar, /const sorts = !isAdminDoor\(\) && \(!isRemote\(\) \|\| operator\);/);
  assert.doesNotMatch(sidebar, /workspaces\.map|Move to workspace/);
  const commands = await readFile(resolve(root, 'src/lib/commands.ts'), 'utf8');
  assert.match(commands, /id: 'new'[^\n]*leaveFolder\(\); const s = newSession\(\)/, 'a new chat begins in no folder');
  const server = await readFile(resolve(root, 'server/index.mjs'), 'utf8');
  assert.doesNotMatch(server, /cerebLastFolder/, 'the chip never names a folder the chat does not work in');
});
