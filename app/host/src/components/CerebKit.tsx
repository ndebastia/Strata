import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Bar, Btn, Metric, Pill } from './ui';
import { gatewayBase } from '../lib/cereb-remote';


/**
 * Cereb (patch 0004): what the Cereb screen and Settings > Cereb share: reads and posts to the
 * gateway (:8012), value formatting, the screen's status palette and its small cards.
 */
export const BASE = gatewayBase();

export type Json = Record<string, unknown>;

export const asObj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
export const asArr = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
export const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
export const txt = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
export const fixed = (value: number | null, digits = 1): string =>
    value === null ? '—' : value.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const clock = (seconds: number | null): string => {
    if (seconds === null) return '—';
    if (seconds < 90) return `${Math.round(seconds)} s`;
    if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
    return `${(seconds / 3600).toFixed(1).replace('.', ',')} h`;
};

export async function getJson(path: string): Promise<Json> {
    const response = await fetch(BASE + path, { cache: 'no-store' });
    return (await response.json()) as Json;
}

/** One retry: the screen opens a dozen gateway reads at once and a refused connection emptied a tile until the next poll (2026-12-15). */
export async function getJsonRetry(path: string): Promise<Json> {
    try {
        return await getJson(path);
    } catch {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        return getJson(path);
    }
}

/** A route of the screen's own host (:8791): the Strata app already owns this data. */
export async function getHost(path: string): Promise<Json> {
    const response = await fetch(path, { cache: 'no-store' });
    return (await response.json()) as Json;
}

export async function postJson(path: string, body: Json = {}): Promise<Json> {
    const response = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    return (await response.json()) as Json;
}

export const card: CSSProperties = {
    border: '1px solid var(--st-line, rgba(127,127,127,0.25))',
    background: 'var(--st-surface, rgba(127,127,127,0.04))',
    borderRadius: 12,
    padding: '10px 12px',
    minWidth: 0,
};
export const dim: CSSProperties = { fontSize: 13, opacity: 0.72 };
export const mono: CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' };

/** The kit's pill tones, from the screen's one status palette. */
export type PillTone = 'plain' | 'accent' | 'ok' | 'info' | 'warn' | 'danger';
export function pillTone(color: string): PillTone {
    if (color.startsWith('#54c99a')) return 'ok';
    if (color.startsWith('#a18cff')) return 'accent';
    if (color.startsWith('#e8a94c')) return 'warn';
    if (color.startsWith('#ff8a8a')) return 'danger';
    if (color.startsWith('#6aa6ff') || color.startsWith('#8b9cf7')) return 'info';
    return 'plain';
}
/** `Bar` takes a tone name, not a colour. */
export function barTone(color: string): 'accent' | 'ok' | 'info' | 'warn' | 'danger' {
    const tone = pillTone(color);
    return tone === 'plain' ? 'accent' : tone;
}
/** A status colour from the screen's palette, as the kit's readable text token. */
export function textTone(color: string): string {
    const tone = pillTone(color);
    if (tone === 'ok') return 'var(--st-ok-text)';
    if (tone === 'accent') return 'var(--st-accent-text)';
    if (tone === 'warn') return 'var(--st-warn-text)';
    if (tone === 'danger') return 'var(--st-danger-text)';
    if (tone === 'info') return 'var(--st-info-text)';
    return 'var(--st-ink-muted)';
}

export function Chip({ label, value, tone = '', tip }: { label: string; value: string; tone?: string; tip?: string }) {
    return (
        <span title={tip} style={{ display: 'inline-flex' }}>
            <Pill tone={pillTone(tone)} dot>
                <span style={{ opacity: 0.75 }}>{label}</span>
                <strong style={{ marginLeft: 6 }}>{value}</strong>
            </Pill>
        </span>
    );
}

/** Last path segment: a model or a database is named by its file, not by its absolute path. */
export function baseName(value: unknown): string {
    const text = txt(value);
    return text.split(/[\\/]/).pop() || text;
}

/** A KPI tile: the kit's own metric card, so every number reads the same size here and on Monitor. */
export function Tile({ label, value, unit, sub, chart, tone, title }: { label: string; value: string; unit?: string; sub?: ReactNode; chart?: ReactNode; tone?: string; title?: string }) {
    // The unit rides inside the value: the kit translates its `unit` prop, and "Go"
    // (gigabytes) collided with the English verb "Go" -> "Aller" (seen 2026-12-13).
    return (
        <div title={title}>
            <Metric
                label={label}
                value={<span style={tone ? { color: textTone(tone) } : undefined}>{value}{unit ? <span className="st-metric__unit">{unit}</span> : null}</span>}
                sub={sub}
                spark={chart}
            />
        </div>
    );
}

export function MiniBar({ value, maximum = 1, tone = 'var(--st-accent)' }: { value: number; maximum?: number; tone?: string }) {
    const pct = Math.max(0, Math.min(100, (value / (maximum || 1)) * 100));
    return <Bar size="sm" value={pct} tone={barTone(tone)} label="progression" />;
}

export function ActionButton({ label, tip, busy, onClick, tone }: { label: string; tip: string; busy: boolean; onClick: () => void; tone?: string }) {
    return (
        <Btn size="sm" variant={tone === '#ff8a8a' ? 'danger' : 'secondary'} disabled={busy} title={tip} onClick={onClick}>{label}</Btn>
    );
}

/** The time of day, dated when it is not today: a journal spans days, and yesterday's 18:38 read as today. */
export function timeOfDay(seconds: unknown): string {
    const value = num(seconds);
    if (!value) return '—';
    const at = new Date(value * 1000);
    const today = at.toDateString() === new Date().toDateString();
    return today ? at.toLocaleTimeString('fr-FR') : at.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** The judge writes ASCII (AGENTS 5): its verdict shown with its accent. */
export function verdictText(verdict: string): string {
    return verdict === "garder a l'essai" ? "garder à l'essai" : verdict;
}

/** The same verdict as a kit pill tone (`Pill` owns the tint and the contrast). */
export function verdictPill(verdict: string): PillTone {
    if (verdict === 'mieux') return 'ok';
    if (verdict === 'moins bien') return 'danger';
    if (verdict === 'mixte') return 'warn';
    if (verdict === 'premiere mesure') return 'info';
    return 'plain';
}
/** Below this many items an instrument is a smoke reading, not a rate. */
export const THIN_N = 10;
/** The hardware question has no mean: its series follows seconds per success. */
export const HARDWARE_SERIES = 'telemetry:s_per_success';

export function readingText(row: Json): string {
    const value = num(row.value);
    if (value === null) return 'non mesuré';
    if (row.unit === 'taux') return `${Math.round(value * 100)} %`;
    return `${fixed(value, value < 10 ? 2 : 1)} ${txt(row.unit)}`;
}

/** The one headline of a question, the same on the Overview and on its card. */
export function questionHeadline(answer: Json): string {
    const value = num(answer.value);
    if (value !== null) return `${Math.round(value * 100)} %`;
    const measured = asArr<Json>(answer.instruments).filter((row) => num(row.value) !== null);
    if (txt(answer.key) === 'materiel' && measured.length) return readingText(measured.find((row) => row.key === HARDWARE_SERIES) ?? measured[0]);
    return 'n/m';
}

/** Instruments measured on fewer than THIN_N items: they weigh as much as a full bench in the unweighted mean. */
export function thinInstruments(answer: Json): Json[] {
    return asArr<Json>(answer.instruments).filter((row) => { const n = num(row.n); return num(row.value) !== null && n !== null && n < THIN_N; });
}

/** A short duration for the agenda and the worker cycle (the header has its own `clock`). */
export function spanText(seconds: number | null): string {
    if (seconds === null) return '—';
    if (seconds < 90) return `${Math.max(0, Math.round(seconds))} s`;
    if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
    return `${(seconds / 3600).toFixed(1).replace('.', ',')} h`;
}

export const PROGRESSION_VERDICT: Record<string, PillTone> = { adopter: 'ok', "garder a l'essai": 'info', rejeter: 'danger' };

export const VERDICT_TEXT: Record<string, string> = {
    mieux: 'mieux',
    'moins bien': 'moins bien',
    mixte: 'mixte',
    stable: 'stable',
    'premiere mesure': 'première mesure',
    'non comparable': 'non comparable',
    'non mesure': 'non mesuré',
};
/** The five questions in the operator's words; the report keeps ASCII keys. */
export const QUESTION_TEXT: Record<string, string> = {
    intelligence: 'Répond-il plus juste ?',
    taches: 'Mène-t-il plus de tâches au bout ?',
    autonomie: 'Se débrouille-t-il mieux seul ?',
    outils: 'Utilise-t-il mieux ses outils ?',
    materiel: 'Est-il plus rapide sur ce poste ?',
};

/** Cereb's own version (gateway /api/versions), asked until it answers: undefined for a host without a gateway. */
export function useCerebVersion(): string | undefined {
    const [version, setVersion] = useState<string>();
    useEffect(() => {
        if (version) return undefined;
        const ask = () => void getJson('/api/versions').then((view) => { if (typeof view.cereb === 'string') setVersion(view.cereb); }).catch(() => undefined);
        ask();
        const timer = window.setInterval(ask, 60000);
        return () => window.clearInterval(timer);
    }, [version]);
    return version;
}

/** A gateway (or host) route read while the row is mounted, again every `every` ms; `reload` re-reads it now. */
export function useRoute(path: string, every: number, from: (path: string) => Promise<Json> = getJson): [Json | null, () => void] {
    const [view, setView] = useState<Json | null>(null);
    const load = useCallback(() => { void from(path).then(setView).catch(() => setView({ ok: false, unreachable: true })); }, [path, from]);
    useEffect(() => {
        load();
        if (!every) return undefined;
        const timer = window.setInterval(() => { if (document.visibilityState !== 'hidden') load(); }, every);
        return () => window.clearInterval(timer);
    }, [load, every]);
    return [view, load];
}

/** The outcome of one post, in words for the operator, and whether the gateway took it. */
export async function runAction(label: string, send: () => Promise<Json>): Promise<{ ok: boolean; notice: string }> {
    try {
        const result = await send();
        return result.ok === false
            ? { ok: false, notice: `${label} : ${txt(result.error) || 'refusé'}` }
            : { ok: true, notice: `${label} : ok` };
    } catch {
        return { ok: false, notice: `${label} : passerelle indisponible` };
    }
}

/**
 * One post from a row, then the row's own reading again; the outcome is said under the row.
 * `act` resolves to whether the gateway took it, so a field the operator typed is kept on failure.
 */
export function useAction(after: () => void): { busy: boolean; notice: string; act: (label: string, path: string, body?: Json) => Promise<boolean> } {
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const act = async (label: string, path: string, body: Json = {}) => {
        setBusy(true);
        const outcome = await runAction(label, () => postJson(path, body));
        setNotice(outcome.notice);
        after();
        setBusy(false);
        return outcome.ok;
    };
    return { busy, notice, act };
}

/**
 * What the person thinks of something Cereb pursues or wants to: a goal, an idea, a subject of study
 * (gateway /api/goals/decide). One gesture, no reason asked; the row says at once what was heard.
 */
export function Encourage({ id, encouraged, after }: { id: string; encouraged?: boolean; after: () => void }) {
    const [said, setSaid] = useState('');
    const { busy, notice, act } = useAction(() => undefined);
    useEffect(() => { if (said === 'encourager') after(); }, [said]);
    // Set aside, the row stays until the next reading: a slip of the hand is taken back with the other button.
    const heard = said || (encouraged ? 'encourager' : '');
    const answer = async (decision: 'encourager' | 'ecarter') => {
        if (await act(decision === 'encourager' ? 'encouragement' : 'abandon', '/api/goals/decide', { id, decision })) setSaid(decision);
    };
    return (
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <Btn size="sm" variant="secondary" disabled={busy || heard === 'encourager'} title="Cereb continue dans cette voie, en priorité" onClick={() => void answer('encourager')}>Encourager</Btn>
            <Btn size="sm" variant="ghost" disabled={busy || heard === 'ecarter'} title="Cereb laisse ceci de côté et en propose moins de ce genre" onClick={() => void answer('ecarter')}>Décourager</Btn>
            {heard === 'encourager' ? <Pill tone="ok" badge>encouragé</Pill> : heard ? <Pill tone="plain" badge>laissé de côté</Pill> : null}
            {said ? null : <Notice text={notice} />}
        </span>
    );
}

/** A stored text cut before its end says so: the older ones were cut in the middle of a word. */
export function ended(text: string): string {
    return text.length < 150 || /[.!?…»)\]`"'\u2019]$/.test(text) ? text : `${text}…`;
}

/** A stored text with what it holds between backticks set as code. */
export function coded(text: string): ReactNode {
    return text.split(/`([^`]+)`/).map((part, index) => index % 2 ? <code key={index} className="md-code">{part}</code> : part);
}

export function Notice({ text }: { text: string }) {
    return text ? <p className="small muted" style={{ margin: '6px 0 0' }}>{text}</p> : null;
}
