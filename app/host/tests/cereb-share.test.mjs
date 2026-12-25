// Cereb (patch 0070): what another app shares reaches the composer. The worker keeps it and sends the person to the
// chat with nothing in the address; the composer offers it, and nothing is written or uploaded before a tap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../public/sw.js';
import { MAX_ATTACH_BYTES } from '../src/lib/chat-attach-file.ts';
import {
  addShare, dismissShareProblem, ignoreShare, joinDraft, lookForShare, sharedText, shareState, shareSummary,
  shortName, watchShare,
} from '../src/lib/cereb-share.ts';

const { answerFor, shareStore } = globalThis.cerebShell;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** As much of IndexedDB as the worker's store uses; `refuses` fails the transaction that writes such a record. */
function fakeIndexedDB(refuses = () => false) {
  const records = new Map();
  const transaction = () => {
    const steps = [];
    let failed = false;
    const later = (step) => {
      const request = {};
      steps.push(() => { request.result = step(); request.onsuccess?.(); });
      return request;
    };
    const store = {
      put: (value, key) => later(() => { failed = refuses(value); if (!failed) records.set(key, value); return key; }),
      get: (key) => later(() => records.get(key)),
      delete: (key) => later(() => { records.delete(key); }),
    };
    const tx = { objectStore: () => store };
    queueMicrotask(() => {
      for (let at = 0; at < steps.length; at += 1) steps[at]();
      (failed ? tx.onabort : tx.oncomplete)();
    });
    return tx;
  };
  return { open: () => {
    const request = { result: { createObjectStore() {}, transaction, close() {} } };
    queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
}

/** The page's view of the store, in memory: one record, settled only by its own id. */
function holding(record) {
  const store = {
    kept: record,
    peek: async () => store.kept,
    settle: async (id, rest) => { if (store.kept?.id === id) store.kept = rest; },
  };
  return store;
}

const broken = { peek: async () => { throw new Error('no database'); }, settle: async () => {} };
const file = (name, type, size = 3) => new File([new Uint8Array(size)], name, { type });
const shared = (parts) => ({ id: 'one', title: '', text: '', url: '', files: [], ...parts });

/** The composer as the page hands it over, keeping what reaches it; `busy` refuses files. */
function composer({ busy = false } = {}) {
  const calls = [];
  return { calls, write: (text) => calls.push(['write', text]),
    attach: (files) => { if (busy) return false; calls.push(['attach', files.map((f) => f.name)]); return true; } };
}

/** The module's state is the page's own: each test starts from an empty one. */
async function offering(record) {
  dismissShareProblem();
  await ignoreShare(holding(shareState().offer ?? undefined));
  const store = holding(record);
  await lookForShare(store);
  return store;
}

/** The worker's fetch listener, with a share posted to it. */
async function post(form, indexedDB) {
  const listeners = {};
  const context = {
    ServiceWorkerGlobalScope: class {}, URL, Response, indexedDB, crypto,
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
  const record = await shareStore(factory).peek();
  assert.equal(sharedText(record), 'secret\nhttps://a.example/x');
  assert.deepEqual([Array.from(record.files, (f) => f.name), [...record.refused]], [['a.pdf'], []]);
  assert.ok(record.id);
});

test('the store is read without being emptied, and settled only for the record that was read', async () => {
  const store = shareStore(fakeIndexedDB());
  await store.put({ id: 'first', text: 'a' });
  assert.equal((await store.peek()).text, 'a');
  await store.put({ id: 'second', text: 'b' });
  await store.settle('first');
  assert.equal((await store.peek()).id, 'second');
  await store.settle('second', { id: 'second', text: 'rest' });
  assert.equal((await store.peek()).text, 'rest');
  await store.settle('second');
  assert.equal(await store.peek(), undefined);
});

test('the worker keeps a bounded number of files and bytes, and names the rest', async () => {
  const many = Array.from({ length: 40 }, (_, at) => file(`${at}.txt`, 'text/plain'));
  const counted = fakeIndexedDB();
  await post(() => formOf({}, many), counted);
  const first = await shareStore(counted).peek();
  assert.equal(first.files.length, 16);
  assert.deepEqual([first.refused.length, first.refused[0], first.refused.at(-1)], [17, '16.txt', '…']);
  const heavy = fakeIndexedDB();
  const big = ['a', 'b', 'c'].map((name) => file(`${name}.jpg`, 'image/jpeg', 20 * 1024 * 1024));
  await post(() => formOf({}, big), heavy);
  const second = await shareStore(heavy).peek();
  assert.deepEqual([Array.from(second.files, (f) => f.name), [...second.refused]], [['a.jpg', 'b.jpg'], ['c.jpg']]);
});

test('the worker cuts the shared text fields, and marks only the cut text', async () => {
  const factory = fakeIndexedDB();
  await post(() => formOf({ title: 't'.repeat(301), text: 'x'.repeat(20001), url: 'u'.repeat(2001) }), factory);
  const cut = await shareStore(factory).peek();
  assert.deepEqual([cut.title, cut.text, cut.url], ['t'.repeat(300), `${'x'.repeat(20000)}…`, 'u'.repeat(2000)]);
  const halved = fakeIndexedDB();
  await post(() => formOf({ text: `${'x'.repeat(19999)}😀` }), halved);
  assert.equal((await shareStore(halved).peek()).text, `${'x'.repeat(19999)}…`);
  const fits = fakeIndexedDB();
  await post(() => formOf({ title: 't'.repeat(300), text: 'x'.repeat(20000), url: 'u'.repeat(2000) }), fits);
  const whole = await shareStore(fits).peek();
  assert.deepEqual([whole.title.length, whole.text.length, whole.url.length], [300, 20000, 2000]);
});

test('a share that cannot be kept is answered by a page that says so and repeats nothing of it', async () => {
  const full = fakeIndexedDB(() => true);
  const unreadable = () => { throw new TypeError('bad form'); };
  for (const answer of [await post(() => formOf({ text: 'secret' }), full), await post(unreadable, fakeIndexedDB())]) {
    assert.equal(answer.status, 500);
    assert.match(answer.headers.get('content-type'), /^text\/html/);
    const page = await answer.text();
    assert.match(page, /Le partage n’a pas pu être gardé/);
    assert.doesNotMatch(page, /secret/);
  }
});

test('the offer says what came, without the whole of it', () => {
  assert.deepEqual(shareSummary(shared({ title: 'Titre', text: 'Regarde' })), { words: 'Titre', count: 0 });
  const long = shareSummary(shared({ text: `${'mot\n'.repeat(40)}`, files: [file('a.pdf', 'application/pdf')],
    refused: ['b'] }));
  assert.deepEqual([long.words.length, long.words.endsWith('…'), long.words.includes('\n'), long.count],
    [61, true, false, 2]);
});

test('the draft keeps what was written, and the share follows it', () => {
  assert.equal(joinDraft('', 'reçu'), 'reçu');
  assert.equal(joinDraft('  ', 'reçu'), 'reçu');
  assert.equal(joinDraft('mon début', 'reçu'), 'mon début\n\nreçu');
});

test('looking for a share only offers it', async () => {
  const record = shared({ text: 'bonjour' });
  const store = await offering(record);
  assert.equal(shareState().offer, record);
  assert.equal(store.kept, record);
});

test('a tap on Add delivers the text then the files, and only then erases', async () => {
  const store = await offering(shared({ text: 'lis ceci', files: [file('a.txt', 'text/plain')] }));
  const to = composer();
  await addShare(to, true, store);
  assert.deepEqual(to.calls, [['write', 'lis ceci'], ['attach', ['a.txt']]]);
  assert.deepEqual([store.kept, shareState().offer], [undefined, null]);
});

for (const [name, ready, busy] of [['no model is ready', false, false], ['the composer is busy', true, true]]) {
  test(`while ${name}, the text is written once and the files wait, and it says so`, async () => {
    const store = await offering(shared({ text: 'lis ceci', files: [file('a.txt', 'text/plain')] }));
    await addShare(composer({ busy }), ready, store);
    assert.deepEqual([shareState().waiting, store.kept.text, store.kept.files.length], [true, '', 1]);
    const later = composer();
    await addShare(later, true, store);
    assert.deepEqual(later.calls, [['attach', ['a.txt']]]);
    assert.deepEqual([store.kept, shareState().waiting], [undefined, false]);
  });
}

test('a file over the limit is named, a picture is redrawn smaller instead', async () => {
  const files = [file('gros.pdf', 'application/pdf', MAX_ATTACH_BYTES + 1),
    file('juste.pdf', 'application/pdf', MAX_ATTACH_BYTES), file('photo.jpg', 'image/jpeg', MAX_ATTACH_BYTES + 1)];
  const store = await offering(shared({ files, refused: ['trop.txt'] }));
  const to = composer();
  await addShare(to, true, store);
  assert.deepEqual(to.calls, [['attach', ['juste.pdf', 'photo.jpg']]]);
  assert.equal(shareState().refused, 'gros.pdf, trop.txt');
});

test('a refused file is named with a bounded name', async () => {
  assert.equal(shortName('a'.repeat(80)), 'a'.repeat(80));
  assert.equal(shortName('a'.repeat(81)), `${'a'.repeat(80)}…`);
  assert.equal(shortName('😀'.repeat(81)), `${'😀'.repeat(80)}…`);
  const files = [file(`${'g'.repeat(300)}.pdf`, 'application/pdf', MAX_ATTACH_BYTES + 1)];
  const store = await offering(shared({ files, refused: ['r'.repeat(500)] }));
  await addShare(composer(), true, store);
  assert.equal(shareState().refused, `${'g'.repeat(80)}…, ${'r'.repeat(80)}…`);
});

test('the refused names are shown as plain text, never reworded as a failure', () => {
  const card = read('src/components/CerebShare.tsx');
  assert.doesNotMatch(card, /ErrorNotice|plainFailure/);
  assert.match(card, /<p className="xs inline-error" role="alert"[^>]*>\{problem\}<\/p>/);
  assert.match(card, /onClick=\{dismissShareProblem\}/);
});

test('the only way a share is added is the tap on Add', () => {
  const card = read('src/components/CerebShare.tsx');
  assert.equal(card.split('addShare(').length - 1, 1);
  assert.match(card, /onClick=\{\(\) => void addShare\(composer, ready\)\}/);
});

test('what the composer is told outlives the composer', async () => {
  const store = await offering(shared({ refused: ['gros.pdf'] }));
  const leave = watchShare(() => {});
  await addShare(composer(), true, store);
  leave();
  assert.equal(shareState().refused, 'gros.pdf');
  dismissShareProblem();
  assert.equal(shareState().refused, '');
});

test('Ignore erases the share and writes nothing', async () => {
  const store = await offering(shared({ text: 'non' }));
  await ignoreShare(store);
  assert.deepEqual([store.kept, shareState().offer], [undefined, null]);
});

test('a share replaced since it was shown is shown again, not delivered unseen', async () => {
  const store = await offering(shared({ text: 'ancien' }));
  store.kept = shared({ id: 'two', text: 'nouveau' });
  const to = composer();
  await addShare(to, true, store);
  assert.deepEqual([to.calls, shareState().offer.id, store.kept.id], [[], 'two', 'two']);
});

test('a database that cannot be read says nothing, unless a share is known to be waiting', async () => {
  await offering(undefined);
  await lookForShare(broken);
  assert.deepEqual([shareState().offer, shareState().unreadable], [null, false]);
  await offering(shared({ text: 'attend' }));
  await addShare(composer(), true, broken);
  assert.equal(shareState().unreadable, true);
});

test('the installed app offers itself to the other apps, for what the composer takes', () => {
  const { share_target: target } = JSON.parse(read('public/site.webmanifest'));
  assert.deepEqual([target.action, target.method, target.enctype], ['/partage', 'POST', 'multipart/form-data']);
  assert.deepEqual(target.params, { title: 'title', text: 'text', url: 'url',
    files: [{ name: 'files', accept: ['image/*', 'application/pdf', 'text/*'] }] });
});

test('the composer offers a share and takes it on a tap, by the path of dropped files, sending nothing', () => {
  const chat = read('src/screens/Chat.tsx');
  const [offer] = /<CerebShare [\s\S]*?\}\}\/>/.exec(chat);
  assert.match(offer, /ready=\{canChat && !streaming\}/);
  assert.match(offer, /joinDraft\(draftRef\.current, text\)/);
  assert.match(offer, /!window\.dispatchEvent\(new CustomEvent\(DROP_EVENT, \{ detail: files, cancelable: true \}\)\)/);
  assert.doesNotMatch(offer, /onSubmit|handleSend|sendMessage/);
  assert.match(read('src/components/ComposerControls.tsx'), /if \(!streaming && !reading\) e\.preventDefault\(\);/);
  const card = read('src/components/CerebShare.tsx');
  assert.match(card, /onClick=\{\(\) => void addShare\(composer, ready\)\}/);
  assert.match(card, /onClick=\{\(\) => void ignoreShare\(\)\}/);
  assert.doesNotMatch(card, /dangerouslySetInnerHTML/);
});

test('a conversation that begins under the composer does not remount it', () => {
  const chat = read('src/screens/Chat.tsx');
  const keys = ['<ChatToolbar key="toolbar"', '<div key="split" className="chatsplit"', '<Composer key="composer"'];
  for (const key of keys)
    assert.equal(chat.split(key).length - 1, 2, `${key} in both branches`);
});

test('the sentences of a share are in the Cereb catalogue of every language', () => {
  const catalog = (lang) => JSON.parse(read(`src/locales/cereb-${lang}.json`));
  const english = catalog('en');
  const literals = [...read('src/components/CerebShare.tsx').matchAll(/tr\("([^"]+)"/g)].map((found) => found[1]);
  assert.ok(literals.length >= 7, 'every sentence goes through tr');
  for (const sentence of literals.filter((text) => text !== 'Dismiss')) {
    const key = Object.keys(english).find((id) => english[id] === sentence);
    assert.ok(key, sentence);
    for (const lang of ['fr', 'de', 'es', 'he', 'ja', 'ko', 'pt', 'ru', 'zh']) {
      const slots = (text) => (text.match(/\{\d+\}/g) ?? []).join();
      assert.equal(slots(catalog(lang)[key] ?? ''), slots(sentence), `${lang} ${key}`);
      assert.ok(catalog(lang)[key]?.trim(), `${lang} ${key}`);
    }
  }
});
