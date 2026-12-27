import { compactTokens } from '../lib/chat-metrics';
import { tr } from '../lib/i18n';
import type { ChatMessage } from '../lib/types';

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
