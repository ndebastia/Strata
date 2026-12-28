import { useEffect, useMemo, useState } from 'react';
import { useLiveStatus, type StatusFrame } from '../lib/live-status';
import { gatewayUrl } from '../lib/cereb-remote';
import { useStore } from '../lib/store';
import type { ChatMessage } from '../lib/types';
import { readingOf, STATE_COLOR, stateHint, stateText } from './CerebState';

/**
 * Permanent activity chip just above the composer: the turn on the left, the
 * microphone on the right.
 *
 * Why it exists (operator, 2026-12-13): "je n'ai visuellement aucune facon de
 * savoir si cereb est en train de m'entendre", and the turn states were only
 * readable by scrolling the transcript.
 *
 * Two owners, read only here:
 * - the microphone and the voice turn belong to the voice agent; the gateway
 *   (:8012) answers /api/agent from that agent's own surface files, so a stale
 *   surface reads as closed, never as "hearing" (same rule as the IDLE);
 * - the reply in flight is already in the page store (reasoning, tools, text). Between two turns the
 *   chip says what becomes of a message sent now (`CerebState`).
 *
 * The microphone lights up on speech even while the turn shows "Ecrit": the
 * operator talking is what stops the answer (barge-in), so it must win the eye.
 */
type Turn = 'pret' | 'reflexion' | 'outil' | 'ecrit';
type Mic = 'ecoute' | 'entends';

type Agent = {
    ok?: boolean;
    fresh?: boolean;
    cereb?: string;
    cereb_why?: string;
    cereb_turns?: number;
    cereb_users?: number;
    mic?: { state?: string; rms?: number | null; heard?: string | null };
};

const AGENT_URL = gatewayUrl('/api/agent');
const POLL_MS = 1200;

const TURN_TEXT: Record<Turn, string> = {
    pret: 'Prêt',
    reflexion: 'Réflexion',
    outil: 'Outil',
    ecrit: 'Écrit',
};
const TURN_COLOR: Record<Turn, string> = {
    pret: '#54c99a',
    reflexion: '#8b9dff',
    outil: '#e0b050',
    ecrit: '#54c99a',
};
const MIC_TEXT: Record<Mic, string> = {
    ecoute: 'Écoute',
    entends: "J'entends",
};

const pill = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    border: '1px solid rgba(127,127,127,0.28)',
    background: 'rgba(127,127,127,0.10)',
    padding: '2px 10px',
    fontSize: 11,
    whiteSpace: 'nowrap' as const,
};

function turnOf(messages: ChatMessage[], streaming: boolean): Turn {
    const last = messages.length ? messages[messages.length - 1] : undefined;
    if (!streaming) return 'pret';
    // A turn that has started is work from its first millisecond, not idleness.
    if (!last || last.role !== 'assistant' || !last.streaming) return 'reflexion';
    const tools = last.tools ?? [];
    // A call proposed, approved or running is a tool step on screen, not thinking.
    if (tools.some((tool) => tool.state === 'proposed' || tool.state === 'approved' || tool.state === 'running')) {
        return 'outil';
    }
    return (last.content ?? '').trim() ? 'ecrit' : 'reflexion';
}

/** The turn as the host's own status frame names it; the message is the fallback when no frame exists. */
function turnOfFrame(frame: StatusFrame | null, messages: ChatMessage[], streaming: boolean): Turn {
    if (!streaming) return 'pret';
    const code = frame?.code ?? '';
    if (code === 'tool' || code === 'preparing-tool' || code === 'waiting-approval') return 'outil';
    if (code === 'answering') return 'ecrit';
    if (frame) return 'reflexion';
    return turnOf(messages, streaming);
}

/** The microphone level as five bars; a rms of 0.25 is already a loud voice. */
function levelBars(rms: number): number {
    if (!Number.isFinite(rms) || rms <= 0) return 0;
    return Math.min(5, Math.max(1, Math.round((rms / 0.25) * 5)));
}

export function CerebStatus() {
    const sessions = useStore((s) => s.sessions);
    const activeId = useStore((s) => s.activeSession);
    const streaming = useStore((s) => s.streaming);
    const session = useMemo(
        () => sessions.find((s) => s.id === activeId) ?? sessions[0] ?? null,
        [sessions, activeId],
    );
    const frame = useLiveStatus(session?.id ?? null);
    const [agent, setAgent] = useState<Agent | null>(null);
    const [asked, setAsked] = useState(false);

    useEffect(() => {
        let alive = true;
        const load = async () => {
            if (document.visibilityState === 'hidden') return;
            try {
                const response = await fetch(AGENT_URL, { cache: 'no-store' });
                const payload = (await response.json()) as Agent;
                if (alive) setAgent(payload);
            } catch {
                if (alive) setAgent(null);
            }
            if (alive) setAsked(true);
        };
        void load();
        const timer = window.setInterval(() => { void load(); }, POLL_MS);
        return () => { alive = false; window.clearInterval(timer); };
    }, []);

    const turn = useMemo<Turn>(
        () => turnOfFrame(frame, session?.messages ?? [], streaming),
        [frame, session, streaming],
    );

    const between = turn === 'pret' && asked ? readingOf(agent) : null;
    const color = between ? STATE_COLOR[between.state] : TURN_COLOR[turn];

    // Only the console voice agent's microphone: a closed or unknown one is not said, since the
    // page holds its own for dictation and calls and says so in their panel (2026-12-20).
    const mic: Mic | null = !agent?.fresh || !agent.mic?.state || agent.mic.state === 'idle' ? null
        : agent.mic.state === 'capture' ? 'entends' : 'ecoute';
    const bars = mic === 'entends' ? levelBars(Number(agent?.mic?.rms ?? 0)) : 0;
    const heard = mic === 'entends' && agent?.mic?.heard ? String(agent.mic.heard).slice(0, 60) : '';
    const micColor = mic === 'entends' ? '#54c99a' : 'rgba(84,201,154,0.6)';

    return (
        <div
            style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 6px', flexWrap: 'wrap' }}
            title="État du tour, et du micro de l'agent vocal console quand il l'a ouvert (/api/agent)."
        >
            <span style={{ ...pill, borderColor: `${color}66` }} role="status" title={between ? stateHint(between) : undefined}>
                <span
                    style={{
                        width: 8,
                        height: 8,
                        borderRadius: 999,
                        background: color,
                        animation: turn === 'pret' ? undefined : 'cerebPulse 1.6s infinite',
                    }}
                />
                {between ? stateText(between) : TURN_TEXT[turn]}
            </span>
            {mic ? (
            <span style={{ ...pill, borderColor: `${micColor}66` }} role="status" aria-live="polite">
                <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 12, width: 22 }}>
                    {[0, 1, 2, 3, 4].map((index) => (
                        <span
                            key={index}
                            style={{
                                width: 3,
                                height: 3 + index * 2,
                                borderRadius: 1,
                                background: index < bars ? micColor : 'rgba(127,127,127,0.35)',
                                transition: 'background 120ms linear',
                            }}
                        />
                    ))}
                </span>
                {MIC_TEXT[mic]}{heard ? ` : ${heard}` : ''}
            </span>
            ) : null}
        </div>
    );
}
