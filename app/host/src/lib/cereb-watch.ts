/**
 * Cereb (patch 0004): the status line and the points to watch at the top of the Cereb screen.
 *
 * Pure reading of what the gateway already serves (`/api/state`, `/api/safety`, `/api/goals`):
 * nothing is measured here. The line names the first problem in plain words, so the operator
 * knows in five seconds whether all is well (docs/superpowers/specs/2026-12-20-ecran-cereb-design.md).
 */

export type Json = Record<string, unknown>;
export type Tone = 'ok' | 'warn' | 'danger';
export type WatchTarget = 'safety' | 'planning' | 'memory';
export interface StackStatus { tone: Tone; text: string; details: string[] }
export interface WatchItem { key: string; text: string; target: WatchTarget }

const asObj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;

function pending(safety: Json | null): number {
    return Array.isArray(safety?.pending) ? safety.pending.length : 0;
}

function refusals(n: number): string {
    return `${n} refus de sûreté en attente`;
}

/** The words of a check the health pass holds in outage (`state.health.down`), as the operator reads them. */
function outageText(row: Json): string {
    const check = String(row.check ?? '');
    const detail = String(row.detail ?? '');
    const disk = /^disque:(\w:)$/.exec(check);
    if (disk) {
        const written = /^(\d+) Go/.exec(detail);
        return `disque ${disk[1]} au-delà de son budget d'écritures${written ? ` (${written[1]} Go en 24 h)` : ''}`;
    }
    return `${check.replace(':', ' ')} en panne${detail ? ` (${detail})` : ''}`;
}

/** The outages the health pass recorded: one sentence, the oldest first. */
function outages(state: Json | null): string {
    const down = asObj(state?.health).down;
    const rows = Array.isArray(down) ? down.map(asObj).filter(row => row.check) : [];
    if (!rows.length) return '';
    return rows.length === 1 ? outageText(rows[0]) : `${rows.length} pannes : ${rows.map(outageText).join(' ; ')}`;
}

/** The headline of the screen: the first problem met (gateway, engine, refusals, embeddings, a recorded outage), else "tout va bien". */
export function stackStatus(state: Json | null, safety: Json | null, goals: Json | null): StackStatus {
    const memory = asObj(state?.memory);
    const details: string[] = [];
    if (goals) details.push(plural(count(goals.open), 'but actif', 'buts actifs'));
    if (state) details.push(plural(count(memory.experience), 'expérience', 'expériences'));
    if (asObj(asObj(asObj(state?.senses).vision).publisher).on === true) details.push('caméra ouverte');
    const waiting = pending(safety);
    if (!state) return { tone: 'danger', text: 'passerelle injoignable', details };
    if (asObj(state.mode).gateway === false) return { tone: 'danger', text: 'passerelle hors service', details };
    if (asObj(state.engine).ready !== true) return { tone: 'warn', text: 'moteur muet', details };
    if (waiting) return { tone: 'warn', text: refusals(waiting), details };
    if (memory.embed_online === false) return { tone: 'warn', text: 'embeddings hors service : recherche lexicale', details };
    const down = outages(state);
    if (down) return { tone: 'warn', text: down, details };
    return { tone: 'ok', text: 'tout va bien', details };
}

/**
 * How long an embedding error stays a point to watch. The gateway keeps the last error and a
 * count that never falls; an outage repeats at every retry of its breaker (30 s), so an error
 * older than this one is history, not an outage.
 */
const EMBED_ERROR_FRESH_S = 600;
/** The same once the embeddings answer again: past two retries, the error is over and nothing is left to do. */
const EMBED_ERROR_OVER_S = 120;

/** What waits for the operator, each with the place that settles it; empty when nothing does. */
export function watchItems(state: Json | null, safety: Json | null, goals: Json | null, now: number = Date.now() / 1000): WatchItem[] {
    const items: WatchItem[] = [];
    const waiting = pending(safety);
    if (safety && safety.ok === false && !safety.unreachable) {
        items.push({ key: 'safety-journal', text: 'journal de sûreté illisible', target: 'safety' });
    } else if (waiting) {
        items.push({ key: 'safety', text: refusals(waiting), target: 'safety' });
    }
    const forOperator = count(goals?.for_operator);
    if (forOperator) {
        items.push({ key: 'planning', text: plural(forOperator, 'but attend votre décision', 'buts attendent votre décision'), target: 'planning' });
    }
    const errors = asObj(asObj(state?.memory).semantic_error);
    if (count(errors.count) && now - count(errors.when) < (asObj(state?.memory).embed_online === true ? EMBED_ERROR_OVER_S : EMBED_ERROR_FRESH_S)) {
        items.push({ key: 'memory', text: `${plural(count(errors.count), "erreur d'embedding", "erreurs d'embedding")} : ${String(errors.message ?? '')}`, target: 'memory' });
    }
    return items;
}
