import { Pill } from './cereb-ui';
import { Fragment, useState } from 'react';
import { CognitionPanel, frText, Section } from './Cognition';
import { asArr, asObj, Chip, coded, dim, Encourage, type Json, num, spanText, timeOfDay, txt, useRoute } from './CerebKit';
import { isDaily } from '../lib/cereb-remote';
import { useLocation } from '../lib/router';
import { CerebSafetySections } from './CerebAdmin';
import { CerebHeld } from './CerebHeld';
import { askingGoals, heldGoals, type HeldGoal } from '../lib/cereb-goals';

/**
 * Cereb (patch 0004), view "Aujourd'hui": what waits for the person, what Cereb pursues and what it
 * is doing now, all open; on the administration door (patch 0067) Sûreté and the gate's approvals
 * follow, closed. Everything else lives in Mémoire, Progrès or the view that serves it.
 */
export function CerebToday() {
    const focus = useLocation().query.get('focus');
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <GoalsRow />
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
    const [goals, reload] = useRoute('/api/goals', 30000);
    const [agenda] = useRoute('/api/agenda', 30000);
    const held = heldGoals(asArr<Json>(goals?.goals) as unknown as HeldGoal[]);
    const asking = askingGoals(held).length;
    return (
        <>
            {held.length ? (
                <Section id="today-held" title={asking ? `À vous de décider (${asking})` : 'Vos réponses, à mesurer'} sub="Cereb a trouvé une cause et un remède qu'il ne peut pas appliquer lui-même" defaultOpen>
                    <CerebHeld goals={held} after={reload} />
                </Section>
            ) : null}
            <Section id="today-goals" title="Buts, idées et travaux" sub="ce que Cereb poursuit, imagine et fera ensuite" defaultOpen>
                <GoalsAgenda goals={goals} agenda={agenda} after={reload} />
            </Section>
        </>
    );
}

// A label that is a word or a number never breaks: on a phone the row wraps instead.
const KEEP = { flexShrink: 0, whiteSpace: 'nowrap' } as const;

/** What a due job still waits for: said, or "due now" read like a fault for as long as someone used the engine. */
function dueText(row: Json, held: string): string {
    if (row.due) return held ? `attend la fin de « ${held} »` : 'dès que le moteur est libre';
    const dueIn = num(row.due_in_s);
    return dueIn === null ? 'période inconnue' : `dans ${spanText(dueIn)}`;
}

/** 0.2333 is a fraction for the ranking, 23 % is what a person reads. */
function measure(value: unknown): string {
    const read = num(value);
    if (read === null) return txt(value);
    return read > 0 && read < 1 ? `${Math.round(read * 100)} %` : read.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
}

/** One goal: its whole title, what was tried last, and once opened why it exists and what comes next. */
function Goal({ goal, after }: { goal: Json; after: () => void }) {
    const [open, setOpen] = useState(false);
    const last = asObj(goal.last);
    const plan = asArr<string>(goal.plan);
    return (
        <div style={{ borderTop: '1px solid var(--st-line-soft)', padding: '6px 0', fontSize: 13 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
                <span style={KEEP}><Pill tone="info" badge>en cours</Pill></span>
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ flex: '1 1 14em', minWidth: 0, overflowWrap: 'anywhere', textAlign: 'left', padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>{open ? '▾' : '▸'} {frText(txt(goal.title))}</button>
                <Encourage id={txt(goal.id)} encouraged={Boolean(goal.encouraged)} after={after} />
            </div>
            {open ? (
                <div style={{ display: 'grid', gap: 3, padding: '6px 0 2px 14px' }}>
                    <div style={dim}>{frText(txt(goal.kind))}{txt(goal.target) ? ` · mesure ${measure(goal.current)}, visé ${measure(goal.target)}` : ''}</div>
                    {goal.why ? <div>Pourquoi : {frText(txt(goal.why))}</div> : null}
                    {plan.length ? <ol style={{ margin: 0, paddingLeft: 18 }}>{plan.map((step, index) => <li key={index}>{frText(txt(step))}</li>)}</ol> : null}
                    {last.action ? <div>Dernier essai : {coded(frText(txt(last.effect) || txt(last.action)))}{last.outcome ? ` (${frText(txt(last.outcome))})` : ''}</div> : <div style={dim}>pas encore essayé</div>}
                </div>
            ) : null}
        </div>
    );
}

/** Where an idea comes from: the document by its name, a discussion, or what Cereb lived. */
function bornOf(idea: Json): string {
    if (idea.origin === 'discussion') return "d'une discussion";
    if (idea.origin === 'vecu') return 'de ce que Cereb a vécu';
    return `de sa lecture de ${txt(idea.matter)}`;
}

/**
 * What Cereb pursues, the ideas it keeps, and what its worker will do next (gateway /api/goals and
 * /api/agenda). The person encourages or sets aside each of them here; Tasks -> Planning keeps the
 * proposals and the whole programme.
 */
function GoalsAgenda({ goals, agenda, after }: { goals: Json | null; agenda: Json | null; after: () => void }) {
    const [every, setEvery] = useState(false);
    if (!goals) return <div style={dim}>chargement…</div>;
    if (goals.unreachable) return <div style={dim}>la passerelle ne répond pas</div>;
    const all = asArr<Json>(goals?.goals);
    const open = all.filter((goal) => ['ouvert', 'en cours'].includes(txt(goal.status)));
    const ideas = asArr<Json>(goals?.ideas);
    const rows = asArr<Json>(agenda?.rows);
    const held = txt(agenda?.engine_held_by);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip label="buts ouverts" value={txt(goals?.open ?? open.length)} tone="#6aa6ff" tip={`${txt(goals?.reached ?? 0)} atteints · ${txt(goals?.abandoned ?? 0)} abandonnés`} />
                <Chip label="idées" value={txt(ideas.length)} tone="#a18cff" tip="ce que Cereb a imaginé et n'a pas encore vérifié" />
                <span style={{ flex: 1 }} />
                <a href="#/tasks?view=schedule" style={{ ...dim, textDecoration: 'underline' }}>Études et programme dans Tâches · Planification</a>
            </div>
            {open.length ? <div>{open.map((goal) => <Goal key={txt(goal.id)} goal={goal} after={after} />)}</div>
                : <div style={dim}>aucun but ouvert.</div>}
            <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Idées de Cereb</div>
                {ideas.length ? ideas.map((idea) => (
                    <div key={txt(idea.id)} style={{ borderTop: '1px solid var(--st-line-soft)', padding: '6px 0', fontSize: 13, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
                        <span style={{ flex: '1 1 18em', minWidth: 0, overflowWrap: 'anywhere' }}>{frText(txt(idea.text))} <span style={dim}>(non vérifiée, née {bornOf(idea)})</span></span>
                        <Encourage id={txt(idea.id)} encouraged={Boolean(idea.encouraged)} after={after} />
                    </div>
                )) : <div style={dim}>aucune idée en réserve : elles viennent au repos, des lectures, des discussions et de l'expérience.</div>}
            </div>
            <div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>Travaux de fond</span>
                    <span style={dim}>{held ? `le banc « ${held} » occupe le moteur : tout attend` : 'ils partent quand personne ne se sert du moteur'}{agenda?.night_window ? ` · nuit de ${txt(agenda.night_window).replace('-', ' h à ')} h` : ''}</span>
                </div>
                {rows.length ? <div style={{ display: 'grid', gridTemplateColumns: 'fit-content(50%) minmax(0, 1fr)', columnGap: 16, rowGap: 4, alignItems: 'baseline', fontSize: 13 }}>{(every ? rows : rows.slice(0, 6)).map((row) => {
                    const unfinished = asObj(row.unfinished);
                    return (
                        <Fragment key={txt(row.action)}>
                            <span>{frText(txt(row.label) || txt(row.action))}</span>
                            <span style={{ opacity: 0.75 }}>
                                {row.blocked_by_window ? 'attend la nuit ou votre absence' : dueText(row, held)}
                                {row.last_when ? ` · dernier ${timeOfDay(row.last_run)}` : ' · jamais lancé'}
                                {Object.keys(unfinished).length ? ` · interrompu ${txt(unfinished.count || '?')} fois, il reprendra` : ''}
                            </span>
                        </Fragment>
                    );
                })}</div> : <div style={dim}>{agenda === null ? 'chargement…' : agenda.unreachable ? 'la passerelle ne répond pas' : 'aucun travail de fond'}</div>}
                {rows.length > 6 ? <button type="button" onClick={() => setEvery(!every)} style={{ marginTop: 4, padding: 0, border: 0, background: 'transparent', color: 'var(--st-info-text)', cursor: 'pointer', fontSize: 12 }}>{every ? 'réduire' : `voir les ${rows.length} travaux`}</button> : null}
            </div>
        </div>
    );
}
