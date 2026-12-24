import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/client';
import { tr } from '../lib/i18n';
import type { BackgroundJob, BoardOwner } from '../lib/board';
import { useBoard } from '../lib/use-board';
import type { Task } from '../lib/tasks';
import { useLocation } from '../lib/router';
import { postJson } from './CerebKit';
import { frText } from './Cognition';
import { Btn, ErrorNotice, Icon } from './ui';

/**
 * Cereb (patch 0030): the read-only part of Tasks -> Schedule. The worker's periodic work (gateway /api/agenda) and Cereb's open goals
 * that no task carries yet (gateway /api/goals), both through the host's same-origin /api/cereb/* routes. The person
 * edits nothing but the proposals that wait for them (gateway /api/goals/decide, this computer only): the worker owns its agenda, and a goal becomes a task (with every control of the board) when Cereb starts working on it.
 */
interface Goal { id: string; title: string; kind?: string; status?: string; priority?: number; last?: { action?: string; outcome?: string } | null; proposal?: string; source?: string; applied?: number }
interface Goals { goals: Goal[]; waiting?: number; for_operator?: number }
/**
 * Runs started and not finished since the last success (gateway /api/agenda, data/agenda-attempts.json):
 * without it a nightly job preempted all night read "due" and looked healthy (2026-12-14).
 */
interface Unfinished { count: number; reason: string; last_when?: string; since_when?: string }
const unfinishedOf = (job: BackgroundJob): Unfinished | null => (job as BackgroundJob & { unfinished?: Unfinished | null }).unfinished ?? null;
/** The goal states the gateway counts as open (launchers/agent/goals.py OPEN). */
const OPEN = new Set(['ouvert', 'en cours']);

const inWords = (seconds: number) => {
  const min = Math.max(1, Math.round(seconds / 60));
  return min < 60 ? tr('{0} min', [min]) : min < 48 * 60 ? tr('{0} h', [Math.round(min / 60)]) : tr('{0} d', [Math.round(min / 1440)]);
};

export function CerebSchedule({ owner, tasks }: { owner: 'all' | BoardOwner; tasks: readonly Task[] }) {
  const { background, backgroundKnown } = useBoard();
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
  const answer = async (goal: Goal, decision: 'applique' | 'relancer' | 'ecarter') => {
    setSending(goal.id); setFailure('');
    try { await postJson('/api/goals/decide', { id: goal.id, decision, reason: reasons[goal.id] ?? '' }); await load(); }
    catch (e) { setFailure(e instanceof Error ? e.message : String(e)); }
    finally { setSending(''); }
  };
  if (!showJobs && !showGoals) return null;
  const carried = new Set(tasks.map(t => t.goalId).filter(Boolean));
  const open = (goals?.goals ?? []).filter(g => OPEN.has(String(g.status ?? 'ouvert')) && !carried.has(g.id));
  // A goal whose remedy is the person's (a commit, a bench rerun): Cereb's proposal, read here rather than in its memory (gateway goals_view.held).
  const held = (goals?.goals ?? []).filter(g => g.status === 'en attente' && g.proposal);

  return <div className="stack cereb-schedule">
    {showGoals && held.length ? <section className="stack stack--sm" aria-labelledby="cereb-held" ref={heldRef} style={{ scrollMarginTop: 80 }}>
      <h2 className="h4" id="cereb-held">{tr('Cereb’s proposals waiting for you')}</h2>
      <p className="small muted">{tr('Cereb named a cause and a remedy it may not apply itself; the goal reopens when its measure is read anew.')}</p>
      {failure ? <ErrorNotice message={failure}/> : null}
      <div className="task-list">
        {held.map(goal => <article key={goal.id} className="task-row">
          <span className="task-icon" data-state={goal.applied ? 'active' : 'paused'}><Icon name="brain" size={20}/></span>
          <div className="task-copy">
            <div className="task-row__head"><h3 className="h4">{frText(goal.title)}</h3><span className="task-cadence-badge">Cereb</span></div>
            <p className="small">{goal.proposal}</p>
            {goal.applied ? <p className="small muted">{tr('Applied: the next reading of {0} will judge it.', [goal.source || '?'])}</p>
              : <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                <input className="st-input" style={{ flex: '1 1 100%' }} maxLength={400} value={reasons[goal.id] ?? ''} onChange={e => setReasons({ ...reasons, [goal.id]: e.target.value })}
                  placeholder={tr('Your reason: Cereb reads it before trying again; needed to drop a goal')} aria-label={tr('Your reason')}/>
                <Btn size="sm" disabled={sending !== ''} title={tr('You made the change yourself: the goal closes or reopens at its next reading.')} onClick={() => void answer(goal, 'applique')}>{tr('I applied it')}</Btn>
                <Btn size="sm" variant="secondary" disabled={sending !== ''} title={tr('The proposal is not enough: Cereb works on the goal again.')} onClick={() => void answer(goal, 'relancer')}>{tr('Let Cereb try again')}</Btn>
                <Btn size="sm" variant="ghost" disabled={sending !== '' || !(reasons[goal.id] ?? '').trim()} title={tr('Not worth it: the goal is dropped.')} onClick={() => void answer(goal, 'ecarter')}>{tr('Drop this goal')}</Btn>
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
              <div className="task-row__head"><h3 className="h4">{job.label}</h3><span className="task-cadence-badge">{tr('Background')}</span></div>
              <p className="small muted">{job.last_when ? tr('Last run {0}', [job.last_when]) : tr('Never run')} · {job.blocked_by_window ? tr('Waits for the night ({0} h) or your absence', [job.window]) : job.due ? tr('Due now') : tr('Next in {0}', [inWords(job.due_in_s)])}</p>
              {unfinished ? <p className="small" style={{ color: 'var(--st-warn-text)' }}>{unfinished.reason === 'preemptee'
                ? tr('Not finished: preempted {0} times since {1}', [unfinished.count, unfinished.since_when ?? '?'])
                : tr('Not finished: failed {0} times since {1} ({2})', [unfinished.count, unfinished.since_when ?? '?', unfinished.reason])}</p> : null}
            </div>
          </article>;
        })}
      </div>}
    </section> : null}
    {showGoals ? <section className="stack stack--sm" aria-labelledby="cereb-goals">
      <h2 className="h4" id="cereb-goals">{tr('Cereb’s goals without a task')}</h2>
      <p className="small muted">{tr('Cereb turns a goal into a task when it works on it.')}{goals?.waiting ? ` ${tr('{0} goals waiting', [goals.waiting])}` : ''}</p>
      {goals === null ? <p className="small muted">{tr('Loading tasks…')}</p> : !open.length ? <p className="small muted">{tr('No open goal without a task.')}</p> : <div className="task-list">
        {open.map(goal => <article key={goal.id} className="task-row">
          <span className="task-icon" data-state="paused"><Icon name="brain" size={20}/></span>
          <div className="task-copy">
            <div className="task-row__head"><h3 className="h4">{goal.title}</h3><span className="task-cadence-badge">Cereb</span></div>
            <p className="small muted">{[goal.kind, goal.priority != null ? tr('priority {0}', [goal.priority]) : '', goal.last?.action ? tr('Last attempt: {0}', [`${goal.last.action}${goal.last.outcome ? ` (${goal.last.outcome})` : ''}`]) : ''].filter(Boolean).join(' · ')}</p>
          </div>
        </article>)}
      </div>}
    </section> : null}
  </div>;
}
