// #4913: a new chat could only be started from the one "New chat" button, in whichever workspace happened to be active. Each workspace row in the
// sidebar now has its own New chat button: it makes that workspace the active one (newSession starts a chat in the active workspace) and starts the chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = name => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LANGS = ['en', 'zh', 'ja', 'de', 'es', 'ru', 'pt', 'ko', 'fr', 'he'];
const TEXT = 'New chat in {0}';

// Cereb patch 0098: the rows are folders (CerebFolders.tsx); the button of one without a place on the disk sorts the new chat into it.
test('each folder row has a New chat button that starts a chat in that folder', () => {
  const side = src('components/CerebFolders.tsx');
  assert.match(side, /<IconBtn name="new-chat" [^\n]*onClick=\{\(\) => startIn\(folder, workspaces\)\}\/>/);
  const start = side.slice(side.indexOf('function startIn('), side.indexOf('export function CerebFolders('));
  const order = ['setActiveWorkspace(place)', 'newSession()', "action: 'move'"].map(s => start.indexOf(s));
  assert.ok(order[0] >= 0 && order[1] > order[0] && order[2] > order[1], 'the place is made active, the chat started, then sorted');
});

test('three actions on a workspace row sit side by side, not on top of each other', () => {
  const css = src('styles/liquid.css').replace(/\r\n/g, '\n');
  const right = n => Number(new RegExp(`\\.ws__row > \\.st-btn--icon:nth-last-child\\(${n}\\) \\{\\n  right: (\\d+)px;`).exec(css)?.[1]);
  const spots = [2, right(2), right(3)];            // Remove (last), Rename, New chat; a button is 28px wide
  assert.deepEqual(spots, [2, 30, 58]);
  assert.ok(spots[1] - spots[0] >= 28 && spots[2] - spots[1] >= 28, 'each button clears the next');
});

test('the chat is started in the active workspace (the rule the button relies on)', () => {
  const store = src('lib/store.ts');
  assert.match(store, /workspace: state\.workspaces\.find\(w => w\.id === state\.activeWorkspace\)\?\.path \?\? state\.workspacePath/);
  assert.match(store, /export function setActiveWorkspace\(id: string\) \{\n  set\(\{ activeWorkspace: id \}\);/);
  assert.match(store, /if \(!hasNewDraft\(state\.activeWorkspace, source\)\) return false;/);
  assert.match(src('lib/commands.ts'), /id: 'new', label: 'New chat'[^\n]*run: \(\) => (?:\{ leaveFolder\(\); )?go\('chat', resumeNewDraft\('command'\) \? undefined : newSession\(\)\.id\)/);
});

test('the button text is in the catalog in all ten languages, with the workspace name in it, German with the usual form', () => {
  const cat = Object.fromEntries(LANGS.map(l => [l, JSON.parse(readFileSync(new URL(`../src/locales/guic-${l}.json`, import.meta.url), 'utf8'))]));
  const key = Object.keys(cat.en).find(k => cat.en[k] === TEXT);
  assert.ok(key, `${TEXT} is in guic-en.json`);
  for (const l of LANGS) assert.ok(cat[l][key].includes('{0}'), `${l} keeps {0}`);
  assert.match(cat.de[key], /^Neuer Chat in \{0\}$/);
});
