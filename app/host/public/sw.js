/*
 * Cereb (patch 0069): the service worker of the installable shell. It keeps one page, offline.html: the page of the
 * app carries this launch's token and the API is live, so neither is ever kept. A push has no content (it is a signal):
 * the words are composed here from the kinds of notice the gateway holds. The decisions are on globalThis.cerebShell so
 * that the page and Node's test runner use them too; the listeners start only inside a service worker.
 * Patch 0070: what another app shares is posted here and kept in IndexedDB until the person adds or ignores it.
 */
const OFFLINE = '/offline.html';
const PUSH = '/cereb-gw/api/push';
const SHARE = '/partage';

/**
 * How a request is served: null (left to the browser), 'partage' or 'reseau'. Only a navigation is ever
 * answered; the post of a share never goes to the network, which would refuse it and lose what it carries. Any other
 * post is left to the browser: sent again from here, another site's form would reach the gateway as the app's own.
 */
function answerFor(request) {
  if (request.mode !== 'navigate') return null;
  if (request.method === 'POST' && new URL(request.url).pathname === SHARE) return 'partage';
  if (request.method !== 'GET') return null;
  return 'reseau';
}

/** False while a window of the app is in front: the person already sees what happened. */
function shouldShow(clients) {
  return !clients.some((client) => client.visibilityState === 'visible');
}

/** The notices of the gateway's answer; none when the session expired or the answer cannot be read. */
function noticesFrom(status, body) {
  if (status !== 200) return [];
  try {
    const { notices } = JSON.parse(body);
    return Array.isArray(notices) ? notices : [];
  } catch { return []; }
}

/** The words of a notification; a goal waiting for the person comes before an answer that is ready. */
function noticeFor(kinds) {
  const answered = kinds.includes('reponse');
  if (kinds.includes('but')) {
    const body = answered ? 'Un but attend, et une réponse est prête.' : 'Un but attend votre réponse.';
    return { title: 'Cereb attend votre avis', body };
  }
  if (answered) return { title: 'Cereb a répondu', body: 'La réponse est prête dans la conversation.' };
  return { title: 'Cereb a du nouveau', body: 'Ouvrez Cereb pour le voir.' };
}

/** The latest share, kept until the person adds it or ignores it: reading does not erase. */
function shareStore(factory) {
  const run = (work) => new Promise((resolve, reject) => {
    const opening = factory.open('cereb-share', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('shared');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction('shared', 'readwrite');
      const request = work(transaction.objectStore('shared'));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
  return {
    put: (record) => run((store) => store.put(record, 'last')),
    peek: () => run((store) => store.get('last')),
    // Only the record that was read is replaced or erased: a share that arrived since stays.
    settle: (id, rest) => run((store) => {
      const read = store.get('last');
      read.onsuccess = () => {
        if (read.result?.id !== id) return;
        if (rest) store.put(rest, 'last');
        else store.delete('last');
      };
      return read;
    }),
  };
}

/** What of a share is kept: any site can post one, so the files are bounded in number and in bytes. */
function bounded(files) {
  const kept = [];
  const refused = [];
  let bytes = 0;
  for (const file of files) {
    if (kept.length < 16 && bytes + file.size <= 48 * 1024 * 1024) {
      kept.push(file);
      bytes += file.size;
    } else refused.push(file.name);
  }
  return { files: kept, refused: refused.length > 16 ? [...refused.slice(0, 16), '…'] : refused };
}

/** A text field cut to `length`, so that the page can still hold it once added; never half a character. */
function cut(value, length, mark = '') {
  if (value.length <= length) return value;
  return value.slice(0, length).replace(/[\uD800-\uDBFF]$/, '') + mark;
}

/** Said in place of the chat when a share could not be kept; it repeats nothing of what was posted. */
const LOST = '<!doctype html><html lang="fr"><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width"><title>Cereb</title>'
  + '<p>Le partage n’a pas pu être gardé sur cet appareil.</p><p><a href="/#/chat">Ouvrir Cereb</a></p></html>';

globalThis.cerebShell = { answerFor, shouldShow, noticesFrom, noticeFor, shareStore };

const appWindows = () => clients.matchAll({ type: 'window', includeUncontrolled: true });

/** The pending notices, which the gateway hands over once; none when it cannot be asked in time. */
async function takeNotices() {
  try {
    const signal = AbortSignal.timeout(8000);
    const answer = await fetch(`${PUSH}/notices`, { credentials: 'include', signal });
    return noticesFrom(answer.status, await answer.text());
  } catch { return []; /* offline, too slow, or sent to the sign-in page: the signal is still announced */ }
}

async function announce() {
  const show = shouldShow(await appWindows());
  // Taken even when nothing is shown: a later push must not announce an answer the person has already read.
  const notices = await takeNotices();
  if (!show) return;
  const kinds = notices.map((notice) => notice.kind);
  const url = kinds.includes('but') ? '/#/cereb' : '/#/chat';
  const { title, body: text } = noticeFor(kinds);
  const options = { body: text, icon: '/icon-192.png', tag: url, renotify: true, data: { url } };
  await self.registration.showNotification(title, options);
  const headers = { 'Content-Type': 'application/json' };
  await Promise.all(notices.map(({ kind, at }) => fetch(`${PUSH}/seen`, {
    method: 'POST', credentials: 'include', headers, body: JSON.stringify({ kind, at }),
  }).catch(() => undefined)));
}

/** Keeps what was shared, then opens the chat with nothing in the address: the page reads it from the store. */
async function keepShared(request) {
  try {
    const form = await request.formData();
    const field = (name) => String(form.get(name) ?? '');
    const title = cut(field('title'), 300);
    const text = cut(field('text'), 20000, '…');
    const url = cut(field('url'), 2000);
    const sent = form.getAll('files').filter((entry) => typeof entry !== 'string');
    await shareStore(indexedDB).put({ id: crypto.randomUUID(), title, text, url, ...bounded(sent) });
  } catch {
    return new Response(LOST, { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return Response.redirect(new URL('/#/chat', request.url), 303);
}

/**
 * Brings the person to the screen of a notice. The open app is told which, so that it is not reloaded; any other
 * window (the offline page, a share that failed) has nobody listening and is taken there.
 */
async function comeBack(url) {
  const [open] = await appWindows();
  if (!open) return clients.openWindow(url);
  if (new URL(open.url).pathname === '/') {
    open.postMessage({ open: url });
    return open.focus();
  }
  await open.focus();
  return open.navigate(url);
}

if (typeof ServiceWorkerGlobalScope !== 'undefined') {
  addEventListener('install', (event) => {
    const kept = caches.open('cereb-shell').then((cache) => cache.add(OFFLINE));
    event.waitUntil(kept.then(() => self.skipWaiting()));
  });
  addEventListener('fetch', (event) => {
    // The network is always tried first: navigator.onLine says nothing about a host on this computer.
    const how = answerFor(event.request);
    if (how === 'partage') event.respondWith(keepShared(event.request));
    else if (how) event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
  });
  addEventListener('push', (event) => event.waitUntil(announce()));
  addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(comeBack(event.notification.data.url));
  });
}
