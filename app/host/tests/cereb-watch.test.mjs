// Cereb (patch 0004): the status line and the points to watch at the top of the Cereb screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stackStatus, watchItems } from '../src/lib/cereb-watch.ts';

const live = { engine: { ready: true }, memory: { embed_online: true, experience: 1240 } };

test('a healthy stack reads as one plain sentence with its counts', () => {
  const status = stackStatus(live, { ok: true, pending: [] }, { open: 3, for_operator: 0 });
  assert.deepEqual(status, { tone: 'ok', text: 'tout va bien', details: ['3 buts actifs', `${(1240).toLocaleString('fr-FR')} expériences`] });
});

test('the first problem is named, in the order gateway, engine, refusals, embeddings', () => {
  assert.equal(stackStatus(null, null, null).text, 'passerelle injoignable');
  assert.equal(stackStatus(null, null, null).tone, 'danger');
  // Stopped on purpose: the operator's own command is not an outage.
  assert.deepEqual(stackStatus(null, null, null, 'Cereb est arrêté'), { tone: 'warn', text: 'Cereb est arrêté', details: [] });
  assert.equal(stackStatus({ ...live, engine: { ready: false } }, { ok: true, pending: [{}] }, null).text, 'moteur muet');
  assert.equal(stackStatus(live, { ok: true, pending: [{}, {}] }, null).text, '2 refus de sûreté en attente');
  assert.equal(stackStatus({ ...live, memory: { embed_online: false } }, { ok: true, pending: [] }, null).text, 'embeddings hors service : recherche lexicale');
});

test('an outage the health pass recorded is the headline, not "tout va bien"', () => {
  // 2026-12-26: both solid-state disks were over their day of writes behind a screen that read "tout va bien".
  const disk = { check: 'disque:E:', since: 60, detail: '586 Go ecrits en 24 h, au-dela de 250' };
  const one = stackStatus({ ...live, health: { read: 120, down: [disk] } }, { ok: true, pending: [] }, null);
  assert.deepEqual([one.tone, one.text], ['warn', "disque E: au-delà de son budget d'écritures (586 Go en 24 h)"]);
  const low = stackStatus({ ...live, health: { down: [{ check: 'poste:RAM et swap', detail: '6.2 Go libres, sous 10 ; fermer VS Code rend celle de 1 processus' }] } }, null, null);
  assert.equal(low.text, 'mémoire du poste basse : 6.2 Go libres, sous 10');
  assert.ok(low.details.includes('fermer VS Code rend celle de 1 processus'));
  const two = stackStatus({ ...live, health: { down: [disk, { check: 'instance:8821', since: 90, detail: 'muette' }] } }, null, null);
  // The headline is one short pill: with several outages it names them, and what each one read goes to the details.
  assert.equal(two.text, '2 pannes : disque E:, instance 8821');
  assert.deepEqual(two.details.slice(0, 2), ['disque E: 586 Go écrits en 24 h', 'instance 8821 : muette']);
  assert.ok(!one.details.some(detail => detail.includes('disque')), 'one outage says everything in the headline');
  assert.equal(stackStatus({ ...live, health: { read: 120, down: [] } }, null, null).text, 'tout va bien');
  assert.equal(stackStatus({ ...live, engine: { ready: false }, health: { down: [disk] } }, null, null).text, 'moteur muet', 'a mute engine comes first');
});

test('an open camera is said in the details', () => {
  const state = { ...live, senses: { vision: { publisher: { on: true } } } };
  assert.ok(stackStatus(state, { ok: true, pending: [] }, null).details.includes('caméra ouverte'));
});

test('nothing to watch gives an empty list', () => {
  assert.deepEqual(watchItems(live, { ok: true, pending: [] }, { open: 1, for_operator: 0 }), []);
  assert.deepEqual(watchItems(live, null, null), [], 'a safety view not read yet is not a point');
});

test('each point to watch names its place', () => {
  const state = { ...live, memory: { embed_online: true, semantic_error: { count: 2, message: 'timeout', when: 1000 } } };
  const items = watchItems(state, { ok: true, pending: [{}] }, { for_operator: 1 }, 1060);
  assert.deepEqual(items.map(item => item.target), ['safety', 'planning', 'memory']);
  assert.equal(items[0].text, '1 refus de sûreté en attente');
});

test('an embedding error is a point to watch while it is recent, not forever', () => {
  // The gateway keeps the last error and a count that never falls: a timeout while the
  // embeddings started (2026-12-20) stayed in the box hours after they answered again.
  const state = (when, online = false) => ({ ...live, memory: { embed_online: online, semantic_error: { count: 1, message: 'TimeoutError', when } } });
  assert.deepEqual(watchItems(state(1000), null, null, 1000 + 9 * 60).map(item => item.target), ['memory']);
  assert.deepEqual(watchItems(state(1000), null, null, 1000 + 11 * 60), []);
  assert.deepEqual(watchItems(state(1000, true), null, null, 1000 + 60).map(item => item.target), ['memory']);
  assert.deepEqual(watchItems(state(1000, true), null, null, 1000 + 3 * 60), [], 'they answer again: nothing is left to do');
});

test('an unreadable safety journal is a point to watch, not silence', () => {
  const items = watchItems(live, { ok: false }, null);
  assert.deepEqual(items.map(item => [item.target, item.text]), [['safety', 'journal de sûreté illisible']]);
});

test('lines that wait for their vector are said late, not broken', () => {
  const { text } = stackStatus({ ...live, health: { down: [{ check: 'memoire:vecteurs', detail: '204 lignes sans vecteur (au-dela de 100)' }] } }, { ok: true, pending: [] }, null);
  assert.equal(text, 'mémoire : 204 lignes à indexer');
});
