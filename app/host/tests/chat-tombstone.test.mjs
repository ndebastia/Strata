// Cereb (patch 0033): a deleted chat stays deleted, even while another page still holds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../server/chat-store.mjs';
import { storeTransport } from './helpers/fake-host-chats.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
async function bundle(entry) {
  const result = await build({
    entryPoints: [here(entry)], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent',
    alias: { react: here('./helpers/react-stub.mjs') }, loader: { '.json': 'json' },
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
const { createSessionWriter, TransportError } = await bundle('../src/lib/session-persist.ts');
const { hydrateChats } = await bundle('../src/lib/chat-sync.ts');

const chat = (id, title = `Chat ${id}`) => ({ id, title, createdAt: '2026-12-14T06:00:00.000Z', updatedAt: '2026-12-14T06:00:00.000Z', workspace: 'C:/w', tokensIn: 0, tokensOut: 0, messages: [] });
const memory = () => { const map = new Map(); return { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } }; };

test('the host refuses to save or import a deleted chat, lists it, and remembers it after a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'strata-tomb-'));
  try {
    const store = createChatStore({ dir });
    await store.save('s_a', JSON.stringify(chat('s_a')));
    await store.remove('s_a');
    await assert.rejects(store.save('s_a', JSON.stringify(chat('s_a'))), (e) => e.status === 410 && e.code === 'deleted');
    assert.deepEqual((await store.importMany([chat('s_a')])).skipped, ['s_a']);
    assert.deepEqual(store.list().deleted, ['s_a']);
    assert.equal(existsSync(join(dir, 'chats', 's_a.json')), false);
    const again = createChatStore({ dir });
    assert.deepEqual(again.list().chats, [], 'the record is not read as a chat');
    assert.deepEqual(again.list().damaged, []);
    await assert.rejects(again.save('s_a', JSON.stringify(chat('s_a'))), (e) => e.status === 410);
    await again.save('s_b', JSON.stringify(chat('s_b')));
    assert.deepEqual(again.list().chats.map((c) => c.id), ['s_b'], 'other chats save as before');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a save queued after a delete is refused, not written back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'strata-tomb-'));
  try {
    const store = createChatStore({ dir });
    await store.save('s_a', JSON.stringify(chat('s_a')));
    const removing = store.remove('s_a');
    const saving = store.save('s_a', JSON.stringify(chat('s_a', 'late save')));
    await removing;
    await assert.rejects(saving, (e) => e.status === 410);
    assert.equal(store.has('s_a'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a page that still holds a chat deleted elsewhere drops it instead of saving it back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'strata-tomb-'));
  try {
    const store = createChatStore({ dir });
    const transport = storeTransport(store, TransportError);
    await store.save('s_keep', JSON.stringify(chat('s_keep')));
    await store.remove('s_gone');
    // the start-up merge: "chats only this page has" are kept, except a deleted one
    const merged = await hydrateChats({ transport, browser: memory(), current: [chat('s_gone'), chat('s_new')] });
    assert.deepEqual(merged.sessions.map((s) => s.id).sort(), ['s_keep', 's_new']);
    // the writer: a deleted chat still in memory is refused once and handed back to the page
    const gone = [];
    const writer = createSessionWriter({ transport, onGone: (id) => gone.push(id) });
    writer.schedule([chat('s_gone'), chat('s_new')]);
    const result = await writer.flush();
    assert.deepEqual(gone, ['s_gone']);
    assert.equal(result.ok, true, 'a refused deleted chat is not a save failure to retry');
    assert.equal(store.has('s_gone'), false);
    assert.equal(store.has('s_new'), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
