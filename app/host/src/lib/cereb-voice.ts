/**
 * Cereb (patch 0050): the voice of the chat, heard and spoken by the gateway (:8012).
 *
 * Strata's dictation asked the browser's speech service: absent from the desktop WebView, and a
 * cloud elsewhere. The page now records the microphone and the gateway hears the clip with the
 * stack's own model (`POST /api/voice/transcribe`, faster-whisper) and speaks an answer
 * (`POST /api/voice/speak`, piper); a voice call is the same loop as Claude's voice mode:
 * listen, send through the chat (the gateway injects the memory as for any turn), speak the
 * answer, and stop speaking as soon as the operator talks over it.
 */
// The extension lets node's own test runner load this module (tests/cereb-voice.test.mjs).
import { gatewayBase, isMobile } from './cereb-remote.ts';
import type { Spoken } from './cereb-device-voice.ts';
import type { Recognizer, RecognitionResult } from './dictation';

export const GATEWAY = gatewayBase();

export type VadEvent = 'start' | 'end' | null;
export interface Vad { feed(level: number, now: number): VadEvent; speaking(): boolean; lastVoiceAt(): number | null }

/**
 * Speech or silence from the microphone level (RMS, 0..1). The threshold follows the room: three
 * times a slow floor of the quiet levels, never under `minimum`, so a fan does not read as a voice.
 */
export function createVad({ minimum = 0.012, onsetMs = 120, silenceMs = 700 } = {}): Vad {
    let speaking = false, floor = minimum / 3, aboveSince: number | null = null, belowSince: number | null = null;
    let voiceAt: number | null = null;
    return {
        speaking: () => speaking,
        lastVoiceAt: () => voiceAt,
        feed(level, now) {
            const threshold = Math.max(minimum, floor * 3);
            if (level >= threshold) {
                voiceAt = now;
                belowSince = null;
                if (speaking) return null;
                aboveSince ??= now;
                if (now - aboveSince < onsetMs) return null;
                speaking = true;
                aboveSince = null;
                return 'start';
            }
            aboveSince = null;
            if (!speaking) {
                floor = floor * 0.95 + level * 0.05;
                return null;
            }
            belowSince ??= now;
            if (now - belowSince < silenceMs) return null;
            speaking = false;
            belowSince = null;
            return 'end';
        },
    };
}

/** The moments of one call turn, in the order they happen; the report counts from `spoke`. */
export type Mark = 'spoke' | 'ended' | 'posted' | 'heard' | 'firstToken' | 'firstSentence' | 'firstAsked' | 'firstSound' | 'done';

/** What a turn's timeline sends: durations and counts, never a word that was said. */
export interface TimelineReport { marks: Partial<Record<Mark, number>>; ear: string | null; chars: number; remote: boolean; tool: boolean }

export interface Timeline {
    mark(name: Mark, at?: number): void;
    report(extra: Omit<TimelineReport, 'marks'>): TimelineReport;
}

/**
 * Where the time of a spoken turn goes (spec 2026-12-22, 6.1): from the last spoken frame, which
 * is what the speaker feels, not from the silence the VAD waited for.
 */
export function createTimeline(now: () => number = () => performance.now()): Timeline {
    const at: Partial<Record<Mark, number>> = {};
    return {
        mark(name, when) { at[name] ??= when ?? now(); },
        report(extra) {
            const origin = at.spoke;
            const marks: Partial<Record<Mark, number>> = {};
            if (origin !== undefined) {
                for (const [name, value] of Object.entries(at) as [Mark, number][]) marks[name] = Math.round(value - origin);
            }
            return { marks, ...extra };
        },
    };
}

/** Posts a turn's timeline to the gateway (`launchers/logs/voice-timeline.jsonl`); a failure is ignored. */
export async function sendTimeline(report: TimelineReport, post: typeof fetch = fetch): Promise<void> {
    try {
        await post(`${GATEWAY}/api/voice/timeline`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
    } catch {
        // A lost measurement never disturbs the call.
    }
}

/**
 * The turn about to be sent, marked at the gateway as spoken (spec 2026-12-22, 6.3): the gateway
 * then asks for an answer made to be said. Never rejects: an unmarked turn is only a typed one.
 */
export async function markVoiceTurn(text: string, post: typeof fetch = fetch): Promise<void> {
    await post(`${GATEWAY}/api/voice/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => undefined);
}

export interface BargeIn { feed(level: number, now: number): boolean }

/**
 * The operator talking over the voice. The browser's echo canceller chops a voice said over the
 * page's own (measured 2026-12-21, webcam microphone and loudspeakers: never more than three 50 ms
 * levels in a row above 0.03), while the voice's echo leaks as lone spikes: so `count` loud levels
 * within `windowMs`, never a continuous onset.
 */
export function createBargeIn({ minimum = 0.03, count = 3, windowMs = 400 } = {}): BargeIn {
    const loud: number[] = [];
    return {
        feed(level, now) {
            while (loud.length && now - loud[0] >= windowMs) loud.shift();
            if (level >= minimum) loud.push(now);
            return loud.length >= count;
        },
    };
}

export interface Heard { ok: boolean; text: string; error?: string; ear?: string }

/** One recorded clip heard by the gateway; `error: 'network'` when it does not answer. */
export async function transcribeClip(clip: Blob, post: typeof fetch = fetch): Promise<Heard> {
    try {
        const reply = await post(`${GATEWAY}/api/voice/transcribe`, { method: 'POST', headers: { 'Content-Type': clip.type || 'audio/webm' }, body: clip });
        const body = await reply.json() as { ok?: boolean; text?: string; error?: string; ear?: string };
        if (!body.ok) return { ok: false, text: '', error: String(body.error ?? 'refus') };
        const heard: Heard = { ok: true, text: String(body.text ?? '').trim() };
        if (body.ear) heard.ear = String(body.ear);
        return heard;
    } catch {
        return { ok: false, text: '', error: 'network' };
    }
}

const REST = 'La suite est à l’écran.';

const PIECE = 280;

export interface SentenceFeed {
    /** The pieces of `text` not said yet; `final` makes the end of the text a sentence end. */
    push(text: string, final: boolean): string[];
}

function pieces(sentence: string): string[] {
    const out: string[] = [];
    let rest = sentence;
    while (rest.length > PIECE) {
        const space = rest.lastIndexOf(' ', PIECE);
        const cut = space > 0 ? space : PIECE;
        out.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out;
}

function complete(text: string, final: boolean): string[] {
    const fences = text.split('```').length - 1;
    // An open code block holds back what follows it until it closes (or the answer ends).
    const settled = fences % 2 === 1 && !final ? text.slice(0, text.lastIndexOf('```')) : text;
    const plain = settled.replace(/```[\s\S]*?(```|$)/g, '\nBloc de code.\n');
    const parts = plain.split(/(?<=[.!?…])\s+|\n+/);
    // The last part has no sentence end after it yet: it may still grow ("3." before "14").
    const whole = final ? parts : parts.slice(0, -1);
    return whole.map((s) => s.trim()).filter((s) => /\w/.test(s.replace(/[*_`#>|~-]/g, ''))).flatMap(pieces);
}

/**
 * The answer said while it is written: each call takes the whole text so far and gives the pieces
 * past those already given, by index, so a rewritten answer is never said twice. Code is named,
 * never read; past `max` characters the voice says the rest is on screen, once.
 */
export function createSentenceFeed({ max = 1200 } = {}): SentenceFeed {
    let given = 0;
    let total = 0;
    let over = false;
    return {
        push(text, final) {
            if (over) return [];
            const all = complete(text, final);
            const said: string[] = [];
            for (const piece of all.slice(given)) {
                if (total + piece.length > max) {
                    over = true;
                    said.push(REST);
                    break;
                }
                total += piece.length;
                said.push(piece);
            }
            given = Math.max(given, all.length);
            return said;
        },
    };
}

/** The last chat message as the store holds it: only what following an answer reads. */
export interface Written { id: string; role: string; content: string; streaming?: boolean; error?: unknown }

const FAILED = 'La réponse a échoué.';

/**
 * The answer to the turn sent after message `after`, given as it is written (its text, never its
 * reasoning) and once more when final; failed, or absent after `giveUpMs`, it is given as failed so
 * the call never waits on an answer that will not come. `whole` gives only the final text.
 */
export function followWritten(read: () => { last?: Written; streaming: boolean }, after: string | undefined, signal: AbortSignal,
    onText: (text: string, final: boolean) => void, { whole = false, everyMs = 100, giveUpMs = 30000 } = {}): Promise<void> {
    return new Promise((resolve) => {
        const started = Date.now();
        let seen = '';
        const timer = setInterval(() => {
            const { last, streaming } = read();
            if (!last || last.id === after || last.role !== 'assistant') {
                if (Date.now() - started > giveUpMs) { onText(FAILED, true); done(); }
                return;
            }
            if (last.streaming || streaming) {
                if (!whole && last.content !== seen) { seen = last.content; onText(seen, false); }
                return;
            }
            // The feed has said part of `seen`: the failure is said after it, never in its place.
            onText(last.error || !last.content.trim() ? (seen ? `${seen}\n\n${FAILED}` : FAILED) : last.content, true);
            done();
        }, everyMs);
        const done = () => { clearInterval(timer); signal.removeEventListener('abort', done); resolve(); };
        signal.addEventListener('abort', done);
    });
}

export interface SpeechDeps {
    synthesize(chunk: string, signal: AbortSignal): Promise<Spoken | null>;
    play(clip: Spoken, signal: AbortSignal): Promise<void>;
    onFirstAsked?(): void;
    onFirstSound?(): void;
}

export interface SpeechQueue { add(chunk: string): void; close(): void; done: Promise<void> }

/**
 * Pieces said in order, the next one synthesized while the current one plays (or at once when the
 * queue is idle). An abort cancels the clips being made and plays nothing more.
 */
export function createSpeechQueue(deps: SpeechDeps, signal: AbortSignal): SpeechQueue {
    const items: { chunk: string; clip?: Promise<Spoken | null> }[] = [];
    let next = 0;
    let closed = false;
    let asked = false;
    let sounded = false;
    let wake: (() => void) | null = null;
    const cut = new Promise<null>((resolve) => {
        if (signal.aborted) resolve(null);
        signal.addEventListener('abort', () => { resolve(null); wake?.(); }, { once: true });
    });
    const ask = (index: number) => {
        const item = items[index];
        if (!item || item.clip || signal.aborted) return;
        if (!asked) { asked = true; deps.onFirstAsked?.(); }
        item.clip = deps.synthesize(item.chunk, signal).catch(() => null);
    };
    const done = (async () => {
        while (!signal.aborted) {
            if (next >= items.length) {
                if (closed) return;
                await new Promise<void>((resolve) => { wake = resolve; });
                wake = null;
                continue;
            }
            ask(next);
            const clip = await Promise.race([items[next].clip ?? cut, cut]);
            if (signal.aborted) return;
            next += 1;
            if (!clip) continue;
            ask(next);
            if (!sounded) { sounded = true; deps.onFirstSound?.(); }
            await deps.play(clip, signal).catch(() => {});
        }
    })();
    return {
        add(chunk) {
            if (closed || signal.aborted) return;
            items.push({ chunk });
            // The piece right after the one playing (or the first of an idle queue) is made now.
            if (items.length - 1 === next) ask(next);
            wake?.();
        },
        close() { closed = true; wake?.(); },
        done,
    };
}

/** The microphone, open: its level now, and the clip recorded since `restart`. */
export interface Mic { level(): number; restart(): void; clip(): Blob; close(): void }

type MediaLike = Pick<MediaDevices, 'enumerateDevices' | 'getUserMedia'>;
type DeviceLike = Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'groupId'>;

// Small and never shown: the camera is opened only for its microphone to hear.
const SMALL = { width: 160, height: 120, frameRate: 5 };

// Chrome's stand-ins for whichever device the system prefers: they carry that device's group, so
// they would read as a webcam microphone of their own.
const ALIASES = new Set(['default', 'communications']);

/**
 * The microphone to hear by (operator, 2026-12-20): the one chosen on this device while it is
 * plugged in, else the microphone of a webcam (same `groupId` as a camera), else null for the
 * browser's default. A headset is heard only when chosen: the webcam is the automatic choice.
 */
export function pickMic(devices: readonly DeviceLike[], chosen: string | null): string | null {
    const mics = devices.filter((device) => device.kind === 'audioinput' && !ALIASES.has(device.deviceId));
    if (chosen && mics.some((device) => device.deviceId === chosen)) return chosen;
    const cameras = new Set(devices.filter((device) => device.kind === 'videoinput' && device.groupId).map((device) => device.groupId));
    return mics.find((device) => device.groupId && cameras.has(device.groupId))?.deviceId ?? null;
}

const CLEAN = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/**
 * Opens the default microphone first (the devices are named only once one is allowed), then the
 * picked one in its place; the default stays when it is the pick or the pick will not open. A
 * phone keeps its own microphone and is never asked to list its devices.
 */
export async function openAudio(media: MediaLike, chosen: string | null, mobile: boolean): Promise<MediaStream> {
    const first = await media.getUserMedia({ audio: CLEAN });
    if (mobile) return first;
    let pick: string | null;
    try {
        pick = pickMic(await media.enumerateDevices(), chosen);
    } catch {
        return first;
    }
    if (!pick || pick === first.getAudioTracks()[0]?.getSettings().deviceId) return first;
    try {
        const picked = await media.getUserMedia({ audio: { ...CLEAN, deviceId: { exact: pick } } });
        for (const track of first.getTracks()) track.stop();
        return picked;
    } catch {
        return first;
    }
}

const MIC_KEY = 'cereb.mic';
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The microphone chosen on this device (each origin keeps its own), null for automatic. */
export function chosenMic(storage: StorageLike = localStorage): string | null {
    try {
        return storage.getItem(MIC_KEY);
    } catch {
        return null;
    }
}

/** Keeps the choice for the next opening of the microphone; null goes back to automatic. */
export function chooseMic(id: string | null, storage: StorageLike = localStorage): void {
    try {
        if (id) storage.setItem(MIC_KEY, id);
        else storage.removeItem(MIC_KEY);
    } catch {
        // A storage the page may not use leaves the automatic choice.
    }
}

/**
 * The camera of the device the microphone belongs to, opened small and never shown: a webcam
 * microphone can send pure silence while its camera sleeps (OBSBOT Tiny SE, measured 2026-12-20:
 * RMS 0 for 4 s alone, live at once with the camera open). Same `groupId` = same physical device,
 * so a laptop microphone never wakes an unrelated camera. Null when there is none or it will not open.
 */
export async function wakeCamera(audio: Pick<MediaStream, 'getAudioTracks'>, media: MediaLike, ask = false): Promise<MediaStream | null> {
    const groupId = audio.getAudioTracks()[0]?.getSettings().groupId;
    if (!groupId) return null;
    let given: MediaStream | null = null;
    try {
        let devices = await media.enumerateDevices();
        // A camera never allowed is listed without deviceId or groupId (Chrome, seen on the poste
        // 2026-12-20): asked for once, the browser then names it and its group.
        if (ask && devices.some((device) => device.kind === 'videoinput' && !device.groupId)) {
            given = await media.getUserMedia({ video: SMALL });
            devices = await media.enumerateDevices();
        }
        const camera = devices.find((device) => device.kind === 'videoinput' && device.groupId === groupId);
        if (camera && given?.getVideoTracks()[0]?.getSettings().deviceId === camera.deviceId) return given;
        for (const track of given?.getTracks() ?? []) track.stop();
        if (!camera) return null;
        return await media.getUserMedia({ video: { deviceId: { exact: camera.deviceId }, ...SMALL } });
    } catch {
        for (const track of given?.getTracks() ?? []) track.stop();
        return null;
    }
}

/**
 * Wakes the camera of the microphone's webcam: at once when the camera is already allowed, else
 * only when the microphone stays in digital silence (a real microphone is never exactly zero),
 * so a headset or a laptop microphone never brings a camera prompt. Waits for the woken one.
 */
export async function wakeForMic(audio: Pick<MediaStream, 'getAudioTracks'>, media: MediaLike, level: () => number, wait: (ms: number) => Promise<void>): Promise<MediaStream | null> {
    let camera = await wakeCamera(audio, media);
    if (!camera && !(await untilLive(level, wait, 400))) camera = await wakeCamera(audio, media, true);
    if (camera) await untilLive(level, wait);
    return camera;
}

/**
 * Waits until the microphone leaves digital silence: a woken camera takes about two seconds to
 * feed its microphone, and words said meanwhile are lost (measured 2026-12-20, the first 1.5 s of
 * a sentence). A real microphone is never exactly zero, so the first nonzero level means it hears;
 * past the bound the microphone is used as it is. True when it went live.
 */
export async function untilLive(level: () => number, wait: (ms: number) => Promise<void>, budgetMs = 4000, stepMs = 50): Promise<boolean> {
    for (let waited = 0; waited < budgetMs; waited += stepMs) {
        if (level() > 0) return true;
        await wait(stepMs);
    }
    return level() > 0;
}

export async function openMic(): Promise<Mic> {
    const stream = await openAudio(navigator.mediaDevices, chosenMic(), isMobile());
    const context = new AudioContext();
    // Made after the permission, iPhone's context can start suspended: the level would stay at zero.
    if (context.state !== 'running') void context.resume().catch(() => undefined);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const level = () => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        return Math.sqrt(sum / samples.length);
    };
    // A phone's front camera can share its microphone's group: never asked for (operator, 2026-12-20).
    const camera = isMobile() ? null : await wakeForMic(stream, navigator.mediaDevices, level, (ms) => new Promise((done) => window.setTimeout(done, ms)));
    const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    let chunks: Blob[] = [];
    let recorder: MediaRecorder | null = null;
    const restart = () => {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        chunks = [];
        const next = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        next.ondataavailable = (event) => { if (event.data.size && recorder === next) chunks.push(event.data); };
        recorder = next;
        next.start(250);
    };
    restart();
    return {
        level,
        restart,
        clip: () => new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }),
        close() {
            if (recorder && recorder.state !== 'inactive') recorder.stop();
            recorder = null;
            for (const track of stream.getTracks()) track.stop();
            for (const track of camera?.getTracks() ?? []) track.stop();
            void context.close();
        },
    };
}

/** A browser's refusal as the dictation's own error codes (`dictationError`). */
export function micError(error: unknown): string {
    const name = (error as { name?: string } | null)?.name ?? '';
    return name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : name === 'NotFoundError' || name === 'NotReadableError' ? 'audio-capture' : 'start-failed';
}

export interface RecognizerDeps {
    open: () => Promise<Mic>;
    hear: (clip: Blob) => Promise<Heard>;
    every: (fn: () => void, ms: number) => unknown;
    cancel: (id: unknown) => void;
    now: () => number;
}

const browserDeps = (): RecognizerDeps => ({
    open: openMic,
    hear: (clip) => transcribeClip(clip),
    every: (fn, ms) => window.setInterval(fn, ms),
    cancel: (id) => window.clearInterval(id as number),
    now: () => performance.now(),
});

/**
 * The dictation's recognizer, heard by the gateway. Each pause sends the whole clip so far, so the
 * text is ready when the dictation stops after its silence (it gives a recognizer 2 s to finish);
 * a stop in the middle of a sentence hears the clip once more.
 */
export class GatewayRecognizer implements Recognizer {
    continuous = true;
    interimResults = true;
    lang = 'fr-FR';
    onstart: (() => void) | null = null;
    onspeechstart: (() => void) | null = null;
    onspeechend: (() => void) | null = null;
    onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    private mic: Mic | null = null;
    private timer: unknown = null;
    private readonly vad = createVad();
    private pending: Promise<void> = Promise.resolve();
    private unheard = false;
    private stopped = false;
    private ended = false;
    private readonly deps: RecognizerDeps;

    constructor(deps?: Partial<RecognizerDeps>) {
        this.deps = { ...browserDeps(), ...deps };
    }

    start(): void {
        void this.open();
    }

    private async open(): Promise<void> {
        try {
            this.mic = await this.deps.open();
        } catch (error) {
            this.onerror?.({ error: micError(error) });
            this.finish();
            return;
        }
        if (this.stopped) {
            this.finish();
            return;
        }
        this.onstart?.();
        this.timer = this.deps.every(() => this.tick(), 50);
    }

    private tick(): void {
        if (!this.mic) return;
        const event = this.vad.feed(this.mic.level(), this.deps.now());
        if (event === 'start') {
            this.unheard = true;
            this.onspeechstart?.();
        } else if (event === 'end') {
            this.onspeechend?.();
            this.hear();
        }
    }

    private hear(): void {
        if (!this.mic) return;
        this.unheard = false;
        const clip = this.mic.clip();
        this.pending = this.pending.then(() => this.deps.hear(clip)).then((heard) => {
            if (this.ended) return;
            if (!heard.ok) {
                if (heard.error === 'network') this.onerror?.({ error: 'network' });
                return;
            }
            if (heard.text) this.onresult?.({ results: [{ isFinal: true, 0: { transcript: heard.text } }] });
        });
    }

    stop(): void {
        if (this.stopped) return;
        this.stopped = true;
        if (this.timer !== null) this.deps.cancel(this.timer);
        if (this.unheard) this.hear();
        void this.pending.then(() => this.finish());
    }

    abort(): void {
        this.stopped = true;
        if (this.timer !== null) this.deps.cancel(this.timer);
        this.finish();
    }

    private finish(): void {
        if (this.ended) return;
        this.ended = true;
        this.mic?.close();
        this.mic = null;
        this.onend?.();
    }
}

export type CallState = 'listening' | 'thinking' | 'speaking' | 'ended';

export interface CallDeps {
    /** One utterance of the operator, heard; '' when it held no word. */
    listen: (signal: AbortSignal) => Promise<string>;
    /** The utterance sent as a chat turn (through the gateway, like a typed one). */
    send: (text: string) => Promise<void>;
    /** The answer of that turn as it is written; resolves once it is final. */
    follow: (signal: AbortSignal, onText: (text: string, final: boolean) => void) => Promise<void>;
    synthesize: SpeechDeps['synthesize'];
    play: SpeechDeps['play'];
    /** Resolves when the operator starts talking over the voice. */
    bargeIn: (signal: AbortSignal) => Promise<void>;
    /** Stops the answer still being written, when the operator cut it. */
    stop?: () => void;
    onState: (state: CallState, detail?: string) => void;
    mark?: (name: Mark) => void;
}

/**
 * A voice call: listen, send, say the answer while it is written, until hung up. The operator's
 * voice cuts the answer from its first sound on.
 */
export function startCall(deps: CallDeps): { hangup: () => void; done: Promise<void> } {
    const call = new AbortController();
    const mark = (name: Mark) => deps.mark?.(name);
    const loop = async () => {
        while (!call.signal.aborted) {
            deps.onState('listening');
            const text = (await deps.listen(call.signal)).trim();
            if (call.signal.aborted) break;
            if (!text) continue;
            deps.onState('thinking', text);
            await deps.send(text);
            if (call.signal.aborted) break;
            const talk = new AbortController();
            const hungUp = () => talk.abort();
            call.signal.addEventListener('abort', hungUp);
            const queue = createSpeechQueue({
                synthesize: deps.synthesize,
                play: deps.play,
                onFirstAsked: () => mark('firstAsked'),
                onFirstSound: () => {
                    deps.onState('speaking');
                    void deps.bargeIn(talk.signal).then(() => {
                        // Resolved by the operator's voice, not by the end of the answer or a hang-up.
                        if (!talk.signal.aborted) deps.stop?.();
                        talk.abort();
                    });
                },
            }, talk.signal);
            const feed = createSentenceFeed();
            let written = false;
            let spoken = false;
            await deps.follow(talk.signal, (answer, final) => {
                if (!written && answer.trim()) { written = true; mark('firstToken'); }
                for (const piece of feed.push(answer, final)) {
                    if (!spoken) { spoken = true; mark('firstSentence'); }
                    queue.add(piece);
                }
            });
            queue.close();
            await queue.done;
            call.signal.removeEventListener('abort', hungUp);
            talk.abort();
        }
    };
    let failure: string | undefined;
    const done = loop()
        .catch((error: unknown) => { failure = error instanceof Error ? error.message : String(error); })
        .finally(() => { call.abort(); deps.onState('ended', failure); });
    return { hangup: () => call.abort(), done };
}
