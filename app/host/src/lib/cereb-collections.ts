/**
 * Cereb (patch 0064): the conversations by subject. The gateway keeps the list (`launchers/gateway/chat_collections.py`);
 * no conversation file is written, so an unreachable gateway only shows the chats as they were.
 */
import { gatewayUrl } from './cereb-remote';

export type Proposal = { chat: string; collection?: string; with?: string; name: string; title: string; was: string };
export type Collections = {
    collections: { id: string; name: string }[];
    chats: Record<string, { collection: string; title?: string; was?: string }>;
    proposals: Proposal[];
    undo: boolean;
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

const holder = (chat: string, from: Collections) => from.collections.find((c) => c.id === from.chats[chat]?.collection);

export function grouped<S extends { id: string }>(sessions: S[], from: Collections): { id: string; name: string; sessions: S[] }[] {
    return from.collections.map((c) => ({ ...c, sessions: sessions.filter((s) => holder(s.id, from)?.id === c.id) })).filter((c) => c.sessions.length > 0);
}

/** The chats no collection shows. */
export const loose = <S extends { id: string }>(sessions: S[], from: Collections): S[] => sessions.filter((s) => !holder(s.id, from));

/** The one question asked now, about a chat that still exists. */
export const question = (sessions: { id: string }[], from: Collections): Proposal | null =>
    from.proposals.find((p) => sessions.some((s) => s.id === p.chat)) ?? null;

/** The title kept for a chat, only while it bears the one it replaces: a name typed later wins. */
export function keptTitle(id: string | undefined, title: string): string {
    const row = id ? kept.chats[id] : undefined;
    return row?.title && row.was === title ? row.title : title;
}
