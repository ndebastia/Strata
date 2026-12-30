import { useState } from 'react';
import { frText } from './Cognition';
import { coded, ended, postJson } from './CerebKit';
import { Btn, ErrorNotice, Icon } from './ui';
import type { HeldGoal } from '../lib/cereb-goals';

/**
 * Cereb (patch 0127): the goals whose remedy is the person's (a commit, a bench rerun). Cereb named a cause and a remedy it may not
 * apply itself; the person answers here, the same on Cereb > Aujourd'hui and on Tâches > Planification (gateway /api/goals/decide).
 */
type Decision = 'applique' | 'encourager' | 'ecarter';

export function CerebHeld({ goals, after }: { goals: readonly HeldGoal[]; after: () => unknown }) {
  const [sending, setSending] = useState(''), [failure, setFailure] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const answer = async (goal: HeldGoal, decision: Decision) => {
    setSending(goal.id); setFailure('');
    try { await postJson('/api/goals/decide', { id: goal.id, decision, reason: reasons[goal.id] ?? '' }); await after(); }
    catch (e) { setFailure(e instanceof Error ? e.message : String(e)); }
    finally { setSending(''); }
  };
  return <>
    {failure ? <ErrorNotice message={failure}/> : null}
    <div className="task-list">
      {goals.map(goal => <article key={goal.id} className="cereb-row">
        <span className="task-icon" data-state={goal.applied ? 'active' : 'paused'}><Icon name="brain" size={20}/></span>
        <div className="task-copy">
          <div className="task-row__head"><h3 className="h4">{frText(goal.title)}</h3></div>
          <p className="small" style={{ overflowWrap: 'anywhere' }}>{coded(frText(ended(goal.proposal ?? '')))}</p>
          {goal.applied ? <p className="small muted">Appliqué : la prochaine mesure le jugera.</p>
            : <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
              <input className="st-input" style={{ flex: '1 1 100%', minWidth: 0 }} maxLength={400} value={reasons[goal.id] ?? ''} onChange={e => setReasons({ ...reasons, [goal.id]: e.target.value })}
                placeholder="Un mot pour Cereb, si vous voulez" aria-label={`Un mot pour Cereb : ${goal.title}`}/>
              <Btn size="sm" disabled={sending !== ''} title="Vous avez fait le changement : le but se ferme ou se rouvre à sa prochaine mesure." onClick={() => void answer(goal, 'applique')}>Je l’ai appliqué</Btn>
              <Btn size="sm" variant="secondary" disabled={sending !== ''} title="La proposition ne suffit pas : Cereb reprend ce but." onClick={() => void answer(goal, 'encourager')}>Encourager</Btn>
              <Btn size="sm" variant="ghost" disabled={sending !== ''} title="Cela n’en vaut pas la peine : le but est laissé." onClick={() => void answer(goal, 'ecarter')}>Décourager</Btn>
            </div>}
        </div>
      </article>)}
    </div>
  </>;
}
