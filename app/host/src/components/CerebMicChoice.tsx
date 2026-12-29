import { useEffect, useState } from 'react';
import { isMobile } from '../lib/cereb-remote';
import { chooseMic, chosenMic } from '../lib/cereb-voice';

const ALIASES = new Set(['default', 'communications']);

/**
 * The microphone the dictation and the call open on this device (operator, 2026-12-20): a headset
 * when it is chosen here, else the webcam's (pickMic). Kept per device and applied at the next
 * opening; a phone keeps its own microphone, so it is offered nothing.
 */
export function CerebMicChoice() {
    const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
    const [chosen, setChosen] = useState<string | null>(() => chosenMic());
    useEffect(() => {
        const media = navigator.mediaDevices;
        if (isMobile() || !media) return undefined;
        const list = () => {
            media.enumerateDevices()
                .then((all) => setMics(all.filter((device) => device.kind === 'audioinput' && device.deviceId && !ALIASES.has(device.deviceId))))
                .catch(() => setMics([]));
        };
        list();
        media.addEventListener('devicechange', list);
        return () => media.removeEventListener('devicechange', list);
    }, []);
    if (isMobile()) return null;
    const value = chosen && mics.some((mic) => mic.deviceId === chosen) ? chosen : '';
    return (
        <label className="xs muted cereb-mic-choice" title="S'applique à la prochaine ouverture du micro">
            Micro{' '}
            <select value={value} onChange={(event) => { const id = event.target.value || null; chooseMic(id); setChosen(id); }}>
                <option value="">Automatique (webcam d'abord)</option>
                {mics.map((mic, index) => <option key={mic.deviceId} value={mic.deviceId}>{mic.label || `Micro ${index + 1}`}</option>)}
            </select>
        </label>
    );
}
