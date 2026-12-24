/** Cereb (patch 0059): the thumb under an answer, sent to the gateway that gave the answer. */
import { gatewayUrl } from './cereb-remote';

export type Thumb = { vote: 1 | -1; reason?: string };

/** What was wrong, as the gateway lists it (`launchers/gateway/feedback.py`, REASONS). */
export const REASONS: readonly (readonly [string, string])[] = [
    ['faux', 'Faux'], ['incomplet', 'Incomplet'], ['hors-sujet', 'Hors sujet'],
    ['trop-long', 'Trop long'], ['lent', 'Trop lent'], ['autre', 'Autre'],
];

/** The question an answer replies to: the last message of the person before it. */
export function questionOf(messages: { id: string; role: string; content: string }[], answerId: string): string {
    const at = messages.findIndex((message) => message.id === answerId);
    return at < 0 ? '' : messages.slice(0, at).reverse().find((message) => message.role === 'user')?.content ?? '';
}

/** True once the gateway kept the thumb. */
export async function sendThumb(thumb: Thumb, decisions: string[], question: string, fetcher: typeof fetch = fetch): Promise<boolean> {
    try {
        const answer = await fetcher(gatewayUrl('/api/turns/feedback'), {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...thumb, decisions, question }), signal: AbortSignal.timeout(8000),
        });
        return answer.ok;
    } catch {
        return false;
    }
}
