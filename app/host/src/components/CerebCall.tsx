import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Btn, IconBtn } from './ui';
import { CerebMicChoice } from './CerebMicChoice';
import { getState, sendMessage, stopStreaming } from '../lib/store';
import { createBargeIn, createTimeline, createVad, GATEWAY, type CallState, markVoiceTurn, type Mic, openMic, micError, sendTimeline, startCall, type Timeline, transcribeClip, followWritten, type Written } from '../lib/cereb-voice';
import { chooseDeviceVoice, deviceVoice, deviceVoiceChoice, sayOnDevice, withDeviceVoice } from '../lib/cereb-device-voice';
import { isRemote } from '../lib/cereb-remote';

/**
 * Cereb (patch 0050): the voice call of the chat, beside the dictation microphone. Like Claude's
 * voice mode: Cereb listens, sends what was said as a chat turn (through the gateway, which
 * injects the memory as for a typed one), says the answer, and stops as soon as the operator
 * talks over it. Ear and voice are the stack's own models (`launchers/agent/voice_service.py`).
 */

const STATE_TEXT: Record<CallState, string> = {
    listening: 'À l’écoute : parlez, une pause envoie.',
    thinking: 'Cereb répond…',
    speaking: 'Cereb parle : parlez pour l’interrompre.',
    ended: 'Appel terminé.',
};

const POLL_MS = 50;

/** Polls the microphone level until an utterance has started and ended; false when the signal aborts. */
function utterance(mic: Mic, signal: AbortSignal, vad: ReturnType<typeof createVad>): Promise<boolean> {
    return new Promise((resolve) => {
        let spoke = false;
        const timer = window.setInterval(() => {
            const event = vad.feed(mic.level(), performance.now());
            if (event === 'start') spoke = true;
            if (event === 'end' && spoke) done(true);
        }, POLL_MS);
        const done = (value: boolean) => { window.clearInterval(timer); signal.removeEventListener('abort', stop); resolve(value); };
        const stop = () => done(false);
        signal.addEventListener('abort', stop);
    });
}

/** Resolves once Strata writes nothing (an answer just cut stops within a moment), or after `budgetMs`. */
function settled(budgetMs = 5000): Promise<void> {
    return new Promise((resolve) => {
        const started = Date.now();
        const timer = window.setInterval(() => {
            if (!getState().streaming || Date.now() - started > budgetMs) { window.clearInterval(timer); resolve(); }
        }, 50);
    });
}

function lastWritten(): { last?: Written; streaming: boolean } {
    const state = getState();
    return { last: state.sessions.find((session) => session.id === state.activeSession)?.messages.at(-1), streaming: state.streaming };
}

function lastMessageId(): string | undefined {
    const state = getState();
    return state.sessions.find((session) => session.id === state.activeSession)?.messages.at(-1)?.id;
}

/** Resolves when the operator talks over the voice, or the signal aborts. */
function talkedOver(mic: Mic, signal: AbortSignal, deaf: () => boolean): Promise<void> {
    return new Promise((resolve) => {
        const detector = createBargeIn();
        const timer = window.setInterval(() => { if (!deaf() && detector.feed(mic.level(), performance.now())) done(); }, POLL_MS);
        const done = () => { window.clearInterval(timer); signal.removeEventListener('abort', done); resolve(); };
        signal.addEventListener('abort', done);
    });
}

/** One piece of the answer in the gateway's voice; null when it could not be made or the call cut it. */
async function synthesize(chunk: string, signal: AbortSignal): Promise<Blob | null> {
    const reply = await fetch(`${GATEWAY}/api/voice/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: chunk }), signal }).catch(() => null);
    if (!reply?.ok || signal.aborted) return null;
    return reply.blob().catch(() => null);
}

/** A clip played; resolves when it ends, fails or is cut. `onSound` fires when it is heard. */
async function play(clip: Blob, signal: AbortSignal, onSound: () => void = () => {}): Promise<void> {
    if (signal.aborted) return;
    const url = URL.createObjectURL(clip);
    const audio = new Audio(url);
    try {
        await new Promise<void>((resolve) => {
            const stop = () => { audio.pause(); resolve(); };
            audio.onplaying = () => onSound();
            audio.onended = () => resolve();
            audio.onerror = () => resolve();
            signal.addEventListener('abort', stop, { once: true });
            void audio.play().catch(() => resolve());
        });
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** Keeps a phone's screen on: once locked, the browser stops the microphone and the call with it. */
async function keepAwake(signal: AbortSignal): Promise<void> {
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    if (!lock) return;
    if (signal.aborted) void lock.release();
    else signal.addEventListener('abort', () => void lock.release(), { once: true });
}

/** The voice installed on this device that may stand in for the gateway's (patch 0063); null when it has none. */
function ownVoice(): SpeechSynthesisVoice | null {
    return typeof speechSynthesis === 'undefined' ? null : deviceVoice(speechSynthesis.getVoices());
}

/** A phone lets a page speak only after a tap: a silent utterance, said on the tap, opens it. */
function wakeOwnVoice(): void {
    if (ownVoice()) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
}

function PhoneIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
        </svg>
    );
}

export function CerebCall({ sessionId, streaming }: { sessionId?: string; streaming: boolean }) {
    const [state, setState] = useState<CallState | null>(null);
    const [heard, setHeard] = useState('');
    const [error, setError] = useState('');
    const [opening, setOpening] = useState(false);
    const [late, setLate] = useState(false);
    const [device, setDevice] = useState<boolean | null>(() => deviceVoiceChoice());
    // The canceller of the microphone does not know the device's voice: it is never taken for the person's.
    const deviceSpeaks = useRef(false);
    const hangup = useRef<(() => void) | null>(null);
    const sent = useRef<string | undefined>(undefined);
    const turn = useRef<{ timeline: Timeline; ear: string | null } | null>(null);
    const active = state !== null && state !== 'ended';

    const choose = (on: boolean) => {
        chooseDeviceVoice(on);
        setDevice(on);
        if (on) wakeOwnVoice();
    };

    const begin = async () => {
        if (deviceVoiceChoice()) wakeOwnVoice();
        setLate(false);
        setError('');
        setHeard('');
        setState(null);
        setOpening(true);
        let mic: Mic;
        try {
            mic = await openMic();
        } catch (failure) {
            setError(micError(failure) === 'not-allowed' ? 'Micro refusé : autorisez-le, puis réessayez.' : 'Aucun micro disponible.');
            setState('ended');
            return;
        } finally {
            setOpening(false);
        }
        const awake = new AbortController();
        void keepAwake(awake.signal);
        // Each turn's timeline is sent once its answer has been said (spec 2026-12-22, 6.1).
        const report = () => {
            const done = turn.current;
            turn.current = null;
            if (!done) return;
            done.timeline.mark('done');
            const last = getState().sessions.find((session) => session.id === getState().activeSession)?.messages.at(-1);
            const answered = last?.role === 'assistant' ? last : undefined;
            void sendTimeline(done.timeline.report({ ear: done.ear, chars: answered?.content.length ?? 0, remote: isRemote(), tool: Boolean(answered?.tools?.length) }));
        };
        const call = startCall({
            listen: async (signal) => {
                report();
                mic.restart();
                const vad = createVad({ silenceMs: 900 });
                if (!(await utterance(mic, signal, vad))) return '';
                const timeline = createTimeline();
                timeline.mark('spoke', vad.lastVoiceAt() ?? undefined);
                timeline.mark('ended');
                timeline.mark('posted');
                const result = await transcribeClip(mic.clip());
                timeline.mark('heard');
                if (result.text) turn.current = { timeline, ear: result.ear ?? null };
                if (!result.ok && result.error === 'network') throw new Error('Cereb injoignable : appel coupé.');
                if (result.text) setHeard(result.text);
                return result.text;
            },
            send: async (text) => {
                await settled();
                const before = lastMessageId();
                // Strata's sendMessage resolves once the answer is written whole: the call follows it meanwhile.
                await markVoiceTurn(text);
                sent.current = before;
                void sendMessage(text).catch(() => undefined);
            },
            follow: (signal, onText) => followWritten(lastWritten, sent.current, signal, onText, { whole: localStorage.getItem('cereb.voice.whole') === '1' }),
            stop: () => { if (getState().streaming) stopStreaming(); },
            synthesize: withDeviceVoice(synthesize, { allowed: () => deviceVoiceChoice() === true, voice: ownVoice, onMissed: () => setLate(true) }),
            // The first sound is marked when the browser plays it, not when the clip is handed over.
            play: async (piece, signal) => {
                const heardNow = () => turn.current?.timeline.mark('firstSound');
                if (!('say' in piece)) return play(piece, signal, heardNow);
                const voice = ownVoice();
                if (!voice) return;
                deviceSpeaks.current = true;
                await sayOnDevice(piece.say, voice, signal, heardNow).finally(() => { deviceSpeaks.current = false; });
            },
            mark: (name) => turn.current?.timeline.mark(name),
            bargeIn: (signal) => talkedOver(mic, signal, () => deviceSpeaks.current),
            onState: (next, detail) => {
                setState(next);
                if (next === 'ended') {
                    report();
                    awake.abort();
                    mic.close();
                    hangup.current = null;
                    if (detail) setError(detail);
                }
            },
        });
        hangup.current = call.hangup;
    };

    useEffect(() => () => hangup.current?.(), []);
    useEffect(() => { hangup.current?.(); setState(null); }, [sessionId]);

    const portalHost = typeof document !== 'undefined' ? document.getElementById('composer-dictation-slot') ?? document.body : null;
    return <>
        <button type="button" className="composer-mic" aria-label="Appel vocal avec Cereb" aria-pressed={active}
            title={active ? 'Raccrocher' : 'Appel vocal avec Cereb : il écoute, répond et parle (voix locale, par la passerelle)'}
            disabled={(streaming && !active) || opening} onClick={() => { if (active) hangup.current?.(); else void begin(); }}>
            <PhoneIcon />
        </button>
        {(state || opening) && portalHost ? createPortal(
            <aside className="dictation-feedback" aria-label="Appel vocal" data-active={active || undefined}>
                <div className="dictation-feedback__head">
                    <span className="dictation-feedback__icon"><PhoneIcon /></span>
                    <strong role="status">{opening ? 'Ouverture du micro…' : error && state === 'ended' ? 'Appel interrompu' : state ? STATE_TEXT[state] : ''}</strong>
                    <IconBtn name="x" title="Fermer" onClick={() => { hangup.current?.(); setState(null); }} />
                </div>
                {active ? <div className="voice-wave" data-speaking={state === 'speaking' || undefined} aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <span key={i} style={{ animationDelay: `${i * 100}ms` }} />)}</div> : null}
                {error ? <p className="small muted">{error}</p> : null}
                {heard ? <p className="dictation-feedback__transcript">« {heard} »</p> : null}
                <div className="dictation-feedback__actions">
                    {active ? <Btn size="sm" onClick={() => hangup.current?.()}>Raccrocher</Btn> : opening ? null : <Btn size="sm" onClick={() => void begin()}>Rappeler</Btn>}
                </div>
                {late && device === null ? (
                    <div className="dictation-feedback__actions" role="group" aria-label="Voix de secours">
                        <span className="small">La voix de Cereb tarde. Utiliser celle de cet appareil quand cela arrive ?</span>
                        <Btn size="sm" onClick={() => choose(true)}>Oui</Btn>
                        <Btn size="sm" onClick={() => choose(false)}>Non</Btn>
                    </div>
                ) : null}
                {device !== null ? (
                    <label className="xs muted" title="Une voix française installée sur cet appareil dit la phrase quand celle de Cereb tarde ; rien n'est envoyé ailleurs">
                        <input type="checkbox" checked={device} onChange={(event) => choose(event.target.checked)} />{' '}Voix de secours de cet appareil
                    </label>
                ) : null}
                <CerebMicChoice />
                <p className="xs muted dictation-feedback__provider">Voix et écoute locales ; la conversation garde chaque tour.</p>
            </aside>, portalHost) : null}
    </>;
}
