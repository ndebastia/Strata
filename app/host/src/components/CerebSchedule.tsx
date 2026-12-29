import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/client';
import { localeTag, tr } from '../lib/i18n';
import type { BackgroundJob, BoardOwner } from '../lib/board';
import { refreshBoard, useBoard } from '../lib/use-board';
import { useLocation } from '../lib/router';
import { isDaily } from '../lib/cereb-remote';
import { Encourage, postJson } from './CerebKit';
import { frText } from './Cognition';
import { CerebWorkerSection } from './CerebAdmin';
import { Btn, ErrorNotice, Icon } from './ui';

/**
 * Cereb (patch 0030): the read-only part of Tasks -> Schedule. What Cereb will do next and the worker's periodic work (gateway /api/agenda),
 * and the proposals held for the person (gateway /api/goals), through the host's same-origin /api/cereb/* routes. The person
 * edits nothing but those proposals (gateway /api/goals/decide, this computer only): the worker owns its agenda.
 */
interface Goal { id: string; title: string; status?: string; proposal?: string; source?: string; applied?: number }
interface Goals { goals: Goal[]; waiting?: number; for_operator?: number }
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

export function CerebSchedule({ owner }: { owner: 'all' | BoardOwner }) {
  const { background, backgroundKnown, planned } = useBoard();
  const [goals, setGoals] = useState<Goals | null>(null);
  const showJobs = owner === 'all' || owner === 'background', showGoals = owner === 'all' || owner === 'cereb';
  const [sending, setSending] = useState(''), [failure, setFailure] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const heldRef = useRef<HTMLElement>(null);
  const wanted = useLocation().query.get('focus') === 'held';
  const load = useCallback(() => api.get<Goals>('/api/cereb/goals').then(setGoals, () => setGoals({ goals: [] })), []);
  useEffect(() => { if (showGoals) void load(); }, [showGoals, load]);
  // "See" on the Cereb screen promised the proposals: land on them, once they are drawn.
  useEffect(() => { if (wanted && goals) heldRef.current?.scrollIntoView({ block: 'start' }); }, [wanted, goals === null]);
  const answer = async (goal: Goal, decision: 'applique' | 'encourager' | 'ecarter') => {
    setSending(goal.id); setFailure('');
    try { await postJson('/api/goals/decide', { id: goal.id, decision, reason: reasons[goal.id] ?? '' }); await load(); }
    catch (e) { setFailure(e instanceof Error ? e.message : String(e)); }
    finally { setSending(''); }
  };
  if (!showJobs && !showGoals) return null;
  // A goal whose remedy is the person's (a commit, a bench rerun): Cereb's proposal, read here rather than in its memory (gateway goals_view.held).
  const held = (goals?.goals ?? []).filter(g => g.status === 'en attente' && g.proposal);

  return <div className="stack cereb-schedule">
    {showGoals ? <section className="stack stack--sm" aria-labelledby="cereb-plan">
      <h2 className="h4" id="cereb-plan">{tr('Coming up for Cereb')}</h2>
      <p className="small muted">{tr('Its studies, its goals and the night runs, at the time each one becomes due; they start once nobody uses the engine.')}{goals?.waiting ? ` ${tr('{0} goals waiting', [goals.waiting])}` : ''}</p>
      {!backgroundKnown ? <p className="small muted">{tr('The gateway did not answer.')}</p> : !planned.length ? <p className="small muted">{tr('Nothing is planned.')}</p> : <div className="task-list">
        {planned.map(row => <article key={`${row.kind}:${row.goal}:${row.title}:${row.detail}`} className="task-row">
          <span className="task-icon" data-state={isDue(row.at) ? 'active' : 'paused'}><Icon name={row.kind === 'nuit' ? 'clock' : 'brain'} size={20}/></span>
          <div className="task-copy">
            <div className="task-row__head"><h3 className="h4">{frText(row.title)}</h3><span className="task-cadence-badge">{tr(KIND[row.kind] ?? 'Goal')}</span></div>
            <p className="small muted">{[isDue(row.at) ? tr('Due now') : moment(row.at), frText(row.detail)].filter(Boolean).join(' \u00b7 ')}</p>
            {row.answers_to && !isDaily() ? <div style={{ marginTop: 6 }}><Encourage id={row.answers_to} after={refreshBoard}/></div> : null}
          </div>
        </article>)}
      </div>}
    </section> : null}
    {showGoals && held.length ? <section className="stack stack--sm" aria-labelledby="cereb-held" ref={heldRef} style={{ scrollMarginTop: 80 }}>
      <h2 className="h4" id="cereb-held">{tr('Cereb’s proposals waiting for you')}</h2>
      <p className="small muted">{tr('Cereb named a cause and a remedy it may not apply itself; the goal reopens when its measure is read anew.')}</p>
      {failure ? <ErrorNotice message={failure}/> : null}
      <div className="task-list">
        {held.map(goal => <article key={goal.id} className="task-row">
          <span className="task-icon" data-state={goal.applied ? 'active' : 'paused'}><Icon name="brain" size={20}/></span>
          <div className="task-copy">
            <div className="task-row__head"><h3 className="h4">{frText(goal.title)}</h3><span className="task-cadence-badge">Cereb</span></div>
            <p className="small">{frText(goal.proposal ?? '')}</p>
            {goal.applied ? <p className="small muted">{tr('Applied: the next reading of {0} will judge it.', [goal.source || '?'])}</p>
              : <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                <input className="st-input" style={{ flex: '1 1 100%' }} maxLength={400} value={reasons[goal.id] ?? ''} onChange={e => setReasons({ ...reasons, [goal.id]: e.target.value })}
                  placeholder={tr('A word for Cereb, if you like: it reads it before trying again')} aria-label={tr('Your reason')}/>
                <Btn size="sm" disabled={sending !== ''} title={tr('You made the change yourself: the goal closes or reopens at its next reading.')} onClick={() => void answer(goal, 'applique')}>{tr('I applied it')}</Btn>
                <Btn size="sm" variant="secondary" disabled={sending !== ''} title={tr('The proposal is not enough: Cereb works on the goal again.')} onClick={() => void answer(goal, 'encourager')}>{tr('Encourage')}</Btn>
                <Btn size="sm" variant="ghost" disabled={sending !== ''} title={tr('Not worth it: the goal is dropped.')} onClick={() => void answer(goal, 'ecarter')}>{tr('Discourage')}</Btn>
              </div>}
          </div>
        </article>)}
      </div>
    </section> : null}
    {showJobs ? <section className="stack stack--sm" aria-labelledby="cereb-jobs">
      <h2 className="h4" id="cereb-jobs">{tr('Background work')}</h2>
      <p className="small muted">{tr('Cereb’s worker runs these when nobody uses the engine.')}</p>
      {!backgroundKnown ? <p className="small muted">{tr('The gateway did not answer.')}</p> : <div className="task-list">
        {background.map(job => {
          const unfinished = unfinishedOf(job);
          return <article key={job.action} className="task-row">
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
    </section> : null}
    {isDaily() ? null : <CerebWorkerSection />}
  </div>;
}
