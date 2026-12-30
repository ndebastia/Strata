// Cereb (patch 0046): a line the app adds to a reply stays a paragraph of its own once translated.
// Seen 2026-12-16: "Je vais lister le dossier courant.L'assistant s'est arrete sans reponse finale." in the stored reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { guardNote } from '../server/agent/turn-guard.mjs';

test('the host sends its note after a paragraph break', () => {
  assert.match(guardNote('work-only').text, /^\n\n\S/);
});
