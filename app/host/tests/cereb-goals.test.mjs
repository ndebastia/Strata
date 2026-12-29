// Cereb (patch 0127): which goals wait for the person, the version in the title, the list of models of the API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askingGoals, heldGoals } from '../src/lib/cereb-goals.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a goal waits for the person until they answer it, and only with something to answer', () => {
  const goals = [
    { id: 'a', title: 'A', status: 'en attente', proposal: 'cause et remede' },
    { id: 'b', title: 'B', status: 'en attente', proposal: 'fait', applied: 1 },
    { id: 'c', title: 'C', status: 'en attente' },
    { id: 'd', title: 'D', status: 'ouvert', proposal: 'en cours' },
  ];
  assert.deepEqual(heldGoals(goals).map(goal => goal.id), ['a', 'b']);
  assert.deepEqual(askingGoals(goals).map(goal => goal.id), ['a']);
  assert.deepEqual(askingGoals(undefined), []);
});

test('an answer can be taken back: only the one already given is closed', () => {
  const kit = source('src/components/CerebKit.tsx');
  assert.match(kit, /disabled=\{busy \|\| heard === 'encourager'\}/);
  assert.match(kit, /disabled=\{busy \|\| heard === 'ecarter'\}/);
});

test('the title names Cereb by its own version, and the API lists the models it answers with', () => {
  assert.match(source('src/app/App.tsx'), /formatWindowTitle\(cereb \?\? appVersion, servedEngine\)/);
  assert.match(source('server/index.mjs'), /CEREB_GATEWAY_URL&&method==='GET'&&path==='\/v1\/models'/);
});
