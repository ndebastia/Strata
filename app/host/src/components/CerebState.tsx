import { useEffect, useState } from 'react';
import { gatewayUrl } from '../lib/cereb-remote';

/**
 * Whether Cereb can answer now, as its gateway says it (`/api/agent`, field `cereb`), for the chip
 * above the message box and the one of the sidebar, so that every screen shows it.
 */
export type CerebAvailability = 'libre' | 'occupe' | 'essais' | 'maintenance' | 'absent';

export const STATE_TEXT: Record<CerebAvailability, string> = {
    libre: 'Libre',
    occupe: 'Occupé, réponse dans un instant',
    essais: 'Disponible, des essais tournent',
    maintenance: 'En maintenance',
    absent: 'Reconnexion…',
};
export const STATE_COLOR: Record<CerebAvailability, string> = {
    libre: '#54c99a',
    occupe: '#e0b050',
    essais: '#54c99a',
    maintenance: '#d97070',
    absent: '#7d8698',
};

/** The state a reading of `/api/agent` tells; no reading, or an unknown word, is a page that lost Cereb. */
export function availabilityOf(agent: { cereb?: unknown } | null | undefined): CerebAvailability {
    const word = agent?.cereb;
    return word === 'libre' || word === 'occupe' || word === 'essais' || word === 'maintenance' ? word : 'absent';
}

const POLL_MS = 5000;

export function CerebState({ collapsed }: { collapsed: boolean }) {
    const [state, setState] = useState<CerebAvailability | null>(null);
    useEffect(() => {
        let alive = true;
        const load = async () => {
            if (document.visibilityState === 'hidden') return;
            const agent = await fetch(gatewayUrl('/api/agent'), { cache: 'no-store' })
                .then((answer) => (answer.ok ? answer.json() : null)).catch(() => null);
            if (alive) setState(availabilityOf(agent));
        };
        void load();
        const timer = window.setInterval(() => { void load(); }, POLL_MS);
        return () => { alive = false; window.clearInterval(timer); };
    }, []);
    const shown = state ?? 'absent';
    return (
        <div
            role="status"
            title={`Cereb : ${STATE_TEXT[shown]}`}
            style={{ visibility: state ? undefined : 'hidden', display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : undefined, gap: 8, padding: collapsed ? 0 : '0 10px', fontSize: 12 }}
        >
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, flex: 'none', background: STATE_COLOR[shown] }}/>
            <span className={collapsed ? 'sr-only' : undefined}>{STATE_TEXT[shown]}</span>
        </div>
    );
}
