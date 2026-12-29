// Cereb (patch 0004): the activity stream of the Cereb screen (Aujourd'hui > Activité), every component on one timeline.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');

async function load() {
  const bundle = await build({
    stdin: { contents: `export { mergeEvents, eventText, foldRepeats, originTone, ORIGINS } from './src/components/Cognition.tsx';`, resolveDir: root },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    plugins: [{ name: 'ui-kit-stub', setup(b) {
      b.onResolve({ filter: /components\/ui$/ }, () => ({ path: 'ui', namespace: 'test-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({ contents: 'export const Icon = () => null; export const Btn = () => null;' }));
    } }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}


const event = (seq, kind, text, extra = {}) => ({ seq, ts: 1797446800 + seq, origin: 'operateur', kind, text, turn: '1a3ec2bb', live: false, ...extra });

test('a thought being written is one line that grows in place, then closes', async () => {
  const { mergeEvents } = await load();
  let rows = mergeEvents([], [event(1, 'tour', 'question recue')]);
  rows = mergeEvents(rows, [event(2, 'pensee', 'L', { live: true })]);
  rows = mergeEvents(rows, [event(3, 'pensee', "L'utilisateur", { live: true }), event(4, 'outil', 'appelle present')]);
  assert.deepEqual(rows.map((row) => row.kind), ['outil', 'pensee', 'tour']);
  assert.equal(rows[1].text, "L'utilisateur");
  rows = mergeEvents(rows, [event(5, 'pensee', "L'utilisateur demande une image.")]);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].live, false);
  rows = mergeEvents(rows, [event(6, 'pensee', 'Seconde pensee', { live: true })]);
  assert.equal(rows.length, 4, 'a closed thought is never overwritten by the next one');
});

test('a reconnection replays the backlog without doubling it; a restarted gateway is a new life', async () => {
  const { mergeEvents } = await load();
  const backlog = [event(1, 'tour', 'a'), event(2, 'fin', 'b')];
  let rows = mergeEvents([], backlog);
  rows = mergeEvents(rows, backlog);
  assert.equal(rows.length, 2);
  rows = mergeEvents(rows, [{ ...event(1, 'tour', 'apres redemarrage'), ts: 1797449999 }]);
  assert.equal(rows.length, 3);
  assert.equal(mergeEvents([], Array.from({ length: 50 }, (_, index) => event(index + 1, 'idle', 'x')), 10).length, 10);
});

test('a line takes its place by the time it happened, not by the time it arrived', async () => {
  const { mergeEvents } = await load();
  let rows = mergeEvents([], [event(1, 'tour', 'question'), event(3, 'fin', 'fini')]);
  rows = mergeEvents(rows, [{ ...event(4, 'plan', 'plan du travailleur', { turn: '' }), ts: 1797446802 }]);
  assert.deepEqual(rows.map((row) => row.kind), ['fin', 'plan', 'tour']);
  rows = mergeEvents(rows, [{ ...event(5, 'agenda', 'progression_judge commence', { turn: '' }), ts: 1797446700 }]);
  assert.equal(rows.at(-1).kind, 'agenda');
});

test('the services speak ASCII and get their accents; a model keeps its own words', async () => {
  const { eventText } = await load();
  assert.equal(eventText({ origin: 'skynet', kind: 'modele', text: 'moteur : modele de texte decharge' }), 'moteur : modèle de texte déchargé');
  assert.equal(eventText({ origin: 'operateur', kind: 'pensee', text: 'resume the plan' }), 'resume the plan');
});

test('each origin has its own colour', async () => {
  const { ORIGINS, originTone } = await load();
  assert.deepEqual(Object.keys(ORIGINS), ['operateur', 'cereb', 'skylab', 'skynet']);
  assert.equal(new Set(Object.values(ORIGINS).map((tone) => tone.color)).size, 4);
  assert.equal(originTone('inconnu').label, 'inconnu');
});

test('the stream lives on the Cereb screen only, never in a conversation', async () => {
  const screen = await readFile(resolve(root, 'src/components/CerebToday.tsx'), 'utf8');
  assert.match(screen, /<CognitionPanel title="Activité" \/>/);
  assert.doesNotMatch(screen, /bandeau|bande du chat/, 'Activity must not send the operator to a band the chat no longer has');
  const chat = await readFile(resolve(root, 'src/screens/Chat.tsx'), 'utf8');
  assert.doesNotMatch(chat, /CerebVision|CognitionPanel|TurnFlow/);
});

test('neighbours that say the same thing are one line with its count, a live one never', async () => {
  const { foldRepeats } = await load();
  const rows = [event(5, 'pensee', 'x', { live: true }), event(4, 'pensee', 'x'), event(3, 'outil', 'cycles reportes'), event(2, 'outil', 'cycles reportes'), event(1, 'tour', 'q')];
  assert.deepEqual(foldRepeats(rows).map(({ row, times }) => [row.seq, times]), [[5, 1], [4, 1], [3, 2], [1, 1]]);
});
