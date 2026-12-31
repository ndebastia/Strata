// Cereb (patch 0160): the gateway's reading of a turn leaves inside its `done` frame, the last one the page reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withTurnReading } from '../server/cereb-done.mjs';
import { cerebReading } from '../src/lib/cereb-reading.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const READ = { memories: [{ kind: 'fait', text: 'chien=Pixel' }], decisions: ['0a1b'], folded: 0, context: null, settings: { effort: 'high', short: false, temperature: 0.6, temperatureBy: 'cereb' } };
const NOTHING = { memories: [], decisions: [], folded: 0, context: null, settings: null };

test('the done frame carries the reading, and frames written meanwhile keep their order', async () => {
  const out = [];
  let release;
  const held = withTurnReading(f => out.push(f), () => new Promise(r => { release = () => r(READ); }));
  held.write({ type: 'delta', text: 'a' });
  assert.deepEqual(out, [{ type: 'delta', text: 'a' }]);          // nothing waits before a done
  held.write({ type: 'done', requestId: 'r1' });
  held.write({ type: 'title', title: 't' });
  assert.equal(out.length, 1);                                    // the done waits for the gateway, and what follows waits behind it
  await new Promise(r => setTimeout(r, 5));
  release();
  await held.settled();
  assert.deepEqual(out.map(f => f.type), ['delta', 'done', 'title']);
  assert.deepEqual(out[1], { type: 'done', requestId: 'r1', cereb: READ });
});

test('a cancelled done leaves at once, and a turn the gateway knows nothing of leaves as it is', async () => {
  const out = [];
  let asked = 0;
  const held = withTurnReading(f => out.push(f), async () => { asked++; return NOTHING; });
  held.write({ type: 'done', cancelled: true });
  assert.deepEqual(out, [{ type: 'done', cancelled: true }]);
  assert.equal(asked, 0);
  await held.settled();
  held.write({ type: 'done', requestId: 'r2' });
  await held.settled();
  assert.deepEqual(out[1], { type: 'done', requestId: 'r2' });
  const failing = withTurnReading(f => out.push(f), async () => { throw new Error('gateway'); });
  failing.write({ type: 'done', requestId: 'r3' });
  await failing.settled();
  assert.deepEqual(out[2], { type: 'done', requestId: 'r3' });
});

test('the host holds its done for the reading, awaits it before the response ends, and the page keeps it on the answer', () => {
  const index = source('server/index.mjs');
  assert.match(index, /const held = withTurnReading\(frame => \{ journal\?\.frame\(frame\); writeFrame\(res, frame\); \},\n\s+\(\) => controller\.signal\.aborted \? null : turnReading\(cerebRoot\(\), message, asked\)\);/);
  assert.match(index, /\} finally \{\n\s+await held\.settled\(\);/);
  assert.doesNotMatch(index, /type: 'cereb-memories'/);
  const store = source('src/lib/store.ts');
  assert.doesNotMatch(store, /type === 'cereb-memories'/);
  assert.match(store, /\.\.\.cerebReading\(frame\.cereb\),/);
  assert.match(source('src/screens/Chat.tsx'), /<MemoriesUsed message=\{m\}\/>/);
});

test('the reading of a done frame lands on the reply, and no reading changes nothing', () => {
  assert.deepEqual(cerebReading(undefined), {});
  assert.deepEqual(cerebReading('x'), {});
  assert.deepEqual(cerebReading(READ), { cerebMemories: READ.memories, decisions: ['0a1b'], contextFolded: 0, contextParts: undefined, cerebSettings: READ.settings });
  const window = { consignes: 1, outils: 2, memoire: 3, echanges: 4, resultats: 5, lu: 15, fenetre: 131072, replie: 80000, retires: 0 };
  assert.deepEqual(cerebReading({ memories: [], decisions: [], folded: 80000, context: window, settings: null }),
    { cerebMemories: [], decisions: [], contextFolded: 80000, contextParts: window, cerebSettings: undefined });
});
