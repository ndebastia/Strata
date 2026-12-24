/**
 * Cereb patch 0057: the chat modes are Manual and Auto, as Claude offers them (operator, 2026-12-21).
 *
 * An older chat keeps working: its Chat only and Read only are read as Manual, its Auto (bypass, which never asked)
 * as the new Auto, which still stops on a risky action.
 */
export type CerebChatMode = 'manual' | 'auto';

/** Every mode a stored chat or default may carry; anything else is not a choice and falls back to the default. */
export const CHAT_MODES_SEEN: string[] = ['manual', 'auto', 'chat', 'plan', 'bypass', 'accept-edits'];

/** The mode a chat really runs in. */
export function chatModeOf(mode: string | null | undefined): CerebChatMode {
    return mode === 'auto' || mode === 'bypass' ? 'auto' : 'manual';
}
