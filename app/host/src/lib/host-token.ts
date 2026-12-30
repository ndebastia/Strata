/**
 * The host puts this launch's secret in the page it serves (<meta name="strata-token">), and refuses any change a browser sends to /api without it
 * (server/request-guard.mjs, #7130). Every request the page makes goes through fetch, so one wrapper adds the header to the page's own /api
 * requests that change something; reads need nothing. A request to any other address never gets the secret.
 */
export const TOKEN_HEADER = 'x-strata-token';
/** In the app's own window the shell hands the secret over itself (desktop main.rs, window_token_script), and the page of the host carries none. */
const windowToken = () => (globalThis as { __STRATA_WINDOW_TOKEN__?: string }).__STRATA_WINDOW_TOKEN__ ?? '';

export function hostToken(doc: Pick<Document, 'querySelector'> | undefined = typeof document === 'undefined' ? undefined : document): string {
  return doc?.querySelector('meta[name="strata-token"]')?.getAttribute('content') || windowToken();
}

/** True for a request this page sends to its own host's /api that is not a read. */
export function needsToken(input: RequestInfo | URL, init: RequestInit | undefined, base: string): boolean {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
  const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
  try {
    const url = new URL(request ? request.url : String(input instanceof URL ? input.href : input), base);
    return url.origin === new URL(base).origin && url.pathname.startsWith('/api/');
  } catch { return false; }
}

/**
 * Read this launch's token again from the page the host serves, and put it in this page.
 *
 * A same-origin read is what the host trusts (request-guard `mayHaveToken`): a page opened cross-site, or left open across a host
 * restart, has no token or an old one, and every change it sent was refused (Cereb, 2026-12-12).
 */
export async function refreshHostToken(fetcher: typeof window.fetch): Promise<string> {
  try {
    const page = await fetcher('/', { cache: 'no-store', mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(3000) });
    const found = /<meta name="strata-token" content="([^"]+)"/.exec(await page.text());
    if (!found) return '';
    let meta = document.querySelector('meta[name="strata-token"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'strata-token');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', found[1]);
    return found[1];
  } catch { return ''; }
}

/** One renewal for every request refused at the same moment. */
let refreshing: Promise<string> | undefined;
const renew = (fetcher: typeof window.fetch): Promise<string> => refreshing ??= refreshHostToken(fetcher).finally(() => { refreshing = undefined; });

async function refusedToken(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try { return (await response.clone().json())?.code === 'bad-token'; } catch { return false; }
}

export function installHostToken(): void {
  if (typeof window === 'undefined' || (window.fetch as { strataToken?: boolean }).strataToken) return;
  const original = window.fetch.bind(window);
  const wrapped = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!needsToken(input, init, window.location.href)) return original(input, init);
    const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const send = (token: string) => {
      const headers = new Headers(init?.headers ?? request?.headers);
      if (token) headers.set(TOKEN_HEADER, token);
      return original(input, { ...init, headers });
    };
    const token = hostToken() || await renew(original);
    const response = await send(token);
    // A Request or a stream body cannot be sent twice: those keep the refusal.
    const replayable = !request && !(init?.body instanceof ReadableStream);
    if (!replayable || !(await refusedToken(response))) return response;
    const now = hostToken(), fresh = now && now !== token ? now : await renew(original);   // refused before dispatch: nothing ran, so it may be sent again
    return fresh && fresh !== token ? send(fresh) : response;
  }) as typeof window.fetch & { strataToken?: boolean };
  wrapped.strataToken = true;
  window.fetch = wrapped;
}
