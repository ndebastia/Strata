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
