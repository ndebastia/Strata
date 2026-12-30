import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/client';
import { localeTag, tr } from '../lib/i18n';
import { refreshAgenda, useAgenda, type BackgroundJob } from '../lib/cereb-agenda';
import { navigate, useLocation } from '../lib/router';
import { isDaily } from '../lib/cereb-remote';
import { Encourage } from './CerebKit';
import { CerebHeld } from './CerebHeld';
import { askingGoals, heldGoals, type HeldGoal } from '../lib/cereb-goals';
import { frText } from './Cognition';
import { CerebWorkerSection } from './CerebAdmin';
import { Btn, Icon } from './ui';

/**
 * Cereb (patch 0030): the read-only part of Tasks -> Schedule. What Cereb will do next and the worker's periodic work (gateway /api/agenda),
 * and the proposals held for the person (gateway /api/goals), through the host's same-origin /api/cereb/* routes. The person
 * edits nothing but those proposals (gateway /api/goals/decide, this computer only): the worker owns its agenda.
 */
interface Goals { goals: HeldGoal[]; waiting?: number; for_operator?: number }
/**
 * Runs started and not finished since the last success (gateway /api/agenda, data/agenda-attempts.json):
 * without it a nightly job preempted all night read "due" and looked healthy (2026-12-14).
 */
interface Unfinished { count: number; reason: string; last_when?: string; since_when?: string }
const unfinishedOf = (job: BackgroundJob): Unfinished | null => (job as BackgroundJob & { unfinished?: Unfinished | null }).unfinished ?? null;
/** The kinds of planned work (gateway launchers/observe/plan_view.py). */
const KIND: Record<string, string> = { etude: 'Study', but: 'Goal', nuit: 'Night run' };
const isDue = (at: number) => at * 1000 <= Date.now() + 60_000;
const moment = (at: number) => new Date(at * 1000).toLocaleString(localeTag(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const inWords = (seconds: number) => {
  const min = Math.max(1, Math.round(seconds / 60));
  return min < 60 ? tr('{0} min', [min]) : min < 48 * 60 ? tr('{0} h', [Math.round(min / 60)]) : tr('{0} d', [Math.round(min / 1440)]);
};

/** The board's word about them: Cereb asks, and where to answer. */
export function CerebAsks() {
  const { asking } = useAgenda();
  if (!asking.length) return null;
  return <section className="board-panel" aria-label={tr('Cereb’s proposals waiting for you')} style={{ marginBottom: 16 }}>
    {asking.map(goal => <article key={goal.id} className="board-item">
      <span className="board-face" data-tone="ask"><Icon name="brain" size={21}/></span>
      <div className="board-copy"><h3>{frText(goal.title)}</h3><div className="board-sub">Cereb</div></div>
      <div className="board-actions"><Btn size="sm" onClick={() => navigate('tasks', undefined, { view: 'schedule', focus: 'held' })}>{tr('Answer Cereb')}</Btn></div>
    </article>)}
  </section>;
}

export function CerebSchedule() {
  const { background, known: backgroundKnown, planned, ready } = useAgenda();
  const [goals, setGoals] = useState<Goals | null>(null);
  const heldRef = useRef<HTMLElement>(null);
  const wanted = useLocation().query.get('focus') === 'held';
  const load = useCallback(() => api.get<Goals>('/api/cereb/goals').then(setGoals, () => setGoals({ goals: [] })), []);
  useEffect(() => { void load(); }, [load]);
  // "See" on the Cereb screen promised the proposals: land on them, once they are drawn.
  useEffect(() => { if (wanted && goals) heldRef.current?.scrollIntoView({ block: 'start' }); }, [wanted, goals === null]);
  // A goal whose remedy is the person's (a commit, a bench rerun): Cereb's proposal, read here rather than in its memory (gateway goals_view.held).
  const held = heldGoals(goals?.goals), asking = askingGoals(held).length;
  const silent = <p className="small muted">{ready ? tr('The gateway did not answer.') : tr('Loading tasks\u2026')}</p>;

  return <div className="stack cereb-schedule">
    {held.length ? <section className="stack stack--sm" aria-labelledby="cereb-held" ref={heldRef} style={{ scrollMarginTop: 80 }}>
      <h2 className="h4" id="cereb-held">{asking ? tr('Cereb’s proposals waiting for you') : tr('Your answers, waiting for their measure')}</h2>
      <p className="small muted">{tr('Cereb named a cause and a remedy it may not apply itself; the goal reopens when its measure is read anew.')}</p>
      <CerebHeld goals={held} after={load}/>
    </section> : null}
    <section className="stack stack--sm" aria-labelledby="cereb-plan">
      <h2 className="h4" id="cereb-plan">{tr('Coming up for Cereb')}</h2>
      <p className="small muted">{tr('Its studies, its goals and the night runs, at the time each one becomes due; they start once nobody uses the engine.')}{goals?.waiting ? ` ${goals.waiting === 1 ? tr('1 goal waiting') : tr('{0} goals waiting', [goals.waiting])}` : ''}</p>
      {!backgroundKnown ? silent : !planned.length ? <p className="small muted">{tr('Nothing is planned.')}</p> : <div className="task-list">
        {planned.map(row => <article key={`${row.kind}:${row.goal}:${row.title}:${row.detail}`} className="cereb-row">
          <span className="task-icon" data-state={isDue(row.at) ? 'active' : 'paused'}><Icon name={row.kind === 'nuit' ? 'clock' : 'brain'} size={20}/></span>
          <div className="task-copy">
            <div className="task-row__head"><h3 className="h4">{frText(row.title)}</h3><span className="task-cadence-badge">{tr(KIND[row.kind] ?? 'Goal')}</span></div>
            <p className="small muted">{[isDue(row.at) ? tr('Due now') : moment(row.at), frText(row.detail)].filter(Boolean).join(' \u00b7 ')}</p>
            {row.answers_to && !isDaily() ? <div style={{ marginTop: 6 }}><Encourage id={row.answers_to} after={refreshAgenda}/></div> : null}
          </div>
        </article>)}
      </div>}
    </section>
    <section className="stack stack--sm" aria-labelledby="cereb-jobs">
      <h2 className="h4" id="cereb-jobs">{tr('Background work')}</h2>
      <p className="small muted">{tr('Cereb’s worker runs these when nobody uses the engine.')}</p>
      {!backgroundKnown ? silent : <div className="task-list">
        {background.map(job => {
          const unfinished = unfinishedOf(job);
          return <article key={job.action} className="cereb-row">
            <span className="task-icon" data-state={unfinished ? 'paused' : job.due && !job.blocked_by_window ? 'running' : 'active'}><Icon name="refresh" size={20}/></span>
            <div className="task-copy">
              <div className="task-row__head"><h3 className="h4">{frText(job.label)}</h3><span className="task-cadence-badge">{tr('Background')}</span></div>
              <p className="small muted">{job.last_when ? tr('Last run {0}', [job.last_when]) : tr('Never run')} · {job.blocked_by_window ? tr('Waits for the night ({0} h) or your absence', [job.window]) : job.due ? tr('Due now') : tr('Next in {0}', [inWords(job.due_in_s)])}</p>
              {unfinished ? <p className="small" style={{ color: 'var(--st-warn-text)' }}>{unfinished.reason === 'preemptee'
                ? tr('Not finished: preempted {0} times since {1}', [unfinished.count, unfinished.since_when ?? '?'])
                : tr('Not finished: failed {0} times since {1} ({2})', [unfinished.count, unfinished.since_when ?? '?', unfinished.reason])}</p> : null}
            </div>
          </article>;
        })}
      </div>}
    </section>
    {isDaily() ? null : <CerebWorkerSection />}
  </div>;
}
