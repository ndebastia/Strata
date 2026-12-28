/**
 * Cereb (patch 0069): the page's side of the installable shell. It registers the service worker, turns on, or off,
 * the notifications of this device and follows a tapped one. A push carries no content, so the gateway is given the
 * address of the subscription alone. It also says whether this device is offered the Android app.
 */
// The extension lets node's own test runner load this module (tests/cereb-app.test.mjs).
import { GATEWAY } from './cereb-voice.ts';

export type PushState = 'absent' | 'refuse' | 'eteint' | 'allume';

/** How long each wait of a change may take before it is said to have failed, so the switch never stays busy. */
const STEP_MS = 10_000;

/** The screens a notification leads to, as the worker writes them. */
const NOTICE_SCREENS = new Set(['/#/cereb', '/#/chat']);

interface Subscription {
    endpoint: string;
    options?: { applicationServerKey: ArrayBuffer | null };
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

/** Registers the worker at the page's start; false where the browser has none, never an error into the page. The administration serves none. */
export async function registerShell(deps?: ShellDeps): Promise<boolean> {
    try {
        const workers = deps ? deps.serviceWorker : navigator.serviceWorker;
        if (!workers) return false;
        await workers.register('/sw.js');
        return true;
    } catch { return false; }
}

/** Shows the screen of a tapped notification in this page: the worker names it, and only its own two are followed. */
export function followNotices(
    workers?: Pick<ServiceWorkerContainer, 'addEventListener'>, page?: { hash: string },
): void {
    try {
        (workers ?? navigator.serviceWorker)?.addEventListener('message', (event) => {
            const address = (event as MessageEvent<{ open?: string } | null>).data?.open ?? '';
            if (NOTICE_SCREENS.has(address)) (page ?? location).hash = address.slice(1);
        });
    } catch { /* no service worker here: no notification to follow */ }
}

/** `promise`, or a failure after `ms`: a failed install, a dead network or a mute push service never answers. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('not ready')), ms);
        promise.then(resolve, reject).finally(() => clearTimeout(timer));
    });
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
    const answer = await within(send(`${GATEWAY}/api/push/${route}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint }),
    }), STEP_MS).catch(() => null);
    return !!answer?.ok;
}

/** The key the gateway signs its pushes with, as it writes it (base64url). */
async function gatewayKey(send: typeof fetch): Promise<string> {
    return (await (await send(`${GATEWAY}/api/push/key`)).json() as { key: string }).key;
}

/** True when a subscription was made for another key than `key`; compared as bytes, however the text is padded. */
function boundElsewhere(bound: ArrayBuffer | null | undefined, key: string): boolean {
    if (!bound) return false;
    const wanted = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
    const held = new Uint8Array(bound);
    return held.length !== wanted.length || held.some((byte, at) => byte !== wanted.charCodeAt(at));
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
        const { pushManager } = await within(serviceWorker.ready, STEP_MS);
        const key = await within(gatewayKey(send), STEP_MS);
        const asked = pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const subscription = await within(asked, STEP_MS);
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

/**
 * Gives the gateway this device's subscription again at the page's start: it may have forgotten a device that still
 * shows as on (evicted, lost, or given a new address), or changed its key, which leaves the subscription dead.
 * Silent: the gateway takes an address it already holds again, as its newest device.
 */
export async function repairPush(deps: PushDeps = browser()): Promise<void> {
    const { serviceWorker, notification, fetch: send = fetch } = deps;
    if (!serviceWorker || notification?.permission !== 'granted') return;
    try {
        const registration = await serviceWorker.getRegistration();
        let subscription = await registration?.pushManager.getSubscription();
        if (!registration || !subscription) return;
        const key = await gatewayKey(send).catch(() => undefined);
        if (key && boundElsewhere(subscription.options?.applicationServerKey, key)) {
            await subscription.unsubscribe();
            const renewed = { userVisibleOnly: true, applicationServerKey: key };
            subscription = await registration.pushManager.subscribe(renewed);
        }
        await push(send, 'subscribe', subscription.endpoint);
    } catch { /* the browser cannot say: the next page load asks again */ }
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
