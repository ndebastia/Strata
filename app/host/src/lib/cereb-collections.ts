/**
 * Cereb (patch 0064): the folders that only sort, and the titles Cereb gives. The gateway keeps them
 * (`launchers/gateway/chat_collections.py`); no conversation file is written, so an unreachable gateway only
 * shows the chats as they were. `cereb-folders.ts` lists them with the folders of the disk.
 */
import { gatewayUrl } from './cereb-remote';

export type Proposal = { chat: string; collection?: string; with?: string; name: string; title: string; was: string };
export type Collections = {
    collections: { id: string; name: string }[];
    chats: Record<string, { collection: string; title?: string; was?: string }>;
    proposals: Proposal[];
    undo: boolean;
    /** The chats Cereb's last pass placed or named by itself, while its person can take it back. */
    tidied?: number;
    /** Of those, the conversations it wrote by joining two or splitting one. */
    recast?: number;
    /** The conversations another one took the place of, each with its date then: one that goes on shows again. */
    hidden?: Record<string, string>;
};
type Fetcher = typeof fetch;

let kept: Collections = { collections: [], chats: {}, proposals: [], undo: false };
const watching = new Set<() => void>();

export const getCollections = (): Collections => kept;
export function watchCollections(changed: () => void): () => void {
    watching.add(changed);
    return () => { watching.delete(changed); };
}

async function ask(fetcher: Fetcher, init: RequestInit): Promise<boolean> {
    try {
        const answer = await fetcher(gatewayUrl('/api/collections'), { ...init, signal: AbortSignal.timeout(8000) });
        if (!answer.ok) return false;
        const next = await answer.json() as Collections;
        if (JSON.stringify(next) !== JSON.stringify(kept)) { kept = next; watching.forEach((changed) => changed()); }
        return true;
    } catch {
        return false;
    }
}

export const refreshCollections = (fetcher: Fetcher = fetch): Promise<boolean> => ask(fetcher, { cache: 'no-store' });

/** One gesture of the person: accept, refuse, move, rename, undo. True once the gateway kept it. */
export const gesture = (body: Record<string, string>, fetcher: Fetcher = fetch): Promise<boolean> =>
    ask(fetcher, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** The title kept for a chat, only while it bears the one it replaces: a name typed later wins. */
export function keptTitle(id: string | undefined, title: string): string {
    const row = id ? kept.chats[id] : undefined;
    return row?.title && row.was === title ? row.title : title;
}
