/**
 * Cereb (patch 0004): why Strata calls an engine tuning stale, in the operator's words.
 *
 * Strata states its reasons in English (`strata_control/presets.py`, `staleness`); the Cereb screen is
 * read in French. A reason this table does not know is shown as Strata wrote it, never dropped.
 */

const REASON: Record<string, string> = {
    'the graphics card changed': 'la carte graphique a changé',
    'the processor changed': 'le processeur a changé',
    'the amount of memory changed': 'la quantité de mémoire a changé',
    'the PCIe link changed': 'le lien PCIe a changé',
    'the model file changed': 'le fichier du modèle a changé',
    "the engine's graphics backend changed": 'le moteur a changé de pilote de calcul graphique',
    'the engine build changed': 'le moteur a été mis à jour',
    'the RAM and conversation cache settings have not been checked for this tuning': "les réglages de mémoire vive et du cache de conversations n'ont pas été vérifiés pour ce réglage",
    'the graphics driver changed': 'le pilote graphique a changé',
    'it has not been checked for a while': "il n'a pas été vérifié depuis longtemps",
};
const OLDER = /^settings were tuned on an older engine \((.+); this one is (.+)\): re-check them \(about 2 minutes\)$/;

/** One reason of `tuning.reasons` (gateway `/api/autonomy`) as the Cereb screen says it. */
export function tuneReason(reason: string): string {
    const older = OLDER.exec(reason);
    if (older) return `réglé sur un moteur plus ancien (${older[1]} ; celui-ci est ${older[2]}) : à revérifier (environ 2 minutes)`;
    return REASON[reason] ?? reason;
}
