/*
 * Cereb (patch 0069): the service worker of the installable shell. It keeps one page, offline.html: the page of the
 * app carries this launch's token and the API is live, so neither is ever kept. A push has no content (it is a signal):
 * the words are composed here from the kinds of notice the gateway holds. The decisions are on globalThis.cerebShell so
 * that the page and Node's test runner use them too; the listeners start only inside a service worker.
 */
const OFFLINE = '/offline.html';
const PUSH = '/cereb-gw/api/push';

/** How a request is served: null (left to the browser), 'reseau' or 'offline'. Only a navigation is ever answered. */
function answerFor(request, online) {
  if (request.mode !== 'navigate') return null;
  return online ? 'reseau' : 'offline';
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

/** The kinds those notices are of: 'reponse', 'but'. */
function kindsFrom(status, body) {
  return noticesFrom(status, body).map((notice) => notice.kind);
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

globalThis.cerebShell = { answerFor, shouldShow, kindsFrom, noticeFor };

const appWindows = () => clients.matchAll({ type: 'window', includeUncontrolled: true });

async function announce() {
  if (!shouldShow(await appWindows())) return;
  let status = 0;
  let body = '';
  try {
    const answer = await fetch(`${PUSH}/notices`, { credentials: 'include' });
    status = answer.status;
    body = await answer.text();
  } catch { /* offline, or sent to the sign-in page: the signal is still announced */ }
  const notices = noticesFrom(status, body);
  const kinds = kindsFrom(status, body);
  const url = kinds.includes('but') ? '/#/cereb' : '/#/chat';
  const { title, body: text } = noticeFor(kinds);
  const options = { body: text, icon: '/icon-192.png', tag: url, renotify: true, data: { url } };
  await self.registration.showNotification(title, options);
  const headers = { 'Content-Type': 'application/json' };
  await Promise.all(notices.map(({ kind, at }) => fetch(`${PUSH}/seen`, {
    method: 'POST', credentials: 'include', headers, body: JSON.stringify({ kind, at }),
  }).catch(() => undefined)));
}

async function comeBack(url) {
  const [open] = await appWindows();
  await (open ? open.focus() : clients.openWindow(url));
}

if (typeof ServiceWorkerGlobalScope !== 'undefined') {
  addEventListener('install', (event) => {
    const kept = caches.open('cereb-shell').then((cache) => cache.add(OFFLINE));
    event.waitUntil(kept.then(() => self.skipWaiting()));
  });
  addEventListener('fetch', (event) => {
    // The network is always tried first: navigator.onLine says nothing about a host on this computer.
    if (answerFor(event.request, true)) event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
  });
  addEventListener('push', (event) => event.waitUntil(announce()));
  addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(comeBack(event.notification.data.url));
  });
}
