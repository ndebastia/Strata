/**
 * Cereb (patch 0063): the fallback voice of a call. The voice of an answer is made by the gateway;
 * on a slow link a piece may come late, or not at all, and the call then fell silent. The voice
 * installed on the device can say that piece instead: French only, and only a voice that lives on
 * the device, so the text goes to nobody else. Nothing is on by default: the call offers it the
 * first time it would have helped, and the answer is kept on this device.
 */

/** One piece to play: a clip of the gateway, or words for the device's own voice. */
export type Spoken = Blob | { say: string };

type VoiceLike = Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'default' | 'name'>;
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
type Synthesize<Clip> = (chunk: string, signal: AbortSignal) => Promise<Clip | null>;

const CHOICE = 'cereb.voice.device';

/** What the person answered on this device; null while never asked. */
export function deviceVoiceChoice(storage: Pick<StorageLike, 'getItem'> = localStorage): boolean | null {
    const kept = storage.getItem(CHOICE);
    return kept === null ? null : kept === '1';
}

export function chooseDeviceVoice(on: boolean, storage: StorageLike = localStorage): void {
    storage.setItem(CHOICE, on ? '1' : '0');
}

/** The device's own French voice, its default one first; null when it has none. */
export function deviceVoice<V extends VoiceLike>(voices: readonly V[]): V | null {
    const french = voices.filter((voice) => voice.localService && /^fr\b/i.test(voice.lang.replace('_', '-')));
    return french.find((voice) => voice.default) ?? french[0] ?? null;
}

/** The words of a piece without its Markdown: the gateway cleans its own text, the device reads what it is given. */
export function plainWords(text: string): string {
    return text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '').replace(/[*_`~]+/g, '').trim();
}

export interface DeviceVoiceDeps {
    allowed: () => boolean;
    voice: () => VoiceLike | null;
    /** How long a piece may take before the device says it. */
    waitMs?: number;
    /** A piece the device could have said, whether it did or not. */
    onMissed?: () => void;
}

/** The gateway's voice, replaced piece by piece by the device's when it is late or fails and the person agreed. */
export function withDeviceVoice<Clip>(ask: Synthesize<Clip>, { allowed, voice, waitMs = 2500, onMissed }: DeviceVoiceDeps): Synthesize<Clip | { say: string }> {
    return async (chunk, signal) => {
        const request = new AbortController();
        const cut = () => request.abort();
        signal.addEventListener('abort', cut, { once: true });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const asked = ask(chunk, request.signal).catch(() => null);
            const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
            const clip = await Promise.race([asked, late]);
            if (clip || signal.aborted) return clip;
            if (!voice()) return await asked;
            onMissed?.();
            if (!allowed()) return await asked;
            request.abort();
            return { say: chunk };
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', cut);
        }
    };
}

/**
 * Opens the device's voice, to call on a tap: a phone lets a page speak only from there. The list of voices
 * is asked for and not read, a browser gives it empty the first time and fills it after.
 */
export function wakeDeviceVoice(synth: Pick<SpeechSynthesis, 'speak' | 'getVoices'> = speechSynthesis,
    utter: (words: string) => SpeechSynthesisUtterance = (words) => new SpeechSynthesisUtterance(words)): void {
    synth.getVoices();
    synth.speak(utter(''));
}

/** Says a piece with the device's voice; resolves when it ends, fails or is cut. */
export function sayOnDevice(text: string, voice: VoiceLike, signal: AbortSignal, onSound: () => void = () => {},
    synth: Pick<SpeechSynthesis, 'speak' | 'cancel'> = speechSynthesis,
    utter: (words: string) => SpeechSynthesisUtterance = (words) => new SpeechSynthesisUtterance(words)): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
        const utterance = utter(plainWords(text));
        const stop = () => { synth.cancel(); resolve(); };
        const done = () => { signal.removeEventListener('abort', stop); resolve(); };
        utterance.voice = voice as SpeechSynthesisVoice;
        utterance.lang = voice.lang.replace('_', '-');
        utterance.onstart = () => onSound();
        utterance.onend = done;
        utterance.onerror = done;
        signal.addEventListener('abort', stop, { once: true });
        synth.speak(utterance);
    });
}
