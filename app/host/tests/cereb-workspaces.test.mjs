// Cereb (patch 0061): folders of the same name are told apart, and no conversation leaves the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nameApart, namesApart } from '../server/cereb-workspaces.mjs';

const code = join(resolve('/sources'), 'cereb');
const documents = join(resolve('/home/Documents'), 'cereb');
const archive = join(resolve('/disk/Documents'), 'cereb');

test('a second folder of the same name carries the folder above it', () => {
  // Seen 2026-12-24: two entries "cereb", one the repository, the other made by hand in Documents.
  assert.equal(nameApart(documents, []), 'cereb');
  assert.equal(nameApart(documents, [{ name: 'cereb', path: code }]), 'cereb (Documents)');
  assert.equal(nameApart(archive, [{ name: 'cereb' }, { name: 'cereb (Documents)' }]), archive);
});

test('a saved list is read with its duplicates told apart, and a chosen name is kept', () => {
  const saved = [{ id: 'root', name: 'cereb', path: code }, { id: 'a', name: 'cereb', path: documents }, { id: 'b', name: 'Photos', path: archive }];
  assert.deepEqual(namesApart(saved).map((w) => w.name), ['cereb', 'cereb (Documents)', 'Photos']);
});

// A conversation without a known folder stays in the list: see `folderOfChat` in cereb-collections.test.mjs (patch 0098).

// Cereb (patch 0073): the folder a chat opens in is shown and moved from the page.
import { placeMoved } from '../server/cereb-workspaces.mjs';

const listed = [{ id: 'root', name: 'Vocal', path: documents }, { id: 'ws_cereb', name: 'Essais', path: code }];

test('the first folder moves and keeps its id, its name and the chats of the folder it leaves', () => {
  const moved = placeMoved(listed, 'root', archive);
  assert.deepEqual(moved, [{ id: 'root', name: 'Vocal', path: archive, aliases: [documents] }, listed[1]]);
  assert.equal(placeMoved(moved, 'root', archive), moved);
  // Moved back, the folder it returns to is its path again, no longer an earlier one.
  assert.deepEqual(placeMoved(moved, 'root', documents)[0], { id: 'root', name: 'Vocal', path: documents, aliases: [archive] });
});

test('the first folder does not move onto a folder already listed, and an empty list has nothing to move', () => {
  assert.throws(() => placeMoved(listed, 'root', code), /already in your workspaces/);
  assert.throws(() => placeMoved([], 'root', archive), /not in your list/);
  // The capture of 2026-12-28: a folder of the sidebar still worked in Cereb's code, with no way to change it.
  assert.deepEqual(placeMoved(listed, 'ws_cereb', archive), [listed[0], { id: 'ws_cereb', name: 'Essais', path: archive, aliases: [code] }]);
});

test('the host moves a folder only to a real folder outside the app, and the page shows where each folder is', () => {
  const host = readFileSync(resolve(import.meta.dirname, '..', 'server/index.mjs'), 'utf8');
  const route = host.slice(host.indexOf("path.startsWith('/api/workspaces/') && method === 'PATCH'"), host.indexOf("path.startsWith('/api/workspaces/') && method === 'DELETE'"));
  for (const guard of ['isDirectory()', 'insideApp(target)', 'placeMoved(workspaces, id, target)', 'saveWorkspaces()']) assert.ok(route.includes(guard), guard);
  const settings = readFileSync(resolve(import.meta.dirname, '..', 'src/components/ChatDefaultsSetting.tsx'), 'utf8');
  assert.ok(settings.includes('root && pageIsOnThisComputer(window.location.hostname)') && settings.includes('moveWorkspace(root.id, path)'));
  const folders = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebFolders.tsx'), 'utf8');
  assert.ok(folders.includes('title={folder.path ?? folder.name}') && folders.includes('{edit.path}</code>'));
});
