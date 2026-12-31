import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/ui';
import { gatewayBase } from '../lib/cereb-remote';

/**
 * The activity of every component, in the Cereb screen's "Activité" section, and its collapsible sections.
 *
 * The stream reads the gateway's event bus on `GET /api/stream` (one server-sent frame per
 * second, the last 40 events on connection, then only the new ones): every turn of the
 * operator, every thought, tool, memory and compaction the gateway relays, the worker's own
 * goals and plans, the Skylab node's missions and models, and the other local models of this
 * computer. Each event carries its origin, so the four sources stay apart on screen.
 *
 * Rules kept here so no surface can drift: nothing is invented (an empty or broken stream
 * says so), the newest line is first, and a thought still being written is ONE line that
 * grows in place until its turn closes it.
 */

const GATEWAY = gatewayBase();

/** One event of the gateway bus (`launchers/observe/cogstream.py`). */
export type BusEvent = {
    seq: number;
    ts: number;
    origin: string;
    kind: string;
    text: string;
    turn?: string;
    live?: boolean;
    detail?: Record<string, unknown>;
};

type LivePlan = { next?: number; total?: number };

type Live = {
    busy?: boolean;
    last_cycle_age_s?: number | null;
    plan?: LivePlan | null;
    /** The background job that holds the loop: no cycle runs meanwhile, which is not a silence. */
    job?: string | null;
};

type Frame = { events?: BusEvent[]; idle?: { live?: Live; current?: { action?: string } | null } };

/** Lines kept on screen: about five minutes of a busy agent turn. */
export const BUS_KEEP = 400;

/** A gateway restart starts `seq` again at 1: the timestamp keeps two lives of the bus apart. */
const identity = (event: BusEvent) => `${event.seq}:${event.ts}`;

/**
 * Fold one frame of the bus (oldest event first) into the lines on screen (newest first).
 *
 * An event already shown is skipped (a reconnection replays the last 40). An event whose
 * turn and kind match a line still `live` replaces that line where it stands: the thought
 * being written grows in place, and the same pair with `live: false` closes it. Any other
 * event takes its place by the time it happened (`ts`): a worker line read from its journal
 * arrives up to 2 s after the gateway's own lines and was shown above the turn that made it.
 */
export function mergeEvents(rows: BusEvent[], incoming: BusEvent[], keep = BUS_KEEP): BusEvent[] {
    const out = rows.slice();
    const seen = new Set(out.map(identity));
    for (const event of incoming) {
        const id = identity(event);
        if (seen.has(id)) continue;
        seen.add(id);
        const open = event.turn
            ? out.findIndex((row) => row.live && row.turn === event.turn && row.kind === event.kind)
            : -1;
        if (open >= 0) {
            out[open] = event;
            continue;
        }
        const later = out.findIndex((row) => row.ts <= event.ts);
        out.splice(later < 0 ? out.length : later, 0, event);
    }
    return out.slice(0, keep);
}

/**
 * One collapsible panel of the screen: title, live subtitle, optional actions on the right.
 *
 * Built on the kit's own `.st-collapse` (details/summary), so the easing and the
 * chevron are Strata's, not a second accordion written here (operator request
 * 2026-12-13: reuse what Strata offers). The open/closed choice survives a reload. A closed
 * section mounts nothing, so its panel asks the gateway for nothing until it is opened.
 */
export function Section({ id, title, sub, right, defaultOpen = true, forceOpen = false, children }: {
    id: string; title: string; sub?: ReactNode; right?: ReactNode; defaultOpen?: boolean; forceOpen?: boolean; children: ReactNode;
}) {
    // A namespace of its own: the screen before 2026-12-20 saved ids (turns, images) that now name closed admin rows.
    const key = `cereb.fold.${id}`;
    const [open, setOpen] = useState<boolean>(() => {
        if (forceOpen) return true;
        try {
            const saved = window.localStorage.getItem(key);
            return saved === null ? defaultOpen : saved === '1';
        } catch {
            return defaultOpen;
        }
    });
    const remember = (next: boolean) => {
        setOpen(next);
        try { window.localStorage.setItem(key, next ? '1' : '0'); } catch { /* private mode */ }
    };
    // A link that sends the operator here (a pending refusal) opens the section, even one they had closed.
    useEffect(() => {
        if (forceOpen) remember(true);
    }, [forceOpen]);
    return (
        <details
            className="st-collapse"
            open={open}
            onToggle={(event) => { const next = event.currentTarget.open; if (next !== open) remember(next); }}
        >
            <summary>
                <span style={{ display: 'flex', flexWrap: 'wrap', columnGap: 8, alignItems: 'baseline', flex: 1, minWidth: 0 }}>
                    <strong style={{ whiteSpace: 'nowrap' }}>{title}</strong>
                    {sub ? <span className="small muted">{sub}</span> : null}
                </span>
                {right ? <span onClick={(event) => { event.preventDefault(); event.stopPropagation(); }}>{right}</span> : null}
                <Icon name="chevron" size={16} className="st-chev"/>
            </summary>
            {open ? <div className="st-collapse__body">{children}</div> : null}
        </details>
    );
}

/**
 * The worker writes ASCII French (code rule, AGENTS 5); the screen shows the accented words.
 * Whole words only, so tool and goal names (`competence:read_file`) are never touched.
 */
const ACCENTS: Record<string, string> = {
    occupe: 'occupé', reportes: 'reportés', reporte: 'reporté', coupes: 'coupés', coupee: 'coupée', derniere: 'dernière',
    tache: 'tâche', taches: 'tâches', etat: 'état', Etat: 'État', echec: 'échec', echecs: 'échecs',
    reussite: 'réussite', reussites: 'réussites', Reussites: 'Réussites', Recuperation: 'Récupération', recuperation: 'récupération', apres: 'après',
    Chaines: 'Chaînes', chaines: 'chaînes', Prefixe: 'Préfixe', prefixe: 'préfixe', reutilise: 'réutilisé', critere: 'critère', criteres: 'critères',
    efficacite: 'efficacité', memoire: 'mémoire', Memoire: 'Mémoire', refuse: 'refusé', refusee: 'refusée', ecarte: 'écarté',
    interet: 'intérêt', interets: 'intérêts', periode: 'période', resume: 'résumé', resumes: 'résumés', resumee: 'résumée', genere: 'généré', generes: 'générés', operateur: 'opérateur',
    deja: 'déjà', recu: 'reçu', reseau: 'réseau', donnees: 'données', regle: 'règle', regles: 'règles', verifie: 'vérifié',
    entree: 'entrée', entrees: 'entrées', ete: 'été', cree: 'créé', creee: 'créée', modele: 'modèle', modeles: 'modèles', systeme: 'système',
    controle: 'contrôle', strategie: 'stratégie', strategies: 'stratégies', evaluation: 'évaluation', experience: 'expérience', experiences: 'expériences',
    consolidee: 'consolidée', mesuree: 'mesurée', depot: 'dépôt', depots: 'dépôts', repetee: 'répétée',
    ameliorer: 'améliorer', amelioration: 'amélioration', episode: 'épisode', episodes: 'épisodes', execution: 'exécution', executions: 'exécutions',
    unites: 'unités', demarre: 'démarré', arrete: 'arrêté', remede: 'remède',
    pensee: 'pensée', pensees: 'pensées', ecrit: 'écrit', entraine: 'entraîné', retrospective: 'rétrospective', ecartee: 'écartée', ecartees: 'écartées', generique: 'générique', evenement: 'événement', evenements: 'événements',
    decharge: 'déchargé', requete: 'requête', requetes: 'requêtes', noeud: 'nœud', detecteur: 'détecteur', resultat: 'résultat', etape: 'étape',
    confinee: 'confinée', separe: 'sépare', generee: 'générée', generiques: 'génériques', memorisee: 'mémorisée', verifiable: 'vérifiable', cle: 'clé', protege: 'protégé', meles: 'mêlés',
    reponse: 'réponse', idee: 'idée', idees: 'idées', ecris: 'écris', recent: 'récent', recents: 'récents', recente: 'récente', recentes: 'récentes',
    etude: 'étude', etudes: 'études', etudie: 'étudie', etudier: 'étudier', etudies: 'étudiés', tiree: 'tirée', tirees: 'tirées', curiosite: 'curiosité',
    etre: 'être', meme: 'même', memes: 'mêmes', decision: 'décision', decisions: 'décisions', caracteres: 'caractères', energie: 'énergie', siege: 'siège',
    reel: 'réel', reels: 'réels', reelle: 'réelle', reellement: 'réellement', lecon: 'leçon', lecons: 'leçons', ecrire: 'écrire', competence: 'compétence',
    competences: 'compétences', methode: 'méthode', methodes: 'méthodes', reflexion: 'réflexion', sante: 'santé', delai: 'délai', ecart: 'écart', ecarts: 'écarts',
    francais: 'français', francaise: 'française', defaut: 'défaut', defauts: 'défauts', semantique: 'sémantique', repond: 'répond', repondre: 'répondre', precis: 'précis',
    numero: 'numéro', verifier: 'vérifier', verifies: 'vérifiés', verifiee: 'vérifiée', verifiees: 'vérifiées', verification: 'vérification', scene: 'scène', precedente: 'précédente',
    precedent: 'précédent', progres: 'progrès', premiere: 'première', premieres: 'premières', role: 'rôle', surete: 'sûreté', appele: 'appelé', appeles: 'appelés',
    reponses: 'réponses', arret: 'arrêt', reglage: 'réglage', reglages: 'réglages', etait: 'était', etaient: 'étaient', retiree: 'retirée', retirees: 'retirées',
    succes: 'succès', depasse: 'dépasse', degres: 'degrés', identite: 'identité', nommee: 'nommée', demarrage: 'démarrage', demarrer: 'démarrer', schema: 'schéma',
    resultats: 'résultats', debut: 'début', vehicule: 'véhicule', demandee: 'demandée', portee: 'portée', probleme: 'problème', problemes: 'problèmes', integres: 'intégrés',
    fermee: 'fermée', etapes: 'étapes', donnee: 'donnée', connaitre: 'connaître', ecriture: 'écriture', vecu: 'vécu', proposee: 'proposée', reussi: 'réussi',
    reussie: 'réussie', preference: 'préférence', preferences: 'préférences', marquee: 'marquée', ecrite: 'écrite', ecrites: 'écrites', ecrits: 'écrits', ecrivain: 'écrivain',
    passee: 'passée', parametres: 'paramètres', arrivee: 'arrivée', gele: 'gelé', memoires: 'mémoires', echeance: 'échéance', echeances: 'échéances', difficulte: 'difficulté',
    posee: 'posée', echouer: 'échouer', materiel: 'matériel', capacite: 'capacité', echelle: 'échelle', generale: 'générale', decrire: 'décrire', fenetre: 'fenêtre',
    definir: 'définir', echange: 'échange', echanges: 'échanges', creer: 'créer', precisement: 'précisément', citee: 'citée', citees: 'citées', gardee: 'gardée',
    gardees: 'gardées', hote: 'hôte', lancee: 'lancée', peripherique: 'périphérique', recompense: 'récompense', decrit: 'décrit', coute: 'coûte', chaine: 'chaîne',
    designe: 'désigne', metriques: 'métriques', metrique: 'métrique', reduit: 'réduit', lumiere: 'lumière', verite: 'vérité', echantillon: 'échantillon', developpement: 'développement',
    preemption: 'préemption', preempte: 'préempté', preemptee: 'préemptée', supprimee: 'supprimée', telechargement: 'téléchargement', trouvee: 'trouvée', trouvees: 'trouvées', facon: 'façon',
    synthese: 'synthèse', immediatement: 'immédiatement', dernieres: 'dernières', prevu: 'prévu', revele: 'révèle', confirmee: 'confirmée', confirmees: 'confirmées', redaction: 'rédaction',
    journee: 'journée', meteo: 'météo', previsions: 'prévisions', annees: 'années', annee: 'année', genetique: 'génétique', genealogie: 'généalogie', metier: 'métier',
    hypothese: 'hypothèse', interesse: 'intéresse', geographie: 'géographie', mecanique: 'mécanique', mecanisme: 'mécanisme', mecanismes: 'mécanismes', desactive: 'désactivé', desactivee: 'désactivée',
    desactiver: 'désactiver', decouverts: 'découverts', frequence: 'fréquence', duree: 'durée', durees: 'durées', negatif: 'négatif', unite: 'unité', etats: 'états',
    priorite: 'priorité', editeur: 'éditeur', detaille: 'détaillé', cout: 'coût', piece: 'pièce', pieces: 'pièces', tete: 'tête', desormais: 'désormais',
    reentrainement: 'réentraînement', entrainement: 'entraînement', temoin: 'témoin', temoins: 'témoins', retabli: 'rétabli', apparait: 'apparaît', especes: 'espèces', employe: 'employé', employes: 'employés', essaye: 'essayé',
    espacee: 'espacée', frere: 'frère', utilite: 'utilité', perimetre: 'périmètre', operateurs: 'opérateurs', prenom: 'prénom', age: 'âge', retire: 'retiré', retires: 'retirés', prive: 'privé', prives: 'privés', perception: 'perception', partagee: 'partagée', partagees: 'partagées', executee: 'exécutée', executees: 'exécutées',
};

/** Accented display text of a worker line or a report label. */
export function frText(text: string | null | undefined): string {
    return String(text ?? '')
        .replace(/\b(a|ont|avait|avoir|est|jamais) echoue\b/g, '$1 échoué').replace(/\bechoue\b/g, 'échoue').replace(/\ben tete\b/g, 'en tête').replace(/\bbac a sable\b/g, 'bac à sable').replace(/\bjamais indexe\b/g, 'jamais indexé').replace(/\b(correctif|remede|remède) propose\b/g, '$1 proposé')
        .replace(/(?<![\w:.\/-])[A-Za-z]+(?![\w:.\/-])/g, (word) => ACCENTS[word] ?? word);
}

export function truncate(value: string, limit: number): string {
    const text = String(value || '');
    return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Seconds rendered the way a person reads a live panel. */
export function sinceText(seconds: number | null | undefined): string {
    if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
    if (seconds < 1) return "à l'instant";
    if (seconds < 90) return `il y a ${Math.round(seconds)} s`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 90) return `il y a ${minutes} min`;
    return `il y a ${Math.round(minutes / 60)} h`;
}

type Tone = { color: string; label: string };

/** Who an event comes from: one colour each, the same in the stripe and in the filter chip. */
export const ORIGINS: Record<string, Tone> = {
    operateur: { color: 'var(--st-accent-text)', label: 'opérateur' },
    cereb: { color: 'var(--st-info-text)', label: 'Cereb' },
    skylab: { color: '#c39bff', label: 'Skylab' },
    skynet: { color: '#e0b25c', label: 'Skynet' },
};

export function originTone(origin: string): Tone {
    return ORIGINS[origin] ?? { color: 'var(--st-ink-muted)', label: origin || '?' };
}

/** What each kind of event IS, in French, with a glyph that reads at 11 px. */
const KINDS: Record<string, { label: string; glyph: string }> = {
    tour: { label: 'tour', glyph: '▶' },
    etape: { label: 'étape', glyph: '↳' },
    memoire: { label: 'mémoire', glyph: '◇' },
    compaction: { label: 'compaction', glyph: '▣' },
    progression: { label: 'progression', glyph: '⌛' },
    pensee: { label: 'pensée', glyph: '✳' },
    outil: { label: 'outil', glyph: '⚙' },
    relecteur: { label: 'relecteur', glyph: '✓' },
    fin: { label: 'fin', glyph: '■' },
    image: { label: 'image', glyph: '▧' },
    idle: { label: 'IDLE', glyph: '◌' },
    but: { label: 'but', glyph: '◎' },
    plan: { label: 'plan', glyph: '▸' },
    episode: { label: 'épisode', glyph: '⟳' },
    agenda: { label: 'agenda', glyph: '⏲' },
    voix: { label: 'voix', glyph: '♪' },
    vision: { label: 'vision', glyph: '◉' },
    sens: { label: 'sens', glyph: '◎' },
    erreur: { label: 'erreur', glyph: '!' },
    travailleur: { label: 'travailleur', glyph: '⟳' },
    mission: { label: 'mission', glyph: '⌖' },
    modele: { label: 'modèle', glyph: '◆' },
};

/** A model's own words (a thought, a final answer) keep their spelling; the services' ASCII lines get their accents. */
export function eventText(event: BusEvent): string {
    const words = event.origin === 'operateur' && (event.kind === 'pensee' || event.kind === 'fin');
    return words ? String(event.text ?? '') : frText(event.text);
}

const dim: CSSProperties = { fontSize: 12, color: 'var(--st-ink-muted)' };
const mono: CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12 };

const pulse = `@keyframes cerebPulse { 0% { box-shadow: 0 0 0 0 rgba(84,201,154,0.55); } 70% { box-shadow: 0 0 0 7px rgba(84,201,154,0); } 100% { box-shadow: 0 0 0 0 rgba(84,201,154,0); } }
@keyframes cerebSlide { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: translateY(0); } }`;

function Dot({ color, alive }: { color: string; alive: boolean }) {
    return (
        <span
            style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                borderRadius: 999,
                background: color,
                animation: alive ? 'cerebPulse 2s infinite' : undefined,
                flex: '0 0 auto',
            }}
        />
    );
}

/** What the worker does now, from the same frame (`idle.live`): a stale worker is visibly stale. */
function phaseOf(live?: Live, action?: string): { label: string; color: string } {
    const age = live?.last_cycle_age_s;
    const fresh = age !== null && age !== undefined ? age : null;
    if (live?.busy) return { label: 'appelle un outil', color: 'var(--st-accent-text)' };
    if (live?.job) return { label: `travail de fond : ${live.job}`, color: 'var(--st-info-text)' };
    if (live?.plan) return { label: `suit un plan (${Math.min(live.plan.next || 0, live.plan.total || 0)}/${live.plan.total || 0})`, color: 'var(--st-info-text)' };
    if (fresh !== null && fresh < 25) return { label: 'vient de percevoir', color: 'var(--st-info-text)' };
    if (action === 'wait') return { label: 'perception stable', color: 'var(--st-ok-text)' };
    if (fresh !== null && fresh < 300) return { label: 'au repos, cadence tenue', color: 'var(--st-ok-text)' };
    if (fresh !== null) return { label: 'silence anormal', color: 'var(--st-warn-text)' };
    return { label: 'aucun cycle encore', color: 'var(--st-warn-text)' };
}

const HIDE_KEY = 'cereb.stream.hidden';
/** Kept in the same list as the hidden origins, the other way round: a bench shows only when asked for. */
const BENCH_SHOWN = 'bancs+';

/** Neighbours that say the same thing are one line with its count: a goal retried every minute filled the panel. */
export function foldRepeats(rows: BusEvent[]): { row: BusEvent; times: number }[] {
    const out: { row: BusEvent; times: number }[] = [];
    for (const row of rows) {
        const last = out.at(-1);
        if (last && !row.live && !last.row.live && last.row.origin === row.origin && last.row.kind === row.kind && last.row.text === row.text) last.times += 1;
        else out.push({ row, times: 1 });
    }
    return out;
}
// The gateway serves the model's side by default; the background (sandbox runs, detector
// and embedding counts, raw camera events) only on demand (operator, 2026-12-17).
// A new key with the move to the Cereb screen (2026-12-18): the activity shows the background
// by default, and the band's old choice no longer applies.
const BACKGROUND_KEY = 'cereb.activity.background';

const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString('fr-FR', { hour12: false });

/**
 * The live stream: a header (what the worker does now, one filter chip per origin with
 * its count) above the events, newest first. It fills the height its parent gives it.
 */
export function CognitionPanel({ title = 'Activité', background: firstBackground = true }: { title?: string; background?: boolean }) {
    const [rows, setRows] = useState<BusEvent[]>([]);
    const [frame, setFrame] = useState<Frame>({});
    const [needle, setNeedle] = useState('');
    const [state, setState] = useState<'connexion' | 'direct' | 'coupé'>('connexion');
    const [hidden, setHiddenState] = useState<string[]>(() => {
        try { return JSON.parse(window.localStorage.getItem(HIDE_KEY) || '[]') as string[]; } catch { return []; }
    });
    const [background, setBackgroundState] = useState(() => {
        try {
            const kept = window.localStorage.getItem(BACKGROUND_KEY);
            return kept === null ? firstBackground : kept === '1';
        } catch { return firstBackground; }
    });
    const setBackground = (value: boolean) => {
        setBackgroundState(value);
        setRows([]);
        try { window.localStorage.setItem(BACKGROUND_KEY, value ? '1' : '0'); } catch { /* private mode */ }
    };
    const toggle = (origin: string) => {
        const next = hidden.includes(origin) ? hidden.filter((item) => item !== origin) : [...hidden, origin];
        setHiddenState(next);
        try { window.localStorage.setItem(HIDE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    };
    useEffect(() => {
        let alive = true;
        let source: EventSource | null = null;
        try {
            source = new EventSource(`${GATEWAY}/api/stream${background ? '?fond=1' : ''}`);
            source.onopen = () => { if (alive) setState('direct'); };
            // EventSource reconnects by itself; the replayed backlog is folded away by `mergeEvents`.
            source.onerror = () => { if (alive) setState('coupé'); };
            source.onmessage = (message) => {
                if (!alive) return;
                try {
                    const next = JSON.parse(message.data) as Frame;
                    setFrame(next);
                    setState('direct');
                    if (next.events?.length) setRows((previous) => mergeEvents(previous, next.events ?? []));
                } catch {
                    /* one malformed frame is ignored; the next one comes in a second */
                }
            };
        } catch {
            setState('coupé');
        }
        return () => { alive = false; source?.close(); };
    }, [background]);
    const counts = useMemo(() => {
        const out: Record<string, number> = {};
        for (const row of rows) out[row.origin] = (out[row.origin] || 0) + 1;
        return out;
    }, [rows]);
    const wanted = needle.trim().toLowerCase();
    const benches = rows.filter((row) => row.detail?.bench).length;
    const visible = rows.filter((row) => !hidden.includes(row.origin) && (hidden.includes(BENCH_SHOWN) || !row.detail?.bench));
    const matching = wanted ? visible.filter((row) => `${row.origin} ${row.kind} ${row.text} ${row.turn ?? ''}`.toLowerCase().includes(wanted)) : visible;
    const shown = foldRepeats(matching);
    const live = frame.idle?.live;
    const phase = phaseOf(live, frame.idle?.current?.action);
    return (
        <div className="st-card" style={{ padding: '8px 10px', minWidth: 0, height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
            <style>{pulse}</style>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Dot color={state === 'direct' ? phase.color : 'var(--st-warn-text)'} alive={state === 'direct'} />
                <strong style={{ fontSize: 13 }}>{title}</strong>
                <span style={{ fontSize: 12, color: phase.color }} title="Le travailleur de Cereb, d'après son dernier cycle">{state === 'connexion' ? 'connexion…' : phase.label}</span>
                {live?.job ? null : <span style={{ ...dim, fontSize: 12 }}>{sinceText(live?.last_cycle_age_s)}</span>}
                <span style={{ flex: 1 }} />
                <input
                    type="search"
                    value={needle}
                    onChange={(event) => setNeedle(event.target.value)}
                    placeholder="filtrer…"
                    aria-label="filtrer les événements"
                    style={{ fontSize: 12, padding: '1px 8px', borderRadius: 999, border: '1px solid var(--st-line)', background: 'transparent', color: 'inherit', width: 110 }}
                />
                <button
                    type="button"
                    onClick={() => setBackground(!background)}
                    title={background ? 'Ne montrer que ce qui passe par la passerelle (vers ou depuis le modèle)' : 'Montrer aussi le fond : bac à sable, détecteur, embeddings, événements bruts de la caméra'}
                    style={{ fontSize: 12, padding: '1px 8px', borderRadius: 999, cursor: 'pointer', color: 'inherit', background: 'transparent', border: '1px solid var(--st-line)', opacity: background ? 1 : 0.6 }}
                >{background ? 'attention + fond' : 'attention'}</button>
                {benches ? (
                    <button
                        type="button"
                        onClick={() => toggle(BENCH_SHOWN)}
                        title={hidden.includes(BENCH_SHOWN) ? 'Cacher ce que les bancs et les mesures envoient au modèle' : 'Montrer aussi ce que les bancs et les mesures envoient au modèle'}
                        style={{ fontSize: 12, padding: '1px 8px', borderRadius: 999, cursor: 'pointer', color: 'inherit', background: 'transparent', border: '1px solid var(--st-line)', opacity: hidden.includes(BENCH_SHOWN) ? 1 : 0.6 }}
                    >bancs {benches}</button>
                ) : null}
                {Object.entries(ORIGINS).map(([origin, tone]) => {
                    const off = hidden.includes(origin);
                    return (
                        <button
                            key={origin}
                            type="button"
                            onClick={() => toggle(origin)}
                            title={off ? `Montrer les événements de ${tone.label}` : `Cacher les événements de ${tone.label}`}
                            style={{
                                fontSize: 12,
                                padding: '1px 8px',
                                borderRadius: 999,
                                cursor: 'pointer',
                                color: 'inherit',
                                background: off ? 'transparent' : 'var(--st-surface-2, rgba(255,255,255,0.06))',
                                border: `1px solid ${off ? 'var(--st-line)' : tone.color}`,
                                opacity: off ? 0.5 : 1,
                            }}
                        >
                            <span style={{ color: tone.color }}>●</span> {tone.label} {counts[origin] || 0}
                        </button>
                    );
                })}
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {shown.length ? shown.map(({ row, times }, index) => (
                    <EventLine key={identity(row)} row={row} times={times} newest={index === 0} />
                )) : (
                    <div style={{ ...dim, padding: '6px 0' }}>
                        {state === 'coupé' ? 'flux indisponible : la passerelle (8012) ne répond pas' : rows.length ? (wanted ? 'aucun événement ne correspond au filtre' : 'tout est filtré') : state === 'direct' ? 'aucun événement encore' : 'connexion au flux…'}
                    </div>
                )}
            </div>
        </div>
    );
}

function EventLine({ row, times, newest }: { row: BusEvent; times: number; newest: boolean }) {
    const [whole, setWhole] = useState(false);
    const text = eventText(row);
    const short = truncate(text, row.kind === 'pensee' ? 1200 : 400);
    const tone = originTone(row.origin);
    const kind = KINDS[row.kind] ?? { label: row.kind, glyph: '•' };
    const failed = row.kind === 'erreur' || row.detail?.failed === true;
    const bench = row.detail?.bench;
    return (
        <div
            style={{
                display: 'grid',
                gridTemplateColumns: '56px 12px minmax(0,1fr)',
                gap: 6,
                alignItems: 'start',
                padding: '3px 4px',
                borderRadius: 6,
                background: newest ? 'rgba(120,170,255,0.08)' : undefined,
                animation: newest ? 'cerebSlide 240ms ease-out' : undefined,
                borderLeft: `2px solid ${tone.color}`,
            }}
        >
            <span style={{ ...mono, opacity: 0.55, lineHeight: '16px' }}>{clock(row.ts)}</span>
            <span style={{ color: tone.color, fontSize: 12, lineHeight: '16px' }}>{kind.glyph}</span>
            <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: failed ? 'var(--st-danger-text)' : tone.color, fontWeight: 600 }}>{kind.label}</span>
                    <span style={{ ...dim, fontSize: 12 }}>{tone.label}</span>
                    {row.turn ? <span style={{ ...mono, opacity: 0.5 }} title="Identifiant du tour : ses événements le partagent">{row.turn}</span> : null}
                    {bench ? <span style={{ fontSize: 12, color: 'var(--st-warn-text)' }}>{typeof bench === 'string' ? `banc ${bench}` : 'banc'}</span> : null}
                    {times > 1 ? <span style={{ ...dim, fontSize: 12 }}>× {times}</span> : null}
                    {row.live ? <span style={{ fontSize: 12, color: tone.color }}>en cours…</span> : null}
                </div>
                {row.text ? (
                    <div style={{ fontSize: 12, lineHeight: 1.35, opacity: row.live ? 0.75 : 0.92, fontStyle: row.live ? 'italic' : undefined, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                        {whole ? text : short}
                        {short !== text ? <>{' '}<button type="button" onClick={() => setWhole(!whole)} style={{ fontSize: 12, padding: 0, border: 0, background: 'transparent', color: 'var(--st-info-text)', cursor: 'pointer', fontStyle: 'normal' }}>{whole ? 'réduire' : 'tout lire'}</button></> : null}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
