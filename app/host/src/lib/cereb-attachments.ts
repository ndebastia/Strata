/** The files added to each unsent message, by conversation (Cereb patch 0068, upstream #11352): in memory, their text can be large. */
export interface ComposerAttachment {
    id: string;
    name: string;
    kind: 'text' | 'pdf';
    content?: string;
}
const kept = new Map<string, ComposerAttachment[]>();
const NONE: ComposerAttachment[] = [];

/** The key a conversation's draft and files are kept under. */
export const draftKeyOf = (sessionId: string | undefined): string => `strata.chat-draft.${sessionId ?? 'new'}`;

export const attachmentsOf = (key: string): ComposerAttachment[] => kept.get(key) ?? NONE;

/** Change the files of one conversation, shown or not, and return what it holds. */
export function changeAttachments(key: string, change: (files: ComposerAttachment[]) => ComposerAttachment[]): ComposerAttachment[] {
    const next = change(attachmentsOf(key));
    if (next.length) kept.set(key, next);
    else kept.delete(key);
    return attachmentsOf(key);
}

/** Adding a document makes the conversation it goes to: the text and files already in the composer follow it there. */
export function moveNewDraft(sessionId: string, storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = sessionStorage): void {
    const [from, to] = [draftKeyOf(undefined), draftKeyOf(sessionId)];
    const files = attachmentsOf(from);
    changeAttachments(from, () => []);
    changeAttachments(to, own => [...files, ...own]);
    const text = storage.getItem(from);
    if (text) { storage.setItem(to, text); storage.removeItem(from); }
}
