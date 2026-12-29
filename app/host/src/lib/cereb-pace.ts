/**
 * Cereb (patch 0072): the pace tile of the Cereb screen.
 *
 * Pure reading of `pace` in the gateway's `/api/autonomy` (`launchers/agent/pace.py`): whether
 * the engine work Cereb starts of its own may run at this instant, and what the day held.
 */

export type Json = Record<string, unknown>;
export interface PaceTile { value: string; tone: string; sub: string; title: string }

const asObj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
/** What a field says; an object or an absent field says nothing. */
const words = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const figure = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const gib = (mib: number | null): string => (mib === null ? '?' : (mib / 1024).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

const CAUSE: Record<string, string> = {
    memoire: 'retenu : mémoire courte',
    conversation: 'retenu : conversation à garder',
};

export const PACE_TITLE = "Les travaux que Cereb lance de lui-même sur le moteur attendent seulement quand vous êtes au poste, "
    + "qu'une conversation récente peut reprendre et que le moteur ne pourrait pas la garder de côté (mémoire libre sous le plancher "
    + "de son cache plus 1 Gio) ; tout attend sous 2 Gio libres. Le reste du temps Cereb travaille à plein.";

/** The tile's words: the level now, then the share of today that was held and the free memory against the cache's floor. */
export function paceTile(pace: unknown): PaceTile {
    const view = asObj(pace);
    const level = words(view.level);
    const today = asObj(asObj(view.days).today);
    const reading = asObj(view.reading);
    const held = level === 'retenu';
    const value = view.suspended === true ? 'suspendu' : held ? CAUSE[words(view.cause)] ?? 'retenu' : level === 'plein' ? 'plein' : 'inconnu';
    const tone = level === 'plein' && view.suspended !== true ? '#54c99a' : '#e8a94c';
    const share = figure(today.share);
    const holds = figure(today.holds) ?? 0;
    const day = share === null ? "aucune lecture aujourd'hui"
        : `retenu ${(share * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} % du temps aujourd'hui (${holds} fois)`;
    const memory = `mémoire libre ${gib(figure(reading.ram_free_mib))} Gio, plancher du cache ${gib(figure(reading.park_floor_mib))} Gio`;
    return { value, tone, sub: `${day} · ${memory}`, title: PACE_TITLE };
}
