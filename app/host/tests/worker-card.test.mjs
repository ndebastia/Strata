// Cereb (patch 0035): the Tasks board carries one read-only card for Cereb's worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const compiled = await build({ stdin: { contents: "export * from './src/lib/board';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', loader: { '.json': 'json' } });
const { boardCards } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);

const NOW = Date.parse('2026-12-15T08:00:00Z');
const input = (over = {}) => ({ tasks: [], sessions: [], liveChats: [], loopChats: [], pending: null, activeSession: null, now: NOW, ...over });

test('the worker card is in progress, owned by Cereb, with its goal and how the episode ended', () => {
  const b = boardCards(input({ worker: { at: NOW - 60_000, goal: 'competence:read_file', outcome: 'fait', effect: 'lu sans erreur' } }));
  const card = b.columns.running.find(c => c.id === 'worker');
  assert.ok(card, 'one worker card');
  assert.equal(card.owner, 'cereb');
  assert.equal(card.source, 'background');
  assert.equal(card.line, 'competence:read_file - lu sans erreur');
  assert.deepEqual(card.chip, { text: 'fait', tone: 'good' });
});

test('no worker card while the gateway does not answer', () => {
  const b = boardCards(input({ worker: null }));
  assert.equal(b.columns.running.some(c => c.id === 'worker'), false);
});
