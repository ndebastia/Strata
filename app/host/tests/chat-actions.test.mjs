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

test('in the rail, a recent chat opens the same actions menu on a right click or a long press', () => {
  // Seen 2026-12-20: the operator had to widen the sidebar to rename a chat; the rail had no menu.
  const sidebar = read('src/app/Sidebar.tsx');
  assert.match(sidebar, /<RecentChatLink key=\{session\.id\} session=\{session\} slot=\{index \+ 1\} [^\n]*onMenu=\{openMenu\}\/>/);
  assert.match(sidebar, /onContextMenu=\{e => \{ if \(!onMenu\) return; e\.preventDefault\(\); setOpen\(false\); onMenu\(session\.id, e\.currentTarget\); \}\}/);
});
