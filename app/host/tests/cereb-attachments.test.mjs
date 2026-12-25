// Cereb (patch 0068): files added to a message stay with their conversation until it is sent.
// Opening another chat and coming back dropped them without a word (upstream #11352).
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = (path) => readFileSync(resolve(root, path), 'utf8');
const bundle = await build({ stdin: { contents: "export * from './src/lib/cereb-attachments.ts';", resolveDir: root, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent' });
const { attachmentsOf, changeAttachments, draftKeyOf, moveNewDraft } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const file = (id) => ({ id, name: `${id}.txt`, kind: 'text', content: id });

test('each conversation keeps its own files', () => {
  const [a, b] = [draftKeyOf('a'), draftKeyOf('b')];
  changeAttachments(a, (files) => [...files, file('one')]);
  changeAttachments(a, (files) => [...files, file('two')]);
  assert.deepEqual(attachmentsOf(b), []);
  changeAttachments(b, (files) => [...files, file('three')]);
  assert.deepEqual(attachmentsOf(a).map((f) => f.id), ['one', 'two']);
  assert.deepEqual(changeAttachments(a, (files) => files.filter((f) => f.id !== 'one')).map((f) => f.id), ['two']);
  changeAttachments(a, () => []);
  assert.deepEqual(attachmentsOf(a), []);
  assert.deepEqual(attachmentsOf(b).map((f) => f.id), ['three']);
});

test('a message not yet in a conversation has a key of its own', () => {
  assert.equal(draftKeyOf(undefined), 'strata.chat-draft.new');
  assert.equal(draftKeyOf('x'), 'strata.chat-draft.x');
});

test('what was written before the conversation existed follows it', () => {
  const stored = new Map([['strata.chat-draft.new', 'summarise these']]);
  const storage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: (k) => stored.delete(k) };
  changeAttachments(draftKeyOf(undefined), () => [file('notes')]);
  moveNewDraft('made', storage);
  assert.deepEqual(attachmentsOf(draftKeyOf('made')).map((f) => f.id), ['notes']);
  assert.deepEqual(attachmentsOf(draftKeyOf(undefined)), []);
  assert.deepEqual([...stored], [['strata.chat-draft.made', 'summarise these']]);
  assert.match(source('src/components/ComposerControls.tsx'), /if \(!chatId\) \{ chatId = newSession\(\)\.id; moveNewDraft\(chatId\); \}/);
});

test('the composer reads the files back when the conversation changes, never empties them', () => {
  const chat = source('src/screens/Chat.tsx');
  assert.match(chat, /setAttachedFiles\(attachmentsOf\(draftKey\)\)/);
  assert.doesNotMatch(chat, /setAttachedFiles\(\[\]\)/);
});

test('a document that opens a conversation is attached to that conversation', () => {
  assert.match(source('src/components/ComposerControls.tsx'), /onAttachFile\(\{ name: saved\.name, kind: 'pdf' \}, chatId\)/);
  assert.match(source('src/screens/Chat.tsx'), /onAttachFile=\{\(file, chatId\) => \{ editAttachments\([^\n]*draftKeyOf\(chatId\)\)/);
});

test('files sent to a running task leave the composer even when another conversation is open', () => {
  assert.match(source('src/screens/Chat.tsx'), /sessionStorage\.removeItem\(key\);\s*actions\.clearAttachments\(\);\s*if \(getState\(\)\.activeSession === id\) actions\.setDraft\(''\);/);
});
