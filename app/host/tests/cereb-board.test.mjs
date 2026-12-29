// Cereb (patches 0030 and 0127): what Cereb finished and what it asks, on the Tasks board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const compiled = await build({ stdin: { contents: "export * from './src/lib/board';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', loader: { '.json': 'json' } });
const { boardCards } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);

const NOW = Date.parse('2026-12-15T08:00:00Z');
const input = (over = {}) => ({ tasks: [], sessions: [], liveChats: [], loopChats: [], pending: null, activeSession: null, now: NOW, ...over });

const S = NOW / 1000;
const episode = (over = {}) => ({ at: S - 600, goal: 'interet:genealogie:1', title: 'Genealogie', outcome: 'fait', effect: 'trois actes compares', sources: 3, ...over });

test('what Cereb finished today is on the board, the latest pass of each goal, whatever its outcome', () => {
  const b = boardCards(input({ recent: [episode(), episode({ at: S - 7200, effect: 'ancien' }), episode({ goal: 'banc:1', title: 'Banc', outcome: 'echec', effect: '', sources: 0 })] }));
  assert.deepEqual(b.columns.done.map(c => [c.title, c.owner, c.source, c.chip.text, c.chip.tone]), [
    ['Genealogie', 'cereb', 'background', 'Finished', 'good'], ['Banc', 'cereb', 'background', 'No result', 'plain']]);
  const [study, bench] = b.columns.done;
  assert.equal(study.line, 'trois actes compares');
  assert.deepEqual(study.meta, { text: '{0} sources', params: [3] });
  assert.equal(study.at, (S - 600) * 1000);
  assert.equal(bench.meta, undefined);
  assert.equal(b.need, 0, 'a failed pass is Cereb\'s to retry, not the person\'s to answer');
});

test('a goal only the person can settle waits for them, with Cereb\'s proposal and one way to answer', () => {
  const b = boardCards(input({ asking: [{ id: 'banc:hle', title: 'Progresser sur HLE', proposal: 'voter sur trois passes' }] }));
  const [card] = b.columns.waiting;
  assert.deepEqual([card.title, card.line, card.primary, card.owner], ['Progresser sur HLE', 'voter sur trois passes', 'answer-goal', 'cereb']);
  assert.equal(b.need, 1);
  assert.equal(b.columns.running.length, 0, 'a pass that ended is never shown under way');
});
