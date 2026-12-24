// Cereb (patch 0060): an empty chat opens on subjects and a tour.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('the chat opens on the welcome in both empty places, and a subject only fills the message box', async () => {
  const chat = await readFile(resolve(root, 'src/screens/Chat.tsx'), 'utf8');
  assert.equal(chat.split('<CerebWelcome loaded={!!loaded} onPickPrompt=').length - 1, 2);
  assert.doesNotMatch(chat, /<UsageDashboard/);
  const welcome = await readFile(resolve(root, 'src/components/CerebWelcome.tsx'), 'utf8');
  assert.match(welcome, /onClick=\{\(\) => onPickPrompt\(topic\.prompt\)\}/);
  assert.match(welcome, /gatewayUrl\('\/api\/welcome'\)/);
});
