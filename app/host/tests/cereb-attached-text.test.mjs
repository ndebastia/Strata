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
const { attachedText } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('an attached text says it is open and whole, before its text', () => {
  assert.equal(attachedText('notes/a.md', 'ligne 1\nligne 2'),
    'Attached file: notes/a.md (already open: its full text follows, answer from it)\n\nligne 1\nligne 2');
});

test('the composer labels every attached text that way', () => {
  const composer = read('src/components/ComposerControls.tsx');
  assert.match(composer, /texts\.push\(attachedText\(path, text\)\)/);
  assert.doesNotMatch(composer, /`File: \$\{path\}/);
});
