import { useEffect, useState } from 'react';
import { gatewayUrl } from '../lib/cereb-remote';

/**
 * What Cereb is doing now, as its gateway says it (`/api/agent`: `cereb`, `cereb_why`, `cereb_users`),
 * for the chip above the message box and the one of the sidebar, so that every screen shows it.
 *
 * Three colours (operator, 2026-12-26): green when free, orange when other people are there, with
 * their count, red when a bench or a heavy cycle holds the engine, with which one. Never who.
 * A page that lost Cereb is orange: it is coming back.
 */
export type CerebAvailability = 'libre' | 'utilisateurs' | 'occupe' | 'maintenance' | 'absent';
export type CerebReading = { state: CerebAvailability; why: string; users: number };

const GREEN = '#54c99a';
const ORANGE = '#e0b050';
const RED = '#d97070';

export const STATE_COLOR: Record<CerebAvailability, string> = {
    libre: GREEN,
    utilisateurs: ORANGE,
    occupe: RED,
    maintenance: RED,
    absent: ORANGE,
};

const WHY_TEXT: Record<string, string> = { banc: 'banc', traitement: 'traitement lourd' };

/** The state a reading of `/api/agent` tells; no reading, or an unknown word, is a page that lost Cereb. */
export function readingOf(agent: { cereb?: unknown; cereb_why?: unknown; cereb_users?: unknown } | null | undefined): CerebReading {
    const word = agent?.cereb;
    const state: CerebAvailability = word === 'libre' || word === 'utilisateurs' || word === 'occupe' || word === 'maintenance' ? word : 'absent';
    const why = typeof agent?.cereb_why === 'string' && agent.cereb_why in WHY_TEXT ? agent.cereb_why : '';
    const users = Number.isInteger(agent?.cereb_users) && (agent?.cereb_users as number) > 0 ? (agent?.cereb_users as number) : 0;
    return { state, why, users };
}

/** The words of the chip. A count the page could not read is one person: the state itself says someone is there. */
export function stateText(reading: CerebReading): string {
    if (reading.state === 'libre') return 'Libre';
    if (reading.state === 'utilisateurs') {
        const users = Math.max(1, reading.users);
        return `${users} utilisateur${users > 1 ? 's' : ''}`;
    }
    if (reading.state === 'occupe') return reading.why ? `Occupé : ${WHY_TEXT[reading.why]}` : 'Occupé';
    return reading.state === 'maintenance' ? 'En maintenance' : 'Reconnexion…';
}

const POLL_MS = 5000;

export function CerebState({ collapsed }: { collapsed: boolean }) {
    const [reading, setReading] = useState<CerebReading | null>(null);
    useEffect(() => {
        let alive = true;
        const load = async () => {
            if (document.visibilityState === 'hidden') return;
            const agent = await fetch(gatewayUrl('/api/agent'), { cache: 'no-store' })
                .then((answer) => (answer.ok ? answer.json() : null)).catch(() => null);
            if (alive) setReading(readingOf(agent));
        };
        void load();
        const timer = window.setInterval(() => { void load(); }, POLL_MS);
        return () => { alive = false; window.clearInterval(timer); };
    }, []);
    const shown = reading ?? readingOf(null);
    return (
        <div
            role="status"
            title={`Cereb : ${stateText(shown)}`}
            style={{ visibility: reading ? undefined : 'hidden', display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : undefined, gap: 8, padding: collapsed ? 0 : '0 10px', fontSize: 12 }}
        >
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, flex: 'none', background: STATE_COLOR[shown.state] }}/>
            <span className={collapsed ? 'sr-only' : undefined}>{stateText(shown)}</span>
        </div>
    );
}
