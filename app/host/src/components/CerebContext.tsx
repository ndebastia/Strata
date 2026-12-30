import { compactTokens } from '../lib/format';
import { tr } from '../lib/i18n';
import { sendMessage, useStore } from '../lib/store';
import type { ChatMessage, Session } from '../lib/types';

/** What Cereb adds to the length of the chat: how much of it the model reads, what fills its window, and the button that summarises. */
export function CerebContext({ session, metrics: m }: { session: Session | null; metrics: { used: number | null; engineUsed: number | null; parts: ChatMessage['contextParts'] | null } }) {
  return <section>
    {m.engineUsed !== null && m.used !== null && m.engineUsed < m.used ? <p className="xs muted">{tr("The model reads {0} of it. Cereb keeps the rest whole and brings back the passages a question needs.", [compactTokens(m.engineUsed)])}</p> : null}
    <SummarizeButton session={session}/>
    {m.parts ? <ContextParts parts={m.parts}/> : null}
  </section>;
}

/** The parts of the window in the order the engine reads them, with the words the page gives each. */
const ROWS = [
  ['consignes', 'Instructions'],
  ['outils', 'Tool definitions'],
  ['memoire', 'Memories recalled'],
  ['echanges', 'Words exchanged'],
  ['resultats', 'Tool results'],
] as const;

/**
 * Cereb patch 0074: what fills the engine's window, by part, as the gateway measured it on the last turn. One figure did not say whether
 * a chat was long or its tool catalogue heavy. A part that holds nothing is left out; what is still free closes the list.
 */
export function ContextParts({ parts }: { parts: NonNullable<ChatMessage['contextParts']> }) {
  const free = Math.max(0, parts.fenetre - parts.lu);
  const rows = [...ROWS.map(([key, label]) => [label, parts[key]] as const), ['Still free', free] as const].filter(([, tokens]) => tokens > 0);
  return (
    <div className="telepop__group">
      <div className="telepop__subhead">{tr('What the model reads')}</div>
      <div className="ctx-pop-bars">
        {rows.map(([label, tokens]) => (
          <div className="ctx-pop-bar" key={label}>
            <div className="ctx-pop-bar__head"><span>{tr(label)}</span><strong>{compactTokens(tokens)}</strong></div>
            <div className="ctx-pop-bar__track" aria-hidden="true"><i style={{ width: `${parts.fenetre ? Math.min(100, 100 * tokens / parts.fenetre) : 0}%` }}/></div>
          </div>
        ))}
      </div>
      {parts.retires > 0 ? <p className="xs muted">{tr('{0} old tool results were set aside. Every word exchanged is still there.', [parts.retires])}</p> : null}
    </div>
  );
}

/**
 * Cereb patch 0113: what "/compact" does, where the length of the chat is read. The command was only found by typing a slash. Nothing to
 * press while the chat works, nor in the mode without an assistant session, which has nothing to summarise.
 */
function SummarizeButton({ session }: { session: Session | null }) {
  const mode = useStore(s => session?.preferences?.mode ?? s.chatDefaults.mode);
  if (!session || mode === 'chat' || !session.messages.some(m => m.role === 'assistant')) return null;
  return (
    <button type="button" className="st-btn st-btn--sm ctx-pop-summarize" disabled={session.messages.some(m => m.streaming)}
      title={tr('Summarize the older messages so the chat is faster and has room again')} onClick={() => void sendMessage('/compact')}>
      {tr('Summarize older messages')}
    </button>
  );
}
