// Cereb (patch 0046): a line the app adds to a reply stays a paragraph of its own once translated.
// Seen 2026-12-16: "Je vais lister le dossier courant.L'assistant s'est arrete sans reponse finale." in the stored reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { guardNote } from '../server/agent/turn-guard.mjs';

const store = readFileSync(resolve(import.meta.dirname, '../src/lib/store.ts'), 'utf8');

test('the host sends its note after a paragraph break', () => {
  assert.match(guardNote('work-only').text, /^\n\n\S/);
});

test('the page keeps that break when it shows the note in the person\'s language', () => {
  const line = store.split('\n').find(l => l.includes("frame.type === 'delta' && typeof frame.key === 'string'"));
  assert.ok(line, 'the translation of keyed lines is still there');
  assert.match(line, /text: \(\/\^\\s\*\/\.exec\(String\(frame\.text \?\? ''\)\)\?\.\[0\] \?\? ''\) \+ tr\(frame\.key/);
});
