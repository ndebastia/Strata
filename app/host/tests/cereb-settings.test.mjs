// Cereb (patches 0157, 0159): before a first reply the Performance panel says what is known of the chosen model,
// "Response settings" shows what Cereb's gateway served the last reply with, and a count of pages reads right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { turnReading } from '../server/cereb-memories.mjs';
import { lastServed, servedRows } from '../src/lib/cereb-settings.ts';
import { idleNote } from '../src/lib/performance-idle.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

async function gateway(read) {
  const server = createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(read)); }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { root: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) };
}

test('the settings a turn was served with come back as the gateway said them, or not at all', async () => {
  const served = { effort: 'high', short: false, temperature: 0.6, temperature_by: 'cereb' };
  for (const [settings, expected] of [
    [served, { effort: 'high', short: false, temperature: 0.6, temperatureBy: 'cereb' }],
    [{ effort: 'moteur', short: true, temperature: null, temperature_by: 'someone' }, { effort: 'moteur', short: true, temperature: null, temperatureBy: 'moteur' }],
    [{ effort: 'HIGH; rm', temperature: 2 }, null],
    [{}, null],
    [undefined, null],
  ]) {
    const g = await gateway({ memories: [], decisions: [], folded: 0, settings });
    try { assert.deepEqual((await turnReading(g.root, 'question', 1)).settings, expected); } finally { await g.close(); }
  }
  assert.equal((await turnReading('', 'question', 1)).settings, null);
  assert.match(source('server/index.mjs'), /read\.context \|\| read\.settings\) write\(\{ type: 'cereb-memories'/);
  assert.match(source('src/lib/store.ts'), /cerebSettings: \(frame\.settings as ChatMessage\['cerebSettings'\]\) \?\? undefined/);
});

test('each served value is read with who set it', () => {
  assert.deepEqual(servedRows({ effort: 'high', short: false, temperature: 0.6, temperatureBy: 'cereb' }), [
    { label: 'Reasoning level', value: 'High', note: null },
    { label: 'Temperature', value: 0.6, note: 'chosen by Cereb' },
  ]);
  assert.deepEqual(servedRows({ effort: 'medium', short: true, temperature: 1.1, temperatureBy: 'appelant' }), [
    { label: 'Reasoning level', value: 'Medium', note: 'cut short by Cereb' },
    { label: 'Temperature', value: 1.1, note: 'asked by the app' },
  ]);
  assert.deepEqual(servedRows({ effort: 'moteur', short: false, temperature: null, temperatureBy: 'moteur' }), [
    { label: 'Reasoning level', value: 'Engine default', note: null },
    { label: 'Temperature', value: 'Engine default', note: null },
  ]);
  assert.equal(servedRows({ effort: 'none', short: false, temperature: null, temperatureBy: 'moteur' })[0].value, 'Off');
});

test('the settings shown are those of the latest reply that has some', () => {
  const first = { effort: 'low', short: false, temperature: 0.2, temperatureBy: 'cereb' };
  const last = { effort: 'high', short: false, temperature: 0.6, temperatureBy: 'cereb' };
  assert.equal(lastServed(undefined), null);
  assert.equal(lastServed([{ role: 'user' }, { role: 'assistant' }]), null);
  assert.equal(lastServed([{ role: 'assistant', cerebSettings: first }, { role: 'user' }, { role: 'assistant', cerebSettings: last }, { role: 'user' }, { role: 'assistant' }]), last);
});

test('on Cereb the menu opens the served settings; another API model keeps its provider\u2019s', () => {
  const bar = source('src/components/ChatToolbar.tsx');
  assert.match(bar, /disabled=\{!!remote && !onCereb\}/);
  assert.match(bar, /onCereb \? <CerebResponseSettings open=\{settings\} session=\{session\}/);
  const dialog = source('src/components/CerebResponseSettings.tsx');
  assert.match(dialog, /lastServed\(session\?\.messages\)/);
  for (const lang of ['en', 'fr', 'de', 'es', 'pt', 'ru', 'zh', 'ja', 'ko', 'he']) {
    const words = JSON.parse(source(`src/locales/cereb-${lang}.json`));
    for (const key of ['cereb176', 'cereb177', 'cereb178', 'cereb179', 'cereb180', 'cereb181']) assert.ok(words[key], `${lang} ${key}`);
  }
});

test('before a first reply the panel says one thing once: what will come, or nothing when the state already tells why', () => {
  const soon = 'Speed and timing will appear with the first reply.';
  assert.equal(idleNote('Model selected', { remote: true, ready: false, residency: false }), soon);
  assert.equal(idleNote('Model available', { remote: true, ready: false, residency: false }), soon);
  assert.equal(idleNote('Model unavailable', { remote: true, ready: false, residency: false }), null);
  assert.equal(idleNote('Server unavailable', { remote: true, ready: false, residency: false }), null);
  assert.equal(idleNote('Checking connection\u2026', { remote: true, ready: false, residency: false }), null);
  assert.equal(idleNote('Model ready', { remote: false, ready: true, residency: false }), soon);
  assert.equal(idleNote('No model loaded', { remote: false, ready: false, residency: false }), 'Load a model to start chatting.');
  assert.equal(idleNote('Loading model\u2026', { remote: false, ready: false, residency: true }), 'Loading model\u2026');
  const panel = source('src/components/PerformancePanel.tsx');
  assert.match(panel, /\(reply \|\| ready \|\| \(apiModel && max\)\) && <Context/);
  assert.match(panel, /!reply && chosen && <section className="perf-meta"><Row label="Model">\{chosen\}<\/Row><\/section>/);
  // a store selector returns a value that compares equal from one read to the next, never a fresh object
  assert.match(panel, /const chosen = useStore\(s => chosenRemote\([^\n]+\)\?\.model\.name\);/);
  assert.match(source('src/components/ChatToolbar.tsx'), /const onCereb = useStore\(s => onCerebGateway\(chosenRemote\([^\n]+\)\?\.connection\.baseUrl\)\);/);
});

test('a count of pages reads right for one page as for several, in the page\u2019s language (patch 0159)', () => {
  const chat = source('src/screens/Chat.tsx');
  assert.match(chat, /'Cited pages opened: \{0\} of \{1\}' : 'Pages opened: \{0\} of \{1\}'/);
  const en = JSON.parse(source('src/locales/cereb-en.json')), fr = JSON.parse(source('src/locales/cereb-fr.json'));
  assert.equal(en.cereb166, 'Cited pages opened: {0} of {1}');
  assert.equal(en.cereb167, 'Pages opened: {0} of {1}');
  assert.equal(fr.cereb166, 'Pages cit\u00e9es ouvertes : {0} sur {1}');
});
