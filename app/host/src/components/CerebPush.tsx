import { useEffect, useState } from 'react';
import { pushState, type PushState, turnPushOff, turnPushOn } from '../lib/cereb-app';

const SENT = 'Quand une réponse longue est prête ou qu’un but attend votre avis. '
    + 'Un signal sans texte passe par le service de notifications du navigateur.';
const REFUSED = ' Le navigateur n’a pas donné la permission : elle se change dans les réglages du site.';
const FAILED = ' L’activation a échoué : la passerelle ou le navigateur l’a refusée.';

/** The notifications of this device (patch 0069): state, the line that explains it, the switch's action and wait. */
export function useCerebPush() {
    const [state, setState] = useState<PushState>('absent');
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => { void pushState().then(setState); }, []);
    const toggle = async () => {
        const on = state !== 'allume';
        setBusy(true);
        const next = await (on ? turnPushOn() : turnPushOff()).catch(() => state);
        setState(next);
        setFailed(on && next === 'eteint');
        setBusy(false);
    };
    const problem = state === 'refuse' ? REFUSED : failed ? FAILED : '';
    return { state, hint: SENT + problem, toggle, busy };
}

/** Settings > General > Notify me on this device: off until a tap asks for the permission. */
export function CerebPushSetting({ on, busy, toggle }: Readonly<{ on: boolean; busy: boolean; toggle: () => Promise<void> }>) {
    return <button className="st-toggle" role="switch" aria-checked={on} aria-label="Me prévenir sur cet appareil"
        disabled={busy} onClick={() => void toggle()}/>;
}
