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

test('a conversation without a known folder stays in the list, under the first one', () => {
  // Seen 2026-12-24: the voice conversations (no folder) left the sidebar as soon as a second folder existed.
  const sidebar = readFileSync(resolve(import.meta.dirname, '..', 'src/app/Sidebar.tsx'), 'utf8');
  assert.ok(sidebar.includes('matching.filter(s => (workspaceIdForSession(workspaces, s) ?? workspaces[0]?.id) === w.id)'));
});

// Cereb (patch 0073): the folder a chat opens in is shown and moved from the page.
import { rootMoved } from '../server/cereb-workspaces.mjs';

const listed = [{ id: 'root', name: 'Vocal', path: documents }, { id: 'ws_cereb', name: 'Essais', path: code }];

test('the first folder moves and keeps its id, its name and the chats of the folder it leaves', () => {
  const moved = rootMoved(listed, archive);
  assert.deepEqual(moved, [{ id: 'root', name: 'Vocal', path: archive, aliases: [documents] }, listed[1]]);
  assert.equal(rootMoved(moved, archive), moved);
  // Moved back, the folder it returns to is its path again, no longer an earlier one.
  assert.deepEqual(rootMoved(moved, documents)[0], { id: 'root', name: 'Vocal', path: documents, aliases: [archive] });
});

test('the first folder does not move onto a folder already listed, and an empty list has nothing to move', () => {
  assert.throws(() => rootMoved(listed, code), /already in your workspaces/);
  assert.throws(() => rootMoved([], archive), /No workspace/);
});

test('the host moves only the first folder, to a real folder outside the app, and the page shows where each folder is', () => {
  const host = readFileSync(resolve(import.meta.dirname, '..', 'server/index.mjs'), 'utf8');
  const route = host.slice(host.indexOf("path.startsWith('/api/workspaces/') && method === 'PATCH'"), host.indexOf("path.startsWith('/api/workspaces/') && method === 'DELETE'"));
  for (const guard of ['id !== workspaces[0]?.id', 'isDirectory()', 'insideApp(target)', 'rootMoved(workspaces, target)', 'saveWorkspaces()']) assert.ok(route.includes(guard), guard);
  const sidebar = readFileSync(resolve(import.meta.dirname, '..', 'src/app/Sidebar.tsx'), 'utf8');
  assert.ok(sidebar.includes('renameWs.path') && sidebar.includes('moveWorkspace(renameWs.id, path)'));
  assert.ok(sidebar.includes('renameWs.id === workspaces[0]?.id && pageIsOnThisComputer(window.location.hostname)'));
});
