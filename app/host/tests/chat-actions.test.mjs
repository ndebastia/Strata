// Cereb (patch 0054): a chat's actions (rename, pin, delete) stay reachable on a phone and in the rail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');

test('where nothing hovers, the chat actions button is shown and takes a touch', () => {
  // Seen 2026-12-20: the button appears on :hover only, and a phone (the remote chat) never hovers.
  const css = read('src/styles/liquid.css');
  // `.navsessions .row .st-btn--icon` (three classes) hides it too: each selector must outweigh it.
  const touch = /@media \(hover: none\) \{\n  \.navsessions \.row \.session-overflow\.session-overflow,\n  \.task-tree-row \.session-overflow\.session-overflow,\n  \.task-tree \.navsessions \.row \.session-overflow\.session-overflow \{\n    opacity: 1;\n    pointer-events: auto;\n  \}/;
  assert.match(css, touch);
  assert.match(css, /@media \(hover: none\) \{[^@]*\.ws__session \.navsession__time \{\n    opacity: 0;/);
});
