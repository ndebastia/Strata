// Cereb patch 0071: the text of an attached file says it is already open, so the model answers from it.
// Measured 2026-12-26 on three questions about an attached file, 18 turns a label, full Cereb opening (77 tools):
// "File: name" 10/18 answered without first calling `read` on a file that is not on disk; this label 18/18, and no remark about the disk.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transform } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const { code } = await transform(read('src/lib/cereb-attachments.ts'), { loader: 'ts', format: 'esm' });
const { attachedText, shownAttached } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('an attached text says it is open and whole, before its text', () => {
  assert.equal(attachedText('notes/a.md', 'ligne 1\nligne 2'),
    'Attached file: notes/a.md (already open: its full text follows, answer from it)\n\nligne 1\nligne 2');
});

test('the bubble shows the file name without the words meant for the model', () => {
  // 2026-12-26: the sent message read "(already open: its full text follows, answer from it)" in the operator's bubble.
  const sent = `Combien de lignes ?\n\n${attachedText('notes/a.md', 'ligne 1')}\n\n${attachedText('b (1).txt', 'x')}`;
  assert.equal(shownAttached(sent, name => `Fichier joint : ${name}`),
    'Combien de lignes ?\n\nFichier joint : notes/a.md\n\nligne 1\n\nFichier joint : b (1).txt\n\nx');
  assert.equal(shownAttached('Attached file: a.md is what I wrote', name => name), 'Attached file: a.md is what I wrote');
  const chat = read('src/screens/Chat.tsx');
  assert.match(chat, /const displayText = shownAttached\(visiblePrompt\(/, 'the plain bubble, the markdown one, Copy and Quote read it');
  for (const tongue of ['en', 'fr', 'de', 'es', 'he', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    assert.match(JSON.parse(read(`src/locales/cereb-${tongue}.json`)).cereb92, /\{0\}/, tongue);
  }
});

test('the composer labels every attached text that way', () => {
  const composer = read('src/lib/draft-files.ts');
  assert.match(composer, /content: attachedText\(name, original\)/);
  assert.doesNotMatch(composer, /`File: \$\{path\}/);
  assert.doesNotMatch(read('src/screens/Chat.tsx'), /`File: \$\{names\.get/, 'two files of the same name keep the label too');
});

// Cereb patch 0161. 2026-12-31: asked for the nodes two steps from one node of an attached graph of 5 000 edges, the model wanted a
// program, found the file on no disk, typed 1 478 of its edges into a new file in two minutes and answered "none" (23 expected).
test('a saved copy is named for a program, after the words that make the model answer from the text', () => {
  assert.equal(attachedText('graphe.txt', 'a -> b', 'graphe-2.txt'),
    'Attached file: graphe.txt (already open: its full text follows, answer from it; only a program that must process the whole file needs its copy, .strata/attachments/graphe-2.txt)\n\na -> b');
  assert.equal(attachedText('graphe.txt', 'a -> b', ''), attachedText('graphe.txt', 'a -> b'));
  const sent = `${attachedText('b (1).txt', 'x', 'b (1).txt')}\n\n${attachedText('c.md', 'y')}`;
  assert.equal(shownAttached(sent, name => `Fichier joint : ${name}`), 'Fichier joint : b (1).txt\n\nx\n\nFichier joint : c.md\n\ny');
});

test('an attached text is saved beside the chat when the message leaves, and a failed save never holds the message', () => {
  const composer = read('src/lib/draft-files.ts');
  assert.match(composer, /source: directory \? undefined : file/, 'one file picked by hand, not the files of a whole folder');
  assert.match(composer, /const text = file\.kind === 'text' && !!file\.source && file\.saved === undefined;/);
  assert.match(composer, /saved: saved\.name, content: attachedText\(file\.name, file\.original \?\? '', saved\.name\)/);
  assert.match(composer, /if \(text\) \{ finish\(owner, file\.id, \{ \.\.\.file, saved: '' \}\); continue; \}/);
  const chat = read('src/screens/Chat.tsx');
  assert.match(chat, /const texts = !streaming && !awaitingQuestion && canChat && !disputed && getState\(\)\.connection === 'live' && files\.some\(unsavedText\);/);
  assert.match(chat, /if \(session && \(pdfs \|\| texts\)\) \{/);
  assert.match(chat, /ready\.push\(\{ id, name, size, kind, content, original, saved \}\)/);
});
