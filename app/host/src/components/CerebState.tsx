import { useEffect, useState } from 'react';
import { gatewayUrl } from '../lib/cereb-remote';

/**
 * What becomes of a message sent now, as Cereb's gateway says it (`/api/agent`: `cereb`, `cereb_why`,
 * `cereb_turns`, `cereb_users`), for the chip above the message box and the one of the sidebar.
 *
 * Patch 0095, from what the engine does (`launchers/gateway/availability.py`): green when nothing is being
 * answered, orange when an answer is under way and a place is left, red when every place is taken or when a
 * bench or a heavy cycle holds the engine. The other people with a page open are counted beside the word and
 * never change it. Never who. A page that lost Cereb, or an engine that loads, is orange: it is coming back.
 */
export type CerebAvailability = 'libre' | 'partage' | 'occupe' | 'chargement' | 'maintenance' | 'absent';
export type CerebReading = { state: CerebAvailability; why: string; turns: number; users: number };

const GREEN = '#54c99a';
const ORANGE = '#e0b050';
const RED = '#d97070';

export const STATE_COLOR: Record<CerebAvailability, string> = {
    libre: GREEN,
    partage: ORANGE,
    occupe: RED,
    chargement: ORANGE,
    maintenance: RED,
    absent: ORANGE,
};

const WHY_TEXT: Record<string, string> = { banc: 'banc', traitement: 'traitement lourd' };
const KNOWN: readonly unknown[] = ['libre', 'partage', 'occupe', 'chargement', 'maintenance'];
/** A count above zero, or none: what is not a whole number is not shown as it came. */
const count = (value: unknown): number => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : 0);
const answers = (turns: number): string => { const n = Math.max(1, turns); return `${n} réponse${n > 1 ? 's' : ''} en cours`; };

/** The state a reading of `/api/agent` tells; no reading, or an unknown word, is a page that lost Cereb. */
export function readingOf(agent: { cereb?: unknown; cereb_why?: unknown; cereb_turns?: unknown; cereb_users?: unknown } | null | undefined): CerebReading {
    const state = KNOWN.includes(agent?.cereb) ? agent?.cereb as CerebAvailability : 'absent';
    const why = typeof agent?.cereb_why === 'string' && agent.cereb_why in WHY_TEXT ? agent.cereb_why : '';
    return { state, why, turns: count(agent?.cereb_turns), users: count(agent?.cereb_users) };
}

/** The words of the chip: the state, then how many other people have a page open. */
export function stateText(reading: CerebReading): string {
    const others = reading.users ? ` · ${reading.users} en ligne` : '';
    if (reading.state === 'libre') return `Libre${others}`;
    if (reading.state === 'partage') return `${answers(reading.turns)}${others}`;
    if (reading.state === 'occupe') return `Occupé : ${reading.why ? WHY_TEXT[reading.why] : answers(reading.turns)}${others}`;
    if (reading.state === 'chargement') return 'Démarrage…';
    return reading.state === 'maintenance' ? 'En maintenance' : 'Reconnexion…';
}

/** What the state means for a message sent now, under the pointer. */
export function stateHint(reading: CerebReading): string {
    if (reading.state === 'libre') return 'Un message part tout de suite.';
    if (reading.state === 'partage') return 'Une place reste : un message part tout de suite, à vitesse partagée.';
    if (reading.state === 'chargement') return 'Le moteur charge son modèle.';
    if (reading.state === 'maintenance') return 'Le moteur ne répond pas.';
    if (reading.state === 'absent') return 'La page a perdu Cereb et le cherche.';
    if (reading.why === 'banc') return 'Un message passe devant le banc.';
    if (reading.why === 'traitement') return 'Un message peut attendre la fin du traitement.';
    return 'Toutes les places sont prises : un message attend la fin d’une réponse.';
}

const POLL_MS = 5000;

/** Patch 0118: `answering` is this page's own answer; its start and its end are read at once, not at the next poll. */
export function CerebState({ collapsed, answering }: { collapsed: boolean; answering: boolean }) {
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
    }, [answering]);
    const shown = reading ?? readingOf(null);
    return (
        <div
            role="status"
            title={stateHint(shown)}
            style={{ visibility: reading ? undefined : 'hidden', display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : undefined, gap: 8, padding: collapsed ? 0 : '0 10px', fontSize: 12 }}
        >
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, flex: 'none', background: STATE_COLOR[shown.state] }}/>
            <span className={collapsed ? 'sr-only' : undefined}>{stateText(shown)}</span>
        </div>
    );
}
