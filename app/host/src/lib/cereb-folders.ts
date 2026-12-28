/**
 * Cereb (patch 0098): one kind of folder for the conversations.
 *
 * A folder has a name and, when its person wants one, a place on the disk where Cereb works. The host keeps
 * those that have a place (its workspaces), the gateway those that only sort (`cereb-collections`); the page
 * lists both together, and a chat is in one folder or in none. The host's first workspace is no folder: it is
 * where a chat in none works.
 */
import type { Collections, Proposal } from './cereb-collections';
import { workspaceIdForSession } from './session-workspace';
import type { Session, Workspace } from './types';

export type Folder = { id: string; name: string; path?: string };
type Chat = Pick<Session, 'id' | 'workspace'>;

/** Whether another conversation took the place of this one, as it stands (joined, or split); "View all chats" still lists it. */
export const isReplaced = (chat: Pick<Session, 'id' | 'updatedAt'>, from: Collections): boolean => !!chat.updatedAt && from.hidden?.[chat.id] === chat.updatedAt;

export const foldersOf = (workspaces: Workspace[], from: Collections): Folder[] =>
    [...workspaces.slice(1).map(({ id, name, path }) => ({ id, name, path })), ...from.collections.map(({ id, name }) => ({ id, name }))]
        .sort((a, b) => a.name.localeCompare(b.name));

const sorted = (chat: Chat, from: Collections): string | null => {
    const id = from.chats[chat.id]?.collection;
    return id && from.collections.some((c) => c.id === id) ? id : null;
};

/** The folder a chat is listed in, or null: the one its person sorted it in wins over the place it works in. */
export function folderOfChat(chat: Chat, workspaces: Workspace[], from: Collections): string | null {
    const place = workspaceIdForSession(workspaces, chat);
    return sorted(chat, from) ?? (place && place !== workspaces[0]?.id ? place : null);
}

/**
 * What puts a chat in `folder`, or in none: a gesture for the gateway, and a workspace for the host when the place it
 * works in changes. The gesture is sent for a folder of the disk too: what its person placed, Cereb never tidies.
 */
export function placing(chat: Chat, folder: string | null, workspaces: Workspace[], from: Collections): { gesture: Record<string, string>; workspace?: string } {
    if (from.collections.some((c) => c.id === folder)) return { gesture: { action: 'move', chat: chat.id, collection: folder! } };
    const root = workspaces[0]?.id, workspace = folder ?? root;
    return {
        gesture: { action: 'move', chat: chat.id, collection: '' },
        ...(workspace && workspace !== (workspaceIdForSession(workspaces, chat) ?? root) ? { workspace } : {}),
    };
}

/** The one question asked now: about a chat that still exists and that no folder holds yet. */
export const question = (chats: Chat[], workspaces: Workspace[], from: Collections): Proposal | null =>
    from.proposals.find((p) => chats.some((chat) => chat.id === p.chat && !folderOfChat(chat, workspaces, from))) ?? null;
