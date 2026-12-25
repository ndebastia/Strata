/**
 * Cereb (patch 0070): the page's side of the share target. The service worker keeps what another app shares; the
 * composer takes it from there, once, by the path its own files take, and sends nothing.
 */
// The worker's own file: the store is written there once, for it and for the page.
import '../../public/sw.js';
// The extensions let node's own test runner load this module (tests/cereb-share.test.mjs).
import { MAX_ATTACH_BYTES } from './chat-attach-file.ts';
import { isPicture } from './chat-photos.ts';

export type SharedFile = File & { refused?: 'trop gros' };

interface Fields {
    title: string;
    text: string;
    url: string;
}

export interface ShareStore {
    take(): Promise<(Fields & { files: File[]; failed?: boolean }) | undefined>;
}

export interface ShareComposer {
    write(text: string): void;
    attach(files: File[]): void;
    report(message: string): void;
}

/** The worker's store; a browser without IndexedDB never had anything kept. */
function browserStore(): ShareStore {
    if (typeof indexedDB === 'undefined') return { take: async () => undefined };
    const { cerebShell } = globalThis as unknown as { cerebShell: { shareStore(factory: IDBFactory): ShareStore } };
    return cerebShell.shareStore(indexedDB);
}

/** The three fields of a share as one text: apps often repeat the address in the text, so it is written once. */
export function sharedText({ title, text, url }: Fields): string {
    const address = url.trim();
    const kept = [...new Set([title.trim(), text.trim()])].filter((part) => part && part !== address);
    if (address && !kept.some((part) => part.includes(address))) kept.push(address);
    return kept.join('\n');
}

/**
 * What the worker kept, read and erased so that it arrives once; null when nothing was shared. Throws when a share
 * could not be kept or read. A file over the attachments' limit is marked, except a picture: it is redrawn smaller.
 */
export async function takeShared(store: ShareStore = browserStore()): Promise<
    { text: string; files: SharedFile[] } | null> {
    const record = await store.take();
    if (!record) return null;
    if (record.failed) throw new Error('The shared content could not be kept.');
    const files = record.files.map((file) => !isPicture(file) && file.size > MAX_ATTACH_BYTES
        ? Object.assign(file, { refused: 'trop gros' as const }) : file);
    return { text: sharedText(record), files };
}

/** Puts a share in the composer, and says what did not make it: nothing is lost without a word. */
export async function receiveShared(composer: ShareComposer, store?: ShareStore): Promise<void> {
    try {
        const shared = await takeShared(store);
        if (!shared) return;
        if (shared.text) composer.write(shared.text);
        const files = shared.files.filter((file) => !file.refused);
        if (files.length) composer.attach(files);
        const names = shared.files.filter((file) => file.refused).map((file) => file.name).join(', ');
        if (names) composer.report(`Trop gros (${MAX_ATTACH_BYTES / 1024 / 1024} Mo au plus), non ajouté\u00a0: ${names}`);
    } catch { composer.report('Le partage n’a pas pu être lu.'); }
}
