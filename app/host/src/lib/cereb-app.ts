/**
 * Cereb (patch 0069): the page's side of the installable shell. It registers the service worker and turns on, or off,
 * the notifications of this device. A push carries no content, so the gateway is given the address of the subscription
 * alone. It also says whether this device is offered the Android app.
 */
// The worker's own file: the words of a notification are written there once, for it and for the page.
import '../../public/sw.js';
// The extension lets node's own test runner load this module (tests/cereb-app.test.mjs).
import { GATEWAY } from './cereb-voice.ts';

export type PushState = 'absent' | 'refuse' | 'eteint' | 'allume';

interface Subscription {
    endpoint: string;
    unsubscribe(): Promise<boolean>;
}

interface Registration {
    pushManager: {
        getSubscription(): Promise<Subscription | null>;
        subscribe(options: { userVisibleOnly: boolean; applicationServerKey: string }): Promise<Subscription>;
    };
}

export interface ShellDeps {
    serviceWorker?: { register(url: string): Promise<unknown> };
}

export interface PushDeps {
    serviceWorker?: NonNullable<ShellDeps['serviceWorker']> & {
        ready: Promise<Registration>;
        getRegistration(): Promise<Registration | undefined>;
    };
    notification?: { permission: NotificationPermission; requestPermission(): Promise<NotificationPermission> };
    fetch?: typeof fetch;
}

/** What this browser offers; nothing on an insecure origin, or where reading it throws. */
function browser(): PushDeps {
    try {
        if (typeof PushManager === 'undefined' || typeof Notification === 'undefined') return {};
        return { serviceWorker: navigator.serviceWorker, notification: Notification };
    } catch { return {}; }
}

/** Registers the worker at the page's start; false where the browser has none, never an error into the page. */
export async function registerShell(deps?: ShellDeps): Promise<boolean> {
    try {
        const workers = deps ? deps.serviceWorker : navigator.serviceWorker;
        if (!workers) return false;
        await workers.register('/sw.js');
        return true;
    } catch { return false; }
}

/** Where the notifications of this device stand, for the setting to show. */
export async function pushState(deps: PushDeps = browser()): Promise<PushState> {
    const { serviceWorker, notification } = deps;
    if (!serviceWorker || !notification) return 'absent';
    if (notification.permission === 'denied') return 'refuse';
    try {
        const registration = await serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        return subscription && notification.permission === 'granted' ? 'allume' : 'eteint';
    } catch { return 'eteint'; }
}

async function push(send: typeof fetch, route: 'subscribe' | 'unsubscribe', endpoint: string): Promise<boolean> {
    const answer = await send(`${GATEWAY}/api/push/${route}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint }),
    }).catch(() => null);
    return !!answer?.ok;
}

/**
 * Turns the notifications of this device on. To call from a tap: the permission is asked first. A subscription the
 * gateway did not take is dropped, so the device never shows as on while nothing would reach it.
 */
export async function turnPushOn(deps: PushDeps = browser()): Promise<PushState> {
    const { serviceWorker, notification, fetch: send = fetch } = deps;
    if (!serviceWorker || !notification) return 'absent';
    if (await notification.requestPermission() !== 'granted') return 'refuse';
    try {
        if (!await registerShell({ serviceWorker })) return 'eteint';
        const { pushManager } = await serviceWorker.ready;
        const { key } = await (await send(`${GATEWAY}/api/push/key`)).json() as { key: string };
        const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        if (await push(send, 'subscribe', subscription.endpoint)) return 'allume';
        await subscription.unsubscribe();
        return 'eteint';
    } catch { return 'eteint'; }
}

/** Turns them off: the gateway forgets the address while the device still knows it, then the device drops it. */
export async function turnPushOff(deps: PushDeps = browser()): Promise<PushState> {
    const { serviceWorker, fetch: send = fetch } = deps;
    const registration = await serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
        await push(send, 'unsubscribe', subscription.endpoint);
        await subscription.unsubscribe();
    }
    return pushState(deps);
}

/** The title and text of a notification for these kinds of notice, as the worker writes them. */
export function noticeFor(kinds: string[]): { title: string; body: string } {
    const { cerebShell } = globalThis as unknown as { cerebShell: { noticeFor: typeof noticeFor } };
    return cerebShell.noticeFor(kinds);
}

/** The APK as the gateway serves it: asked for by HEAD, downloaded by the link of the settings. */
export const ANDROID_APP = `${GATEWAY}/api/app/android`;

export interface AndroidFacts {
    userAgent: string;
    /** True when the page runs as an installed app. */
    standalone: boolean;
    referrer: string;
}

/** An Android browser: not the installed app, which its display mode or its first referrer gives away. */
function androidBrowser({ userAgent, standalone, referrer }: AndroidFacts): boolean {
    return /Android/.test(userAgent) && !standalone && !referrer.startsWith('android-app://');
}

/**
 * Whether the settings offer the Android app: to an Android browser, when the gateway answered 200 for the file.
 * Any other answer, or none (`null`), hides the link without a word.
 */
export function androidOffer({ status, ...facts }: AndroidFacts & { status: number | null }): boolean {
    return androidBrowser(facts) && status === 200;
}

/** What this page says of its device; nothing that could be Android where it cannot be read. */
function device(): AndroidFacts {
    try {
        const standalone = matchMedia('(display-mode: standalone)').matches;
        return { userAgent: navigator.userAgent, standalone, referrer: document.referrer };
    } catch { return { userAgent: '', standalone: false, referrer: '' }; }
}

/** Asks the gateway for the file, only where the answer could show the link. */
export async function offersAndroidApp(deps: AndroidFacts & { fetch?: typeof fetch } = device()): Promise<boolean> {
    const { fetch: send = fetch, ...facts } = deps;
    if (!androidBrowser(facts)) return false;
    const answer = await send(ANDROID_APP, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
    return androidOffer({ ...facts, status: answer?.status ?? null });
}
