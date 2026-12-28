// Cereb (patch 0069): the installable shell. A navigation always goes to the network (the page carries this launch's
// token), a push carries no text (the phone composes it), and the notifications are asked for on a tap only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import '../public/sw.js';
import {
  androidOffer, followNotices, offersAndroidApp, pushState, registerShell, repairPush, turnPushOff, turnPushOn,
} from '../src/lib/cereb-app.ts';
import { offersField } from '../src/lib/cereb-remote.ts';

const { answerFor, shouldShow, noticesFrom, noticeFor } = globalThis.cerebShell;
const navigation = (url) => ({ method: 'GET', mode: 'navigate', url });
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

test('only a navigation is answered: by the network, or by the offline page without it', () => {
  assert.equal(answerFor({ method: 'GET', mode: 'cors', url: 'https://x/assets/x.js' }), null);
  assert.equal(answerFor({ method: 'GET', mode: 'cors', url: 'https://x/cereb-gw/api/state' }), null);
  assert.equal(answerFor(navigation('https://x/')), 'reseau');
});

test('nothing is shown while a window is in front', () => {
  assert.equal(shouldShow([{ visibilityState: 'hidden' }, { visibilityState: 'visible' }]), false);
  assert.equal(shouldShow([{ visibilityState: 'hidden' }]), true);
  assert.equal(shouldShow([]), true);
});

test('the words of a notice are composed here, and an unknown one stays vague', () => {
  assert.match(noticeFor(['but']).title, /attend votre avis/);
  assert.match(noticeFor(['reponse']).title, /a répondu/);
  assert.equal(noticeFor([]).title, 'Cereb a du nouveau');
});

test('an expired session or an unreadable answer gives no notice', () => {
  assert.deepEqual(noticesFrom(403, '<html>'), []);
  assert.deepEqual(noticesFrom(200, 'x'), []);
  assert.deepEqual(noticesFrom(200, '{"ok":true,"notices":[{"kind":"but","at":5}]}'), [{ kind: 'but', at: 5 }]);
});

/** The worker's own listeners, run as a service worker would run them. */
function worker({ fetch, windows = [], timeout = AbortSignal.timeout }) {
  const listeners = {};
  const shown = [];
  const context = {
    ServiceWorkerGlobalScope: class {}, fetch, URL, AbortSignal: { timeout },
    addEventListener: (name, listener) => { listeners[name] = listener; },
    caches: { match: async (path) => `cached ${path}` },
    clients: { matchAll: async () => windows, openWindow: async (url) => { shown.push(['open', url]); } },
    registration: { showNotification: async (title, options) => { shown.push([title, options.data.url]); } },
  };
  context.self = context;
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
  const emit = async (name, event = {}) => {
    let done;
    listeners[name]({ ...event, waitUntil: (work) => { done = work; }, respondWith: (work) => { done = work; } });
    return done;
  };
  return { emit, shown };
}

test('a navigation is served by the network, and by the offline page only when it fails', async () => {
  const reached = worker({ fetch: async () => 'page' });
  assert.equal(await reached.emit('fetch', { request: navigation('https://x/') }), 'page');
  const cut = worker({ fetch: async () => { throw new TypeError('offline'); } });
  assert.equal(await cut.emit('fetch', { request: navigation('https://x/') }), 'cached /offline.html');
  const read = { mode: 'cors', url: 'https://x/api/state' };
  assert.equal(await cut.emit('fetch', { request: read }), undefined);
});

test('a post from a form, as another site can send one, is left to the browser with what it says of itself', async () => {
  let fetched = 0;
  const sw = worker({ fetch: async () => { fetched += 1; return 'page'; } });
  for (const path of ['/cereb-gw/api/push/unsubscribe', '/api/x']) {
    const request = { ...navigation(`https://x${path}`), method: 'POST' };
    assert.equal(answerFor(request), null, path);
    assert.equal(await sw.emit('fetch', { request }), undefined, path);
  }
  assert.equal(fetched, 0);
});

test('a push reads the notices, shows one and says it was shown', async () => {
  const sent = [];
  const sw = worker({ fetch: async (url, init) => {
    sent.push([url, init.method ?? 'GET', init.credentials, init.body ?? '']);
    return json({ ok: true, notices: [{ kind: 'but', at: 12 }] });
  } });
  await sw.emit('push');
  assert.equal(JSON.stringify(sw.shown), JSON.stringify([['Cereb attend votre avis', '/#/cereb']]));
  assert.deepEqual(sent, [['/cereb-gw/api/push/notices', 'GET', 'include', ''],
    ['/cereb-gw/api/push/seen', 'POST', 'include', '{"kind":"but","at":12}']]);
});

test('a push on an expired session still says something', async () => {
  const expired = worker({ fetch: async () => { throw new TypeError('redirected to the sign-in page'); } });
  await expired.emit('push');
  assert.equal(JSON.stringify(expired.shown), JSON.stringify([['Cereb a du nouveau', '/#/chat']]));
});

test('notices that do not come in time still end in a notification', async () => {
  const waits = [];
  const slow = worker({
    fetch: async (url, init) => {
      if (init.signal?.aborted) throw init.signal.reason;
      return json({ ok: true, notices: [{ kind: 'but', at: 1 }] });
    },
    timeout: (ms) => { waits.push(ms); return AbortSignal.abort(); },
  });
  await slow.emit('push');
  assert.deepEqual(waits, [8000]);
  assert.equal(JSON.stringify(slow.shown), JSON.stringify([['Cereb a du nouveau', '/#/chat']]));
});

test('a visible window shows nothing, and the notices are taken all the same', async () => {
  const windows = [{ visibilityState: 'visible' }];
  const sent = [];
  const front = worker({ windows, fetch: async (url) => {
    sent.push(url);
    return json({ ok: true, notices: [{ kind: 'reponse', at: 3 }] });
  } });
  await front.emit('push');
  assert.deepEqual([sent, front.shown.length], [['/cereb-gw/api/push/notices'], 0]);
  const cut = worker({ windows, fetch: async () => { throw new TypeError('offline'); } });
  await cut.emit('push');
  assert.equal(cut.shown.length, 0);
});

test('a tap brings the open window to the screen of the notice, else opens it there', async () => {
  const done = [];
  const window = {
    url: 'https://x/#/chat/abc', focus: async () => { done.push('focus'); },
    postMessage: (message) => done.push(message.open), navigate: async () => assert.fail('the app is never reloaded'),
  };
  const notification = { close() {}, data: { url: '/#/cereb' } };
  const open = worker({ windows: [window] });
  await open.emit('notificationclick', { notification });
  const none = worker({});
  await none.emit('notificationclick', { notification });
  assert.deepEqual(done, ['/#/cereb', 'focus']);
  assert.equal(JSON.stringify([open.shown, none.shown]), JSON.stringify([[], [['open', '/#/cereb']]]));
});

test('an open window that is not the app has nobody listening: it is taken to the screen of the notice', async () => {
  for (const url of ['https://x/offline.html', 'https://x/partage']) {
    const done = [];
    const window = {
      url, focus: async () => { done.push('focus'); },
      postMessage: () => done.push('message'), navigate: async (to) => { done.push(to); },
    };
    const sw = worker({ windows: [window] });
    await sw.emit('notificationclick', { notification: { close() {}, data: { url: '/#/cereb' } } });
    assert.deepEqual([done, sw.shown], [['focus', '/#/cereb'], []], url);
  }
});

test('the open page goes to a screen the worker names, and to nothing else', () => {
  let heard;
  const workers = { addEventListener: (name, listener) => { assert.equal(name, 'message'); heard = listener; } };
  const page = { hash: '#/chat/abc' };
  followNotices(workers, page);
  for (const data of [null, {}, { open: 'https://elsewhere.example/' }, { open: '/#/settings' }, 'x']) heard({ data });
  assert.equal(page.hash, '#/chat/abc');
  heard({ data: { open: '/#/cereb' } });
  assert.equal(page.hash, '#/cereb');
  heard({ data: { open: '/#/chat' } });
  assert.equal(page.hash, '#/chat');
  assert.doesNotThrow(() => followNotices({ addEventListener: () => { throw new Error('refused'); } }, page));
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.match(main, /^followNotices\(\);$/m);
});

/** A browser with a service worker and notifications; `calls` keeps what reached it, in order. */
function browser({ permission = 'granted', subscribed = false, saved = true, bound, key = 'KEY' } = {}) {
  const calls = [];
  const unsubscribe = async () => { calls.push('local'); current = null; return true; };
  const options = bound && { applicationServerKey: new Uint8Array(Buffer.from(bound, 'base64url')).buffer };
  const subscription = { endpoint: 'https://push.example/1', unsubscribe, options };
  let current = subscribed ? subscription : null;
  const registration = { pushManager: {
    getSubscription: async () => current,
    subscribe: async (options) => {
      calls.push(`subscribe ${options.applicationServerKey} ${options.userVisibleOnly}`);
      current = bound ? { ...subscription, endpoint: 'https://push.example/2' } : subscription;
      return current;
    },
  } };
  const serviceWorker = {
    register: async (url) => { calls.push(`register ${url}`); },
    ready: Promise.resolve(registration),
    getRegistration: async () => registration,
  };
  return { calls, deps: {
    serviceWorker,
    notification: { permission, requestPermission: async () => permission },
    fetch: async (url, init) => {
      const route = url.slice(url.indexOf('/api/'));
      calls.push(init?.body ? `${route} ${init.body}` : route);
      if (route === '/api/push/key') return json({ ok: true, key });
      return saved ? json({ ok: true, devices: 1 }) : json({ ok: false, error: 'refused' }, 400);
    },
  } };
}

test('a browser without push offers nothing', async () => {
  assert.equal(await pushState({}), 'absent');
  assert.equal(await turnPushOn({}), 'absent');
});

test('without the permission nothing is subscribed', async () => {
  const { calls, deps } = browser({ permission: 'denied' });
  assert.equal(await turnPushOn(deps), 'refuse');
  assert.equal(await pushState(deps), 'refuse');
  assert.deepEqual(calls, []);
});

test('turning on subscribes and sends the address alone', async () => {
  const { calls, deps } = browser();
  assert.equal(await pushState(deps), 'eteint');
  assert.equal(await turnPushOn(deps), 'allume');
  assert.deepEqual(calls, ['register /sw.js', '/api/push/key', 'subscribe KEY true',
    '/api/push/subscribe {"endpoint":"https://push.example/1"}']);
  assert.equal(await pushState(deps), 'allume');
});

test('an address the gateway refuses is not kept by the device', async () => {
  const { calls, deps } = browser({ saved: false });
  assert.equal(await turnPushOn(deps), 'eteint');
  assert.equal(calls.at(-1), 'local');
});

test('turning off tells the gateway before the device forgets', async () => {
  const { calls, deps } = browser({ subscribed: true });
  assert.equal(await turnPushOff(deps), 'eteint');
  assert.deepEqual(calls, ['/api/push/unsubscribe {"endpoint":"https://push.example/1"}', 'local']);
});

test('a device that is on is given to the gateway again when the page loads', async () => {
  const { calls, deps } = browser({ subscribed: true });
  await repairPush(deps);
  assert.deepEqual(calls, ['/api/push/key', '/api/push/subscribe {"endpoint":"https://push.example/1"}']);
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  // Renewed only where the switch that turns it off is offered.
  assert.match(main, /^if \(!isAdminDoor\(\)\) void registerShell\(\)\.then\(\(\) => \(isDaily\(\) \? repairPush\(\) : undefined\)\);$/m);
});

const KEY_BYTES = Buffer.from([4, 251, 255, 1, 2]);

test('a subscription made for a key the gateway no longer has is renewed, and the new address sent', async () => {
  const bound = KEY_BYTES.toString('base64url');
  const key = Buffer.from([4, 9, 9, 9, 9]).toString('base64url');
  const { calls, deps } = browser({ subscribed: true, bound, key });
  await repairPush(deps);
  assert.deepEqual(calls, ['/api/push/key', 'local', `subscribe ${key} true`,
    '/api/push/subscribe {"endpoint":"https://push.example/2"}']);
});

test('the same key, however it is written, leaves the subscription as it is', async () => {
  const bound = KEY_BYTES.toString('base64url');
  for (const key of [bound, KEY_BYTES.toString('base64')]) {
    const { calls, deps } = browser({ subscribed: true, bound, key });
    await repairPush(deps);
    assert.deepEqual(calls, ['/api/push/key', '/api/push/subscribe {"endpoint":"https://push.example/1"}'], key);
  }
  // A key that cannot be asked for renews nothing.
  const cut = browser({ subscribed: true, bound });
  const fetch = async (url, init) => (url.endsWith('/key') ? Promise.reject(new TypeError('offline'))
    : cut.deps.fetch(url, init));
  await repairPush({ ...cut.deps, fetch });
  assert.deepEqual(cut.calls, ['/api/push/subscribe {"endpoint":"https://push.example/1"}']);
});

test('nothing is sent again without the permission or a subscription, and a failure says nothing', async () => {
  for (const state of [{ permission: 'default', subscribed: true }, { permission: 'denied', subscribed: true }, {}]) {
    const { calls, deps } = browser(state);
    await repairPush(deps);
    assert.deepEqual(calls, [], JSON.stringify(state));
  }
  await repairPush({});
  const refused = browser({ subscribed: true, saved: false });
  await repairPush(refused.deps);
  assert.deepEqual(refused.calls.slice(1), ['/api/push/subscribe {"endpoint":"https://push.example/1"}'], 'the device keeps it');
  const cut = browser({ subscribed: true });
  await repairPush({ ...cut.deps, fetch: async () => { throw new TypeError('offline'); } });
  const broken = { getRegistration: async () => { throw new Error('no worker'); } };
  await repairPush({ ...cut.deps, serviceWorker: broken });
});

test('a worker that never becomes ready ends in a failure after ten seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, deps } = browser();
  deps.serviceWorker.ready = new Promise(() => {});
  let state;
  void turnPushOn(deps).then((value) => { state = value; });
  const settled = () => new Promise((done) => setImmediate(done));
  await settled();
  t.mock.timers.tick(9999);
  await settled();
  assert.equal(state, undefined);
  t.mock.timers.tick(1);
  await settled();
  assert.equal(state, 'eteint');
  assert.deepEqual(calls, ['register /sw.js']);
});

/** The state a change ends in once its ten seconds have passed; undefined while it still waits. */
async function afterTenSeconds(t, change) {
  let state;
  void change.then((value) => { state = value; });
  const settled = () => new Promise((done) => setImmediate(done));
  await settled();
  t.mock.timers.tick(10_000);
  await settled();
  return state;
}

for (const [name, hung] of [['the key', '/key'], ['the address', '/subscribe'], ['the push service', null]]) {
  test(`turning on ends when ${name} never answers`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { deps } = browser();
    const answer = deps.fetch;
    if (hung) deps.fetch = (url, init) => (url.endsWith(hung) ? new Promise(() => {}) : answer(url, init));
    else (await deps.serviceWorker.ready).pushManager.subscribe = () => new Promise(() => {});
    assert.equal(await afterTenSeconds(t, turnPushOn(deps)), 'eteint');
  });
}

test('turning off ends when the gateway never answers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, deps } = browser({ subscribed: true });
  deps.fetch = () => new Promise(() => {});
  assert.equal(await afterTenSeconds(t, turnPushOff(deps)), 'eteint');
  assert.deepEqual(calls, ['local']);
});

test('the shell registers where it can, and never throws into the page', async () => {
  assert.equal(await registerShell({}), false);
  const refused = async () => { throw new Error('insecure'); };
  assert.equal(await registerShell({ serviceWorker: { register: refused } }), false);
  assert.equal(await registerShell({ serviceWorker: { register: async () => ({}) } }), true);
});

test('the page asks for its manifest with the session, under the name Cereb', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('index.html'), /<link rel="manifest" href="\/site\.webmanifest" crossorigin="use-credentials" \/>/);
  const manifest = JSON.parse(read('public/site.webmanifest'));
  const { name, short_name: short, id, start_url: start } = manifest;
  assert.deepEqual([name, short, id, start], ['Cereb', 'Cereb', '/', '/#/chat']);
});

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36';
const PHONE = { userAgent: ANDROID, standalone: false, referrer: '' };

test('the Android app is offered to an Android browser when the gateway has the file, and only then', () => {
  assert.equal(androidOffer({ ...PHONE, status: 200 }), true);
  assert.equal(androidOffer({ ...PHONE, referrer: 'https://x/', status: 200 }), true);
  const hidden = [
    { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1' },
    { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0 Safari/537.36' },
    { standalone: true }, { referrer: 'android-app://ca.cereb.clan' },
    { status: 404 }, { status: 403 }, { status: 501 }, { status: null },
  ];
  for (const change of hidden)
    assert.equal(androidOffer({ ...PHONE, status: 200, ...change }), false, JSON.stringify(change));
});

test('the file is asked of the gateway by HEAD, and a failure hides the link', async () => {
  const asked = [];
  const answering = (status) => async (url, init) => {
    asked.push([url.slice(url.indexOf('/api/')), init.method]);
    return new Response(null, { status });
  };
  assert.equal(await offersAndroidApp({ ...PHONE, fetch: answering(200) }), true);
  assert.equal(await offersAndroidApp({ ...PHONE, fetch: answering(404) }), false);
  assert.deepEqual(asked, [['/api/app/android', 'HEAD'], ['/api/app/android', 'HEAD']]);
  const cut = async () => { throw new TypeError('offline'); };
  assert.equal(await offersAndroidApp({ ...PHONE, fetch: cut }), false);
});

test('nothing is asked where the app could not be offered', async () => {
  let calls = 0;
  const fetch = async () => { calls += 1; return new Response(null, { status: 200 }); };
  for (const change of [{ standalone: true }, { userAgent: 'Node.js' }, { referrer: 'android-app://ca.cereb.clan' }])
    assert.equal(await offersAndroidApp({ ...PHONE, ...change, fetch }), false, JSON.stringify(change));
  assert.equal(calls, 0);
  assert.equal(await offersAndroidApp(undefined), false);
});

test('Settings offers the file as a download, next to the notifications, to the daily page', () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const settings = read('screens/Settings.tsx');
  assert.match(settings, /const androidApp = useAndroidApp\(\);/);
  assert.match(settings, /label: 'Me prévenir sur cet appareil'.*\n\s+\.\.\.\(androidApp \? \[\{.*label: 'Application Android'/);
  const card = read('components/CerebAndroid.tsx');
  assert.match(card, /useEffect\(\(\) => \{ void offersAndroidApp\(\)\.then\(setOffered\); \}, \[\]\);/);
  assert.match(card, /<a [^>]*href=\{ANDROID_APP\} download="cereb\.apk">/);
  assert.match(card, /Installer l’application Android/);
  assert.equal(offersField('Application Android', 'clan.example', '', false), true);
  assert.equal(offersField('Application Android', 'localhost', '8080', false), true);
});

test('what only the daily page can serve is offered there alone, never in the desktop window', () => {
  for (const field of ['Me prévenir sur cet appareil', 'Application Android']) {
    assert.equal(offersField(field, 'clan.example', '', false), true, field);
    assert.equal(offersField(field, '127.0.0.1', '8080', false), true, field);
    assert.equal(offersField(field, '127.0.0.1', '8791', true), false, field);
    assert.equal(offersField(field, '127.0.0.1', '5173', false), false, field);
  }
});

/** CerebPush.tsx with a React that keeps its state from one call to the next, and a switch that waits to be let go. */
async function pushSetting() {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/components/CerebPush.tsx', import.meta.url))],
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', '../lib/cereb-app'],
  });
  const cells = [];
  let at = 0, release;
  const react = {
    useState: (initial) => {
      const own = at++;
      if (!(own in cells)) cells[own] = initial;
      return [cells[own], (value) => { cells[own] = value; }];
    },
    useEffect: () => {},
  };
  const app = { turnPushOn: () => new Promise((done) => { release = done; }) };
  const jsx = { jsx: (type, props) => ({ type, props }) };
  const modules = { react, 'react/jsx-runtime': jsx, '../lib/cereb-app': app };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(
    (name) => modules[name] ?? createRequire(import.meta.url)(name), module, module.exports);
  const { useCerebPush, CerebPushSetting } = module.exports;
  const hook = () => { at = 0; return useCerebPush(); };
  return { hook, button: () => CerebPushSetting(hook()).props, release: (state) => release(state) };
}

test('the switch waits while a change is in flight', async () => {
  const { hook, button, release } = await pushSetting();
  assert.equal(button().disabled, false);
  const change = hook().toggle();
  assert.equal(button().disabled, true);
  release('allume');
  await change;
  assert.equal(button().disabled, false);
  const settings = readFileSync(new URL('../src/screens/Settings.tsx', import.meta.url), 'utf8');
  assert.match(settings, /<CerebPushSetting on=\{push\.state === 'allume'\} busy=\{push\.busy\} toggle=\{push\.toggle\}\/>/);
});

test('the offline page says only what is true at every door', () => {
  const page = readFileSync(new URL('../public/offline.html', import.meta.url), 'utf8');
  assert.match(page, /Cet appareil n’est pas en ligne, ou Cereb ne peut pas être joint\./);
  assert.doesNotMatch(page, /poste/);
});
