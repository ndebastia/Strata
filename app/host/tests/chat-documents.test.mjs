// Cereb (patch 0056): Word, Excel, PowerPoint and the other standard documents join a chat like a PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

test('a document or a text too big to inline goes to the chat folder, in a new chat made once for the drop', () => {
  const composer = read('src/components/ComposerControls.tsx');
  const rule = /const DOCUMENT = (\/.*\/i);/.exec(composer);
  assert.ok(rule, 'the document rule is declared');
  const document = new Function(`return ${rule[1]};`)();
  for (const name of ['manuel.pdf', 'lettre.docx', 'budget.xlsx', 'expose.pptx', 'note.odt', 'livre.epub', 'roman.mobi', 'roman.azw3', 'album.cbz', 'album.cbr', 'vieux.doc', 'lot.zip'])
    assert.ok(document.test(name), name);
  for (const name of ['photo.jpg', 'notes.txt', 'script.py'])
    assert.ok(!document.test(name), name);
  assert.match(composer, /if \(!directory && \(DOCUMENT\.test\(file\.name\) \|\| \(textTypes\.test\(file\.name\) && file\.size > 256 \* 1024\)\)\) \{\s+\/\/[^\n]+\s+const most = isRemote\(\) \? MAX_ATTACH_BYTES : MAX_ATTACH_HERE_BYTES;\s+if \(file\.size > most\) \{\s+notices\.add/);
  assert.match(read('src/lib/chat-attach-file.ts'), /MAX_ATTACH_HERE_BYTES = 256 \* 1024 \* 1024;/);
  assert.match(read('server/chat-uploads.mjs'), /MAX_UPLOAD_BYTES = 256 \* 1024 \* 1024;/, 'the page and the host agree');
  assert.match(composer, /let chatId = session\?\.id;\n\s+for \(const file of selected\.slice\(0, 64\)\) \{/);
  assert.match(composer, /chatId = newSession\(\)\.id; moveNewDraft\(chatId\); \}\n\s+const saved = await uploadChatFile\(file, chatId\);/);
});

test('the next message names a document as a document, a PDF as a PDF', () => {
  const chat = read('src/screens/Chat.tsx');
  assert.match(chat, /tr\(\/\\\.pdf\$\/i\.test\(a\.name\) \? 'Attached PDF: \{0\}' : 'Attached document: \{0\}', \[a\.name\]\)/);
});

test('the file dialog offers the documents', () => {
  const accept = /export const FILE_ACCEPT = '([^']*)';/.exec(read('src/lib/chat-attach-file.ts'))[1].split(',');
  for (const type of ['.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.epub', '.mobi', '.azw3', '.cbz', '.cbr', '.rtf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
    assert.ok(accept.includes(type), type);
});
