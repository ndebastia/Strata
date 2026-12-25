/**
 * Cereb (patch 0070): the page's side of the share target. The service worker keeps what another app shares; the page
 * offers it, and only a tap puts it in the composer, by the path its own files take. Any site can post to the share
 * address, so nothing is written or uploaded before that tap, and nothing is ever sent. The offer and what it has to
 * say are kept here, outside the composer, which comes and goes with the screens.
 */
// The worker's own file: the store is written there once, for it and for the page.
import '../../public/sw.js';
// The extensions let node's own test runner load this module (tests/cereb-share.test.mjs).
import { MAX_ATTACH_BYTES } from './chat-attach-file.ts';
import { isPicture } from './chat-photos.ts';

export interface ShareRecord {
    id: string;
    title: string;
    text: string;
    url: string;
    files: File[];
    /** The names the worker did not keep: too many files, or too many bytes. */
    refused?: string[];
}

export interface ShareStore {
    peek(): Promise<ShareRecord | undefined>;
    /** Replaces the record of that id by what is left of it, or erases it; a newer share is left alone. */
    settle(id: string, rest?: ShareRecord): Promise<unknown>;
}

export interface ShareComposer {
    write(text: string): void;
    /** False when the composer cannot take files now: they then stay in the store. */
    attach(files: File[]): boolean;
}

export interface ShareState {
    offer: ShareRecord | null;
    /** True once a tap left the files waiting. */
    waiting: boolean;
    refused: string;
    unreadable: boolean;
}

let state: ShareState = { offer: null, waiting: false, refused: '', unreadable: false };
let delivering = false;
const listeners = new Set<() => void>();

function change(next: Partial<ShareState>): void {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
}

/** What the composer shows of a share: the same object until something changes, as React asks. */
export const shareState = (): ShareState => state;

/** Calls `listener` on each change, so that a composer drawn again shows where things stand. */
export function watchShare(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** The worker's store; a browser without IndexedDB never had anything kept. */
function browserStore(): ShareStore {
    if (typeof indexedDB === 'undefined') return { peek: async () => undefined, settle: async () => undefined };
    const { cerebShell } = globalThis as unknown as { cerebShell: { shareStore(factory: IDBFactory): ShareStore } };
    return cerebShell.shareStore(indexedDB);
}

/** The three fields of a share as one text: apps often repeat the address in the text, so it is written once. */
export function sharedText({ title, text, url }: Pick<ShareRecord, 'title' | 'text' | 'url'>): string {
    const address = url.trim();
    const kept = [...new Set([title.trim(), text.trim()])].filter((part) => part && part !== address);
    if (address && !kept.some((part) => part.includes(address))) kept.push(address);
    return kept.join('\n');
}

/** The draft with a share after it: what the person had written is never replaced. */
export function joinDraft(draft: string, text: string): string {
    return draft.trim() ? `${draft}\n\n${text}` : text;
}

/** What the offer says of a share: its title or first words, and how many files came with it. */
export function shareSummary(record: ShareRecord): { words: string; count: number } {
    const words = (record.title.trim() || sharedText(record)).replace(/\s+/g, ' ');
    return {
        words: words.length > 60 ? `${words.slice(0, 60)}…` : words,
        count: record.files.length + (record.refused?.length ?? 0),
    };
}

/** A file name as the composer says it: any site can post one of any length. Cut between characters. */
export function shortName(name: string): string {
    const letters = Array.from(name);
    return letters.length > 80 ? `${letters.slice(0, 80).join('')}…` : name;
}

/** Offers what the worker kept. A database that cannot be read says nothing: nothing is known to be waiting. */
export async function lookForShare(store: ShareStore = browserStore()): Promise<void> {
    try {
        const record = await store.peek();
        if (record?.id !== state.offer?.id) change({ offer: record ?? null, waiting: false });
    } catch { /* see above */ }
}

/**
 * The person's tap: the text goes to the draft at once, the files to the composer when `ready`. The share is erased
 * once delivered; files that could not be taken stay, and a file over the attachments' limit is named (a picture
 * is not: it is redrawn smaller). A share that changed since it was shown is shown again instead.
 */
export async function addShare(composer: ShareComposer, ready: boolean, store: ShareStore = browserStore()):
    Promise<void> {
    if (delivering) return;
    delivering = true;
    try {
        const record = await store.peek();
        if (!record || record.id !== state.offer?.id) {
            change({ offer: record ?? null, waiting: false });
            return;
        }
        const text = sharedText(record);
        if (text) composer.write(text);
        const tooBig = (file: File) => !isPicture(file) && file.size > MAX_ATTACH_BYTES;
        const files = record.files.filter((file) => !tooBig(file));
        const refused = [...record.files.filter(tooBig).map((file) => file.name), ...(record.refused ?? [])];
        const taken = !files.length || (ready && composer.attach(files));
        const rest = taken ? undefined : { ...record, title: '', text: '', url: '', files, refused: [] };
        await store.settle(record.id, rest);
        change({ offer: rest ?? null, waiting: !!rest, refused: refused.map(shortName).join(', '), unreadable: false });
    } catch {
        change({ unreadable: true });
    } finally {
        delivering = false;
    }
}

/** Erases the share the person does not want. */
export async function ignoreShare(store: ShareStore = browserStore()): Promise<void> {
    const { offer } = state;
    if (!offer) return;
    change({ offer: null, waiting: false });
    await store.settle(offer.id).catch(() => undefined);
}

/** Closes what the composer was told about a share. */
export function dismissShareProblem(): void {
    change({ refused: '', unreadable: false });
}
