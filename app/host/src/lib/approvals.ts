import type { ToolCall } from './types';
import { gatewayUrl } from './cereb-remote';

/** Persist "always allow" for this tool through the gateway's page-only route; true when the file was written (Cereb, 2026-12-13). */
export async function alwaysAllow(tool: string): Promise<boolean> {
    try {
        const response = await fetch(gatewayUrl('/api/gate/approve'), {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool }),
        });
        return response.ok;
    } catch { return false; }
}

/** The actions of one chat that wait for an answer, oldest first (the approval dock above the message box shows them, #4725). */
export function pendingApprovals(session: { messages: { id: string; tools?: ToolCall[] }[] } | null | undefined): { messageId: string; tool: ToolCall }[] {
    const out: { messageId: string; tool: ToolCall }[] = [];
    for (const m of session?.messages ?? [])
        for (const tool of m.tools ?? [])
            if (tool.state === 'proposed')
                out.push({ messageId: m.id, tool });
    return out;
}

/** Cereb patch 0094: a card began or ceased to wait for an answer. The chat is saved at once then: another screen follows the saves alone. */
export function waitingChanged(before: Pick<ToolCall, 'state'> | undefined, after: Pick<ToolCall, 'state'>): boolean {
    return (before?.state === 'proposed') !== (after.state === 'proposed');
}

/**
 * What the approval card's Details shows: every byte the agent asks to run (#5856). The card's preview is a short summary (cut at 600
 * characters, whitespace as given); for a command the full command comes from the call's own arguments, so ten long steps can all be
 * read before Approve. Anything else keeps the preview.
 */
export function approvalDetail(t: Pick<ToolCall, 'scope' | 'args' | 'preview'>): string {
    const command = t.scope === 'shell' ? t.args?.command : undefined;
    if (typeof command === 'string' && command.length > 0) return command;
    return editDiff(t.args) ?? t.preview;
}

/** An edit's removed and added lines, or a new file's lines, all of them: an answer covers what was read; null when the call is not an edit (Cereb, 2026-12-12). */
export function editDiff(args: Record<string, unknown> | undefined): string | null {
    const text = (...keys: string[]) => keys.map(k => args?.[k]).find((v): v is string => typeof v === 'string');
    const file = text('file_path', 'path') ?? '';
    const before = text('old_string', 'old_text'), after = text('new_string', 'new_text');
    const lines = (value: string, mark: string) => value.split(/\r?\n/).map(line => `${mark} ${line}`);
    if (before !== undefined && after !== undefined) return [`--- ${file}`, ...lines(before, '-'), ...lines(after, '+')].join('\n');
    const content = text('content');
    return content !== undefined ? [`+++ ${file}`, ...lines(content, '+')].join('\n') : null;
}
