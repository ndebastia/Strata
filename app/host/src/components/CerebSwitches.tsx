import { Pill } from './cereb-ui';
import { useState } from 'react';
import { frText } from './Cognition';
import { asArr, asObj, card, dim, getJson, type Json, Notice, runAction, txt, useRoute, postJson } from './CerebKit';

/**
 * Settings > Cereb (patch 0119): what Cereb does on its own, one switch each, in the operator's words. The figures, the
 * judge's verdict and the history stay in Cereb > Progrès; the gateway's own label and rhythm are what an unknown key shows.
 */
type Words = readonly [label: string, detail: string];
export const SWITCH_GROUPS: ReadonlyArray<readonly [title: string, mechanisms: Record<string, Words>]> = [
    ['Mémoire', {
        reflection: ['Résumer les séances', 'une séance passée se retrouve sans relire tous ses tours'],
        consolidation: ['Consolider les souvenirs', 'digère et trie ce que le vrai travail a appris, une fois par heure au plus'],
        embeddings_reindex: ['Retrouver par le sens', 'indexe chaque nouveau souvenir pour la recherche par le sens'],
        note_aliases: ['Retrouver avec d’autres mots', 'ajoute aux souvenirs les mots qu’une question pourrait employer'],
        tidy_chats: ['Ranger les conversations', 'renomme et classe les conversations par sujet ; chaque rangement s’annule'],
    }],
    ['Apprentissage', {
        chat_outcomes: ['Apprendre des outils utilisés', 'retient quels outils ont vraiment servi'],
        adaptive_replay: ['Tenir compte de vos avis', 'un pouce donné après coup corrige les réglages suivants'],
        harness_review: ['Choisir les outils proposés', 'revoit une fois par semaine les outils offerts d’office, selon leur usage'],
        nightly_models: ['Réentraîner les petits modèles la nuit', 'la recherche dans la mémoire suit ce que vous écrivez ; le grand modèle ne change pas'],
        progression_judge: ['Juger les stratégies la nuit', 'une stratégie apprise ne reste que si elle aide sur des tâches jamais vues'],
        practice: ['S’exercer', 'se pose des exercices qu’un programme vérifie'],
        generated_tools: ['Écrire ses propres outils', 'un outil écrit par Cereb ne sert qu’après votre accord, puis s’il est utile'],
    }],
    ['Initiatives', {
        goals: ['Se fixer des buts', 'transforme un échec constaté en but à atteindre'],
        episodes: ['Travailler à ses buts au repos', 'avance d’une action vérifiée à la fois, quand vous ne l’utilisez pas'],
        interests: ['Étudier vos centres d’intérêt', 'lit des sources sur les sujets dont vous parlez'],
        thoughts: ['Réfléchir avant d’agir au repos', 'une pensée écrite avant chaque travail au repos'],
    }],
    ['Entretien', {
        health: ['Relancer un service tombé', 'vérifie la pile chaque minute et relance ce qui s’est arrêté'],
        pace: ['Vous laisser la priorité', 'retient ses propres travaux quand ils vous ralentiraient'],
        idle_cognition: ['Suivre l’état du poste', 'garde une vue à jour de ce qui tourne'],
        codegraph_rebuild: ['Tenir à jour la carte du code', 'relit le dépôt après chaque commit'],
        github_sync: ['Suivre vos dépôts GitHub', 'relit leur état toutes les six heures'],
        people_upkeep: ['Entretenir la mémoire des proches', 'chacun retrouve ses propres souvenirs ; rien n’en est montré ici'],
        people_backup: ['Sauvegarder la mémoire des proches', 'une copie par nuit, sept nuits gardées'],
    }],
];

/** Every mechanism the gateway serves, under its group; one this page does not know keeps the gateway's words. */
export function grouped(rows: Json[]): Array<{ title: string; rows: Array<{ row: Json; label: string; detail: string }> }> {
    const left = new Map(rows.map(row => [txt(row.key), row]));
    const groups = SWITCH_GROUPS.map(([title, words]) => ({
        title,
        rows: Object.entries(words).flatMap(([key, [label, detail]]) => {
            const row = left.get(key);
            left.delete(key);
            return row ? [{ row, label, detail }] : [];
        }),
    }));
    const others = [...left.values()].map(row => ({ row, label: frText(txt(row.label) || txt(row.key)), detail: frText(txt(row.rhythm)) }));
    return [...groups, { title: 'Autres', rows: others }].filter(group => group.rows.length);
}

function Toggle({ on, label, detail, busy, trial = false, onFlip }: { on: boolean; label: string; detail: string; busy: boolean; trial?: boolean; onFlip: () => void }) {
    return (
        <label style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--st-line-soft)' }}>
            <button type="button" className="st-toggle" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={onFlip} />
            <span style={{ minWidth: 0 }}>
                <span style={{ fontWeight: 600 }}>{label}</span>
                {trial ? <span title="Cereb le retire de lui-même s’il n’aide pas">{' '}<Pill tone="info" badge>à l’essai</Pill></span> : null}
                <span className="small muted" style={{ display: 'block' }}>{detail}</span>
            </span>
        </label>
    );
}

export function CerebSwitches() {
    const [state, reloadState] = useRoute('/api/state', 10000);
    const [view, reload] = useRoute('/api/autonomy', 60000, getJson);
    const [busy, setBusy] = useState('');
    const [notice, setNotice] = useState('');
    const post = async (key: string, label: string, path: string, body: Json) => {
        setBusy(key);
        const said = await runAction(label, () => postJson(path, body));
        setNotice(said.ok ? '' : said.notice);
        reload(); reloadState();
        setBusy('');
    };
    if (!view || !state) return <div style={dim}>chargement…</div>;
    if (view.ok !== true || !state.mode) return <div style={dim}>Cereb ne répond pas : démarrez-le ci-dessus pour changer ces réglages.</div>;
    const works = asObj(state.mode).worker === true;
    return (
        <div style={card}>
            <Toggle on={works} busy={busy !== ''} label="Laisser Cereb travailler seul"
                detail={works ? 'coupé, il ne fait plus rien de lui-même : ni entretien, ni étude ; les conversations continuent' : 'en pause : aucun des travaux ci-dessous ne tourne ; les conversations continuent'}
                onFlip={() => void post('worker', works ? 'pause' : 'reprise', works ? '/api/agent/stop' : '/api/worker/start', {})} />
            {grouped(asArr<Json>(view.mechanisms)).map(group => (
                <div key={group.title} style={{ marginTop: 14 }}>
                    <h3 className="small muted" style={{ margin: '0 0 4px', fontWeight: 600 }}>{group.title}</h3>
                    {group.rows.map(({ row, label, detail }) => {
                        const key = txt(row.key);
                        const on = txt(row.status) !== 'retire';
                        return <Toggle key={key} on={on} label={label} detail={detail} busy={busy !== ''} trial={txt(row.status) === 'essai'}
                            onFlip={() => void post(key, label, '/api/mechanisms', { key, unit: '', action: on ? 'retire' : 'reinstate' })} />;
                    })}
                </div>
            ))}
            <Notice text={notice} />
        </div>
    );
}
