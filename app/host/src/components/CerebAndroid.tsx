import { useEffect, useState } from 'react';
import { ANDROID_APP, offersAndroidApp } from '../lib/cereb-app';

export const ANDROID_HINT = 'La première fois, Android demandera d’autoriser l’installation depuis le navigateur. '
    + 'C’est la même page, sans barre d’adresse, et « Me prévenir » peut vous avertir quand une réponse est prête.';

/** Whether this device is offered the Android app (patch 0069): false until the gateway has said it has the file. */
export function useAndroidApp(): boolean {
    const [offered, setOffered] = useState(false);
    useEffect(() => { void offersAndroidApp().then(setOffered); }, []);
    return offered;
}

/** Settings > General > Android app: the gateway's file, downloaded with the page's own session. */
export function CerebAndroidLink() {
    return <a className="st-btn st-btn--secondary st-btn--sm" href={ANDROID_APP} download="cereb.apk">
        Installer l’application Android
    </a>;
}
