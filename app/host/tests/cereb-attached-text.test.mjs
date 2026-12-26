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
  assert.equal(chat.match(/shownAttached\(m\.content, attachedLabel\)/g)?.length, 2, 'the plain bubble and the markdown one');
  for (const tongue of ['en', 'fr', 'de', 'es', 'he', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    assert.match(JSON.parse(read(`src/locales/cereb-${tongue}.json`)).cereb92, /\{0\}/, tongue);
  }
});

test('the composer labels every attached text that way', () => {
  const composer = read('src/components/ComposerControls.tsx');
  assert.match(composer, /texts\.push\(attachedText\(path, text\)\)/);
  assert.doesNotMatch(composer, /`File: \$\{path\}/);
});
