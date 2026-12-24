import { useState } from 'react';
import { questionOf, REASONS, sendThumb, type Thumb } from '../lib/cereb-feedback';
import { getState, rateAnswer } from '../lib/store';
import type { ChatMessage } from '../lib/types';

const HAND = 'M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3Zm0 0 4-8a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7';

/**
 * Cereb patch 0059: a thumb up or down under an answer, from any surface; it teaches the turn's settings.
 * An answer whose decisions are not known (an older chat) keeps its thumb too: it names what to study again.
 */
export function AnswerThumbs({ message, sessionId }: { message: ChatMessage; sessionId: string | null }) {
    const [failed, setFailed] = useState(false);
    const [choosing, setChoosing] = useState(false);
    const decisions = message.decisions ?? [];
    if (!sessionId) return null;
    const given = message.thumb;
    const give = async (thumb: Thumb) => {
        if (given?.vote === thumb.vote && given.reason === thumb.reason) return;
        setFailed(false);
        setChoosing(thumb.vote === -1 && !thumb.reason);
        rateAnswer(sessionId, message.id, thumb);
        const messages = getState().sessions.find((session) => session.id === sessionId)?.messages ?? [];
        if (await sendThumb(thumb, decisions, questionOf(messages, message.id))) return;
        rateAnswer(sessionId, message.id, given);
        setChoosing(false);
        setFailed(true);
    };
    const hand = (vote: 1 | -1, label: string) => (
        <button type="button" className={`st-btn st-btn--icon${given?.vote === vote ? ' is-on' : ''}`} aria-pressed={given?.vote === vote}
            title={label} aria-label={label} onClick={() => void give({ vote })}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill={given?.vote === vote ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.7}
                strokeLinejoin="round" aria-hidden style={vote === -1 ? { transform: 'rotate(180deg)' } : undefined}><path d={HAND}/></svg>
        </button>
    );
    return <>
        {hand(1, 'Bonne réponse')}
        {hand(-1, 'Mauvaise réponse')}
        {choosing ? <span role="group" aria-label="Ce qui n'allait pas" className="cereb-reasons">
            {REASONS.map(([reason, label]) => <button key={reason} type="button" className="st-btn st-btn--sm" onClick={() => void give({ vote: -1, reason })}>{label}</button>)}
        </span> : null}
        <span role="status" className="xs muted">{failed ? "Le pouce n'a pas pu être enregistré." : given && !choosing ? 'Merci.' : ''}</span>
    </>;
}
