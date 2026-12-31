/**
 * Cereb (patch 0153): what one background work of the agenda waits for, in the words of the screen, and a short
 * duration. Pure, so the suite tests them: "attend la nuit ou votre absence" was said of a judge whose review
 * fell a day later, "jamais lance" of an upkeep with nothing to keep, and a week read "167,9 h".
 */
export type AgendaRow = { idle?: unknown; blocked_by_window?: unknown; due?: unknown; due_in_s?: unknown };

/** A short duration for the agenda and the worker cycle: seconds, minutes, hours, then days and hours. */
export function spanText(seconds: number | null): string {
    if (seconds === null) return '\u2014';
    if (seconds < 90) return `${Math.max(0, Math.round(seconds))} s`;
    if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
    if (seconds < 172800) return `${(seconds / 3600).toFixed(1).replace('.', ',')} h`;
    const hours = Math.round(seconds / 3600);
    return hours % 24 ? `${Math.floor(hours / 24)} j ${hours % 24} h` : `${hours / 24} j`;
}

/** What a background work waits for; `held` names the bench that holds the engine, if any. */
export function dueLine(row: AgendaRow, held: string): string {
    if (row.idle) return 'rien en attente';
    if (row.blocked_by_window) return 'attend la nuit ou votre absence';
    if (row.due) return held ? `attend la fin de \u00ab ${held} \u00bb` : 'd\u00e8s que le moteur est libre';
    const dueIn = typeof row.due_in_s === 'number' && Number.isFinite(row.due_in_s) ? row.due_in_s : null;
    return dueIn === null ? 'p\u00e9riode inconnue' : `dans ${spanText(dueIn)}`;
}
