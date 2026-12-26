// Cereb patch 0071: a conversation opened with an attached file is titled by what the person wrote, not by the file's text.
// Seen 2026-12-26: a fiche attached with a question was titled "File: fiche-essai-qualif.txt Fiche d essai de…".
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transform } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const { code } = await transform(read('src/lib/title-text.ts'), { loader: 'ts', format: 'esm' });
const { shortTitle, titleWords } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('the title comes from the words typed beside the attachment', () => {
  const typed = 'Lis la fiche jointe. Quel numéro porte le casier ?';
  assert.equal(titleWords(`  ${typed}\n`, ['fiche-essai-qualif.txt']), typed);
  assert.equal(shortTitle(titleWords(typed, ['fiche-essai-qualif.txt'])), 'Lis la fiche jointe. Quel numéro porte le casie…');
});

test('with no words, the title is the names of what was attached', () => {
  assert.equal(titleWords('   ', ['a.txt', 'b.md']), 'a.txt, b.md');
  assert.equal(titleWords('', []), '');
});

test('the chat hands those words to the send, and the send titles from them', () => {
  const chat = read('src/screens/Chat.tsx');
  assert.match(chat, /titleFrom: titleWords\(rawDraft, attachments\.map\(a => a\.name\)\)/);
  const store = read('src/lib/store.ts');
  assert.match(store, /titleFrom\?: string/);
  assert.match(store, /const provisionalTitle = shortTitle\(options\.titleFrom \|\| body\);/);
  assert.match(store, /options\.title \?\? provisionalTitle/);
  assert.doesNotMatch(store, /options\.title \?\? \(shortTitle\(body\)\)/);
});
