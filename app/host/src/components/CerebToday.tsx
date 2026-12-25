import { Fragment } from 'react';
import { CognitionPanel, frText, Section, truncate } from './Cognition';
import { Pill } from './ui';
import { asArr, asObj, Chip, dim, type Json, mono, num, spanText, txt, useRoute } from './CerebKit';
import { isDaily } from '../lib/cereb-remote';
import { useLocation } from '../lib/router';
import { CerebSafetySections } from './CerebAdmin';

/**
 * Cereb (patch 0004), view "Aujourd'hui": what Cereb pursues and what it is doing now. Two
 * sections, both open; on the administration door (patch 0067) Sûreté and the gate's approvals
 * follow, closed. Everything else lives in Mémoire, Progrès or the view that serves it.
 */
export function CerebToday() {
    const focus = useLocation().query.get('focus');
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Section id="today-goals" title="Buts et agenda" sub="ce que Cereb poursuit et ce que le travailleur fera ensuite ; le détail et les actions vivent dans Tâches · Planning" defaultOpen>
                <GoalsRow />
            </Section>
            <Section id="today-activity" title="Activité" sub="tous les composants en direct, raisonnement des tours compris" defaultOpen>
                <div style={{ height: 'clamp(260px, 52vh, 680px)' }}>
                    <CognitionPanel title="Activité" />
                </div>
            </Section>
            {isDaily() ? null : <CerebSafetySections focus={focus} />}
        </div>
    );
}

function GoalsRow() {
    const [goals] = useRoute('/api/goals', 30000);
    const [agenda] = useRoute('/api/agenda', 30000);
    return <GoalsAgenda goals={goals} agenda={agenda} />;
}

// A label that is a word or a number never breaks: on a phone the row wraps instead.
const KEEP = { flexShrink: 0, whiteSpace: 'nowrap' } as const;

function dueText(row: Json): string {
    if (row.due) return 'dû maintenant';
    const dueIn = num(row.due_in_s);
    return dueIn === null ? 'période inconnue' : `dans ${spanText(dueIn)}`;
}

/**
 * The summary of what Cereb pursues and what its worker will do next (gateway /api/goals and
 * /api/agenda). Read-only: Tasks -> Planning owns the full board, the actions and the proposals;
 * this strip answers "what is it doing, and when" without leaving the screen.
 */
function GoalsAgenda({ goals, agenda }: { goals: Json | null; agenda: Json | null }) {
    if (!goals && !agenda) return <div style={dim}>chargement…</div>;
    const all = asArr<Json>(goals?.goals);
    const open = all.filter((goal) => ['ouvert', 'en cours'].includes(txt(goal.status)));
    const waiting = all.filter((goal) => txt(goal.status) === 'en attente');
    const rows = asArr<Json>(agenda?.rows);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip label="ouverts" value={txt(goals?.open ?? open.length)} tone="#6aa6ff" tip={`${txt(goals?.reached ?? 0)} atteints · ${txt(goals?.abandoned ?? 0)} abandonnés`} />
                <Chip label="pour vous" value={txt(goals?.for_operator ?? 0)} tone={num(goals?.for_operator) ? '#e8a94c' : '#7d8698'} tip="buts en attente d'une décision ou d'une action de l'opérateur" />
                <Chip label="en attente" value={txt(goals?.waiting ?? waiting.length)} tone="#a18cff" tip="buts différés par Cereb (raison et proposition dans Tâches · Planning)" />
                <span style={{ flex: 1 }} />
                <a href="#/tasks?view=schedule" style={{ ...dim, textDecoration: 'underline' }}>Tout voir dans Tâches · Planning</a>
            </div>
            {open.length || waiting.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {[...open, ...waiting].slice(0, 5).map((goal) => {
                        const status = txt(goal.status);
                        const last = asObj(goal.last);
                        const progress = txt(goal.current) && txt(goal.target) ? `${txt(goal.current)} / ${txt(goal.target)}` : '';
                        return (
                            <div key={txt(goal.id)} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline', fontSize: 11 }}>
                                <span style={KEEP}><Pill tone={status === 'en attente' ? 'warn' : 'info'} badge>{status || 'ouvert'}</Pill></span>
                                <span style={{ flex: '1 1 14em', minWidth: 0, overflowWrap: 'anywhere' }}>{truncate(frText(txt(goal.title)), 120)}</span>
                                <span style={{ ...mono, ...KEEP, opacity: 0.6 }}>{frText(txt(goal.kind))}{progress ? ` · ${progress}` : ''}</span>
                                {last.action ? <span style={{ ...dim, ...KEEP, fontSize: 10 }} title={`dernière tentative : ${txt(last.action)}${last.outcome ? ` (${txt(last.outcome)})` : ''}`}>{frText(txt(last.action))}</span> : null}
                            </div>
                        );
                    })}
                    {open.length + waiting.length > 5 ? <div style={dim}>… et {open.length + waiting.length - 5} autre(s) dans Tâches · Planning</div> : null}
                </div>
            ) : <div style={dim}>aucun but ouvert : Tâches · Planning montre les buts sans tâche et leur historique.</div>}
            <div style={{ borderTop: '1px solid var(--st-line-soft)', paddingTop: 6 }}>
                <div style={{ ...dim, fontSize: 11, marginBottom: 4 }}>
                    Travaux de fond du travailleur {agenda?.night_window ? `· fenêtre de nuit ${txt(agenda.night_window)} h` : ''} : prochaines échéances
                </div>
                {rows.length ? <div style={{ display: 'grid', gridTemplateColumns: 'fit-content(50%) minmax(0, 1fr)', columnGap: 12, alignItems: 'baseline', fontSize: 11 }}>{rows.slice(0, 4).map((row) => {
                    const unfinished = asObj(row.unfinished);
                    return (
                        <Fragment key={txt(row.action)}>
                            <span style={{ ...mono, opacity: 0.8 }}>{txt(row.label) || txt(row.action)}</span>
                            <span style={{ opacity: 0.7 }} title={`période ${txt(row.period_s)} s${row.last_when ? ` · dernier ${txt(row.last_when)}` : ''}`}>
                                {row.blocked_by_window ? `attend la nuit (${txt(row.window)} h) ou votre absence` : dueText(row)}
                                {row.last_when ? ` · dernier ${txt(row.last_when)}` : ' · jamais lancé'}
                                {Object.keys(unfinished).length ? ` · non fini (${txt(unfinished.reason || '?')} ×${txt(unfinished.count || '?')})` : ''}
                            </span>
                        </Fragment>
                    );
                })}</div> : <div style={dim}>aucune tâche de fond déclarée ou passerelle injoignable</div>}
            </div>
        </div>
    );
}
