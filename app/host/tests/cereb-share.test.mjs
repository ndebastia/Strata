// Cereb (patch 0070): what another app shares reaches the composer. The worker keeps it and sends the person to the
// chat with nothing in the address; the page takes it once, and nothing is sent until the person presses Send.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../public/sw.js';
import { MAX_ATTACH_BYTES } from '../src/lib/chat-attach-file.ts';
import { receiveShared, sharedText, takeShared } from '../src/lib/cereb-share.ts';

const { answerFor, shareStore } = globalThis.cerebShell;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** As much of IndexedDB as the worker's store uses; `refuses` fails the transaction that writes such a record. */
function fakeIndexedDB(refuses = () => false) {
  const records = new Map();
  const transaction = () => {
    const steps = [];
    let failed = false;
    const later = (step) => { const request = {}; steps.push(() => { request.result = step(); }); return request; };
    const store = {
      put: (value, key) => later(() => { failed = refuses(value); if (!failed) records.set(key, value); return key; }),
      get: (key) => later(() => records.get(key)),
      delete: (key) => later(() => { records.delete(key); }),
    };
    const tx = { objectStore: () => store };
    queueMicrotask(() => { steps.forEach((step) => step()); (failed ? tx.onabort : tx.oncomplete)(); });
    return tx;
  };
  return { open: () => {
    const request = { result: { createObjectStore() {}, transaction, close() {} } };
    queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
}

/** A store holding one record, erased when taken. */
function holding(record) {
  let kept = record;
  return { take: async () => { const taken = kept; kept = undefined; return taken; } };
}

const file = (name, type, size = 3) => new File([new Uint8Array(size)], name, { type });
const shared = (parts) => ({ title: '', text: '', url: '', files: [], ...parts });

/** The worker's fetch listener, with a share posted to it. */
async function post(form, indexedDB) {
  const listeners = {};
  const context = {
    ServiceWorkerGlobalScope: class {}, URL, Response, indexedDB,
    fetch: async () => assert.fail('a share never reaches the network'),
    addEventListener: (name, listener) => { listeners[name] = listener; },
  };
  context.self = context;
  vm.runInNewContext(read('public/sw.js'), context);
  let answer;
  const request = { method: 'POST', mode: 'navigate', url: 'https://x/partage', formData: async () => form() };
  listeners.fetch({ request, respondWith: (work) => { answer = work; } });
  return answer;
}

function formOf(fields, files = []) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const entry of files) form.append('files', entry);
  return form;
}

test('only the post of a share is kept, before the rule for navigations', () => {
  const at = (method, path, mode = 'navigate') => answerFor({ method, mode, url: `https://x${path}` }, true);
  assert.equal(at('POST', '/partage'), 'partage');
  assert.equal(answerFor({ method: 'POST', mode: 'navigate', url: 'https://x/partage' }, false), 'partage');
  assert.equal(at('GET', '/partage'), 'reseau');
  assert.equal(at('POST', '/autre'), 'reseau');
  assert.equal(at('POST', '/partage', 'cors'), null);
});

test('the three fields become one text, the address once', () => {
  assert.equal(sharedText({ title: 'Titre', text: 'Regarde', url: 'https://a.example/x' }),
    'Titre\nRegarde\nhttps://a.example/x');
  assert.equal(sharedText({ title: '', text: 'Voir https://a.example/x', url: 'https://a.example/x' }),
    'Voir https://a.example/x');
  assert.equal(sharedText({ title: 'https://a.example/x', text: '', url: 'https://a.example/x' }),
    'https://a.example/x');
  assert.equal(sharedText({ title: 'Une note', text: 'Une note', url: '' }), 'Une note');
  assert.equal(sharedText({ title: ' ', text: '', url: '' }), '');
});

test('what was shared is kept, the address the person lands on carries none of it', async () => {
  const factory = fakeIndexedDB();
  const answer = await post(() => formOf({ text: 'secret', url: 'https://a.example/x' },
    [file('a.pdf', 'application/pdf')]), factory);
  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get('location'), 'https://x/#/chat');
  const taken = await takeShared(shareStore(factory));
  assert.equal(taken.text, 'secret\nhttps://a.example/x');
  assert.deepEqual(taken.files.map((f) => [f.name, f.refused]), [['a.pdf', undefined]]);
  assert.equal(await takeShared(shareStore(factory)), null);
});

test('a share that cannot be kept still lands on the chat, which says so', async () => {
  const unreadable = fakeIndexedDB();
  const answer = await post(() => { throw new TypeError('bad form'); }, unreadable);
  assert.equal(answer.headers.get('location'), 'https://x/#/chat');
  await assert.rejects(takeShared(shareStore(unreadable)));
  const full = fakeIndexedDB((record) => !record.failed);
  assert.equal((await post(() => formOf({ text: 't' }), full)).status, 303);
  await assert.rejects(takeShared(shareStore(full)));
});

test('taken once, then nothing', async () => {
  const store = holding(shared({ text: 'bonjour' }));
  assert.deepEqual(await takeShared(store), { text: 'bonjour', files: [] });
  assert.equal(await takeShared(store), null);
});

test('a file over the limit of the attachments is marked, a picture is redrawn smaller instead', async () => {
  const files = [file('gros.pdf', 'application/pdf', MAX_ATTACH_BYTES + 1),
    file('juste.pdf', 'application/pdf', MAX_ATTACH_BYTES), file('photo.jpg', 'image/jpeg', MAX_ATTACH_BYTES + 1)];
  const taken = await takeShared(holding(shared({ files })));
  assert.deepEqual(taken.files.map((f) => f.refused), ['trop gros', undefined, undefined]);
});

/** The composer as the page hands it over, keeping what reaches it. */
function composer() {
  const calls = [];
  return { calls, write: (text) => calls.push(['write', text]), report: (message) => calls.push(['report', message]),
    attach: (files) => calls.push(['attach', files.map((f) => f.name)]) };
}

test('the composer gets the text, then the files, and names what it was not given', async () => {
  const to = composer();
  const files = [file('gros.pdf', 'application/pdf', MAX_ATTACH_BYTES + 1), file('a.txt', 'text/plain')];
  await receiveShared(to, holding(shared({ text: 'lis ceci', files })));
  assert.deepEqual(to.calls.slice(0, 2), [['write', 'lis ceci'], ['attach', ['a.txt']]]);
  assert.match(to.calls[2][1], /gros\.pdf/);
  assert.match(to.calls[2][1], /12 Mo/);
});

test('the composer is left alone without a share, and told of one it cannot read', async () => {
  const quiet = composer();
  await receiveShared(quiet, holding(undefined));
  assert.deepEqual(quiet.calls, []);
  const told = composer();
  await receiveShared(told, holding({ failed: true }));
  assert.deepEqual(told.calls, [['report', 'Le partage n’a pas pu être lu.']]);
});

test('the installed app offers itself to the other apps, for what the composer takes', () => {
  const { share_target: target } = JSON.parse(read('public/site.webmanifest'));
  assert.deepEqual([target.action, target.method, target.enctype], ['/partage', 'POST', 'multipart/form-data']);
  assert.deepEqual(target.params, { title: 'title', text: 'text', url: 'url',
    files: [{ name: 'files', accept: ['image/*', 'application/pdf', 'text/*'] }] });
});

test('the composer takes a share once it can answer, by the path of dropped files, and sends nothing', () => {
  const chat = read('src/screens/Chat.tsx');
  const effect = /if \(!canChat \|\| streaming\) return;\s+void receiveShared\(\{[\s\S]*?\}, \[canChat, streaming\]\);/;
  const [body] = effect.exec(chat);
  assert.match(body, /new CustomEvent\(DROP_EVENT, \{ detail: files \}\)/);
  assert.doesNotMatch(body, /onSubmit|handleSend|sendMessage/);
  assert.match(chat, /<ErrorNotice message=\{shareProblem\}/);
});
