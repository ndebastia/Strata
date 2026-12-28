/**
 * Cereb (patch 0051): the same page, served to the operator from afar. A remote page is reached by a
 * name that is not loopback (the gateway's remote filter, behind Cloudflare Access); the server only
 * ever sees loopback (the filter rewrites Host and Origin), so every remote adaptation lives here.
 * The filter is the real gate: this module only keeps the page from calling what it would refuse.
 */

const LOCAL_GATEWAY = 'http://127.0.0.1:8012';
const REMOTE_GATEWAY = '/cereb-gw';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const GENERATED = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/v1\/images\/files\/([0-9a-f]{32}\.png)$/;

// No host name (a file page, or a test's bare location) means the page was opened here.
const pageHost = (): string => (typeof location === 'undefined' ? '' : location.hostname) || 'localhost';

/** True when the page was not opened on this computer. */
export function isRemote(host: string = pageHost()): boolean {
    return !(LOOPBACK.has(host) || host.endsWith('.localhost'));
}

const pagePort = (): string => (typeof location === 'undefined' ? '' : location.port ?? '');
const inDesktopWindow = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The operator's daily door on this computer (:8080): the page they have from afar; everything is administered on :8791. */
export function isEntry(host: string = pageHost(), port: string = pagePort()): boolean {
    return !isRemote(host) && port === '8080';
}

/** The page of every day, the same on :8080 and from afar: the chat, Tasks and Cereb to read, one's own preferences. */
export function isDaily(host: string = pageHost(), port: string = pagePort()): boolean {
    return isRemote(host) || isEntry(host, port);
}

/** The administration on this computer (:8791): Cereb, its tasks and the engine, no conversation. The desktop window, alone, keeps everything. */
export function isAdminDoor(host: string = pageHost(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): boolean {
    return !isRemote(host) && port === '8791' && !desktop;
}

const DAILY_SCREENS = new Set(['chat', 'tasks', 'cereb', 'settings']);
/** Settings kept by each browser: those of any page, and those only a conversation reads. */
const PAGE_FIELDS = new Set(['Language', 'Keyboard shortcuts', 'Appearance', 'Reading size', 'Interface size', 'Spacing', 'Motion', 'Transparency']);
const CHAT_FIELDS = new Set(['While an answer is being written', 'Sound when work finishes', 'Notify me when Strata needs an answer', 'Number quotes',
    'Hide failed steps', 'Reply width', 'Focus reading', 'New chats']);
/** Cereb names the chats itself, on every surface: a second hand on the titles would undo the first. */
const CEREB_DOES = new Set(['Auto-generate short chat titles', 'Auto-run Strata at startup']);
/** Settings that go through the gateway's `/cereb-gw`: the daily page's alone, the desktop window has no such address. */
const DAILY_FIELDS = new Set(['Me prévenir sur cet appareil', 'Application Android']);
const CHAT_COMMANDS = new Set(['new', 'dictation', 'focus', 'export']);

/** The screen a door opens on, and falls back to. */
export function homeScreen(host: string = pageHost(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): 'cereb' | 'chat' {
    return isAdminDoor(host, port, desktop) ? 'cereb' : 'chat';
}

/** The door that has this screen when this one does not, else null. Only a click follows it: an address never leaves its door. */
export function otherDoor(route: string, host: string = pageHost(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): string | null {
    if (isEntry(host, port)) return DAILY_SCREENS.has(route) ? null : `http://${host}:8791`;
    return isAdminDoor(host, port, desktop) && route === 'chat' ? `http://${host}:8080` : null;
}

/** The address of a link to a screen, whichever door has it. */
export function doorHref(route: string, host: string = pageHost(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): string {
    const door = otherDoor(route, host, port, desktop);
    return door ? `${door}/#/${route}` : `#/${route}`;
}

/** The settings panels of a page: a person's own preferences on the daily one, all of them where Cereb is administered. */
export function offersPanel(name: string, host: string = pageHost(), port: string = pagePort()): boolean {
    return name === 'Appearance' || !isDaily(host, port);
}

/** One setting of the first panel: a browser keeps its own, so a page shows those that act on it, and the computer's stay with the administration. */
export function offersField(label: string, host: string = pageHost(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): boolean {
    if (CEREB_DOES.has(label)) return false;
    if (DAILY_FIELDS.has(label)) return isDaily(host, port);
    if (isDaily(host, port)) return PAGE_FIELDS.has(label) || CHAT_FIELDS.has(label);
    return !(isAdminDoor(host, port, desktop) && CHAT_FIELDS.has(label));
}

/** A command or a shortcut of a page: never one that opens a screen the page does not have, or acts on what it only reads. */
export function offersCommand(id: string, group: string, host: string = pageHost(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): boolean {
    if (id.startsWith('go:')) return offersScreen(id.slice(3), host, stored(), port, desktop);
    if (isDaily(host, port)) return group !== 'Engine' && id !== 'cereb:settings';
    return !(isAdminDoor(host, port, desktop) && (group === 'Chat' || CHAT_COMMANDS.has(id)));
}

const WHO = 'cereb.who';
const stored = (): string => { try { return localStorage.getItem(WHO) ?? ''; } catch { return ''; } };

/** True on the operator's own page from afar; the answer is the gateway's, kept from one page load to the next. */
export function operatorAfar(host: string = pageHost(), who: string = stored()): boolean {
    return isRemote(host) && who === 'operateur';
}

/** Asks the gateway who this page serves. Only what is drawn follows from it: the filter refuses a relative these routes. */
export async function learnWho(host: string = pageHost()): Promise<boolean> {
    if (!isRemote(host)) return false;
    try {
        const answer = await fetch(gatewayUrl('/api/welcome', host), { cache: 'no-store' });
        if (answer.ok) localStorage.setItem(WHO, String((await answer.json() as { who?: string }).who ?? ''));
    } catch { /* gateway unreachable, or no storage: keep the last answer */ }
    return operatorAfar(host);
}

/** The screens this page offers: its door's here; from afar the chat and one's preferences, and Tasks and Cereb too for the operator. */
export function offersScreen(route: string, host: string = pageHost(), who: string = stored(), port: string = pagePort(), desktop: boolean = inDesktopWindow()): boolean {
    if (!isRemote(host)) return otherDoor(route, host, port, desktop) === null;
    return route === 'chat' || route === 'settings' || (operatorAfar(host, who) && (route === 'tasks' || route === 'cereb'));
}

/** Where the page reaches the Cereb gateway: loopback here, the same origin's `/cereb-gw` from afar. */
export function gatewayBase(host: string = pageHost()): string {
    return isRemote(host) ? REMOTE_GATEWAY : LOCAL_GATEWAY;
}

/** A gateway route (`/api/...` or `/v1/...`) as this page must call it. */
export function gatewayUrl(path: string, host: string = pageHost()): string {
    return `${gatewayBase(host)}${path}`;
}

/**
 * A picture the image tool made: the model writes the gateway's loopback address, which a remote
 * page cannot reach, so it is shown through `/cereb-gw`. Any other address is left as it is.
 */
export function localImageUrl(url: string, host: string = pageHost()): string {
    const made = GENERATED.exec(url);
    return made && isRemote(host) ? `${REMOTE_GATEWAY}/v1/images/files/${made[1]}` : url;
}

type NavigatorLike = { userAgentData?: { mobile?: boolean } } | undefined;

/**
 * A phone or a tablet: its own microphone, never a camera. Chromium says so (`userAgentData`);
 * Safari and Firefox do not, and a coarse main pointer stands in (an iPad counts as mobile, a touch
 * laptop, whose main pointer is fine, does not).
 */
export function isMobile(
    nav: NavigatorLike = typeof navigator === 'undefined' ? undefined : (navigator as NavigatorLike),
    coarse: () => boolean = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
): boolean {
    return nav?.userAgentData?.mobile ?? coarse();
}

/** The chat modes the remote filter refuses: they act on the poste without asking. */
const POSTE_MODES = new Set(['bypass', 'cereb']);

/** The mode a turn asks for: from afar, Auto and Cereb become Ask first, so a chat left on Auto still answers. */
export function remoteMode<T extends string>(mode: T, host: string = pageHost()): T | 'manual' {
    return isRemote(host) && POSTE_MODES.has(mode) ? 'manual' : mode;
}

/** Tries before a cut answer is said to be lost: about five minutes of a page shown and online. */
export const RETAKES = 20;

/**
 * The wait before taking a cut answer over again, or null when it is lost. A phone that locks or
 * leaves its network cuts the stream (`TypeError`: "Load failed", "network error") while the host
 * goes on answering; a refusal of the host is no cut, and a turn the host never named has nothing to take over.
 */
export function retakeDelay(error: unknown, requestId: string | undefined, tries: number, host: string = pageHost()): number | null {
    if (!isRemote(host) || !(error instanceof TypeError) || !requestId || tries >= RETAKES) return null;
    return Math.min(1000 * 2 ** tries, 15_000);
}

type Shown = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

/** Resolves `delayMs` after the page is shown: a locked phone runs nothing and has no network. */
export async function whenShown(delayMs: number, page: Shown = document, wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): Promise<void> {
    if (page.visibilityState !== 'visible') {
        await new Promise<void>((resolve) => {
            const seen = () => {
                if (page.visibilityState !== 'visible') return;
                page.removeEventListener('visibilitychange', seen);
                resolve();
            };
            page.addEventListener('visibilitychange', seen);
        });
    }
    await wait(delayMs);
}
