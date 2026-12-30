import { useState } from 'react';
import { tr } from '../lib/i18n';
import type { ChatMessage } from '../lib/types';
import { Icon } from './ui';

const KIND = { identite: 'identity', fait: 'fact', rappel: 'recall' } as const;

/**
 * Cereb patch 0041: the memories Cereb's gateway put in front of the model for this answer (identity, facts, recalls), folded like the
 * skills a turn used. The conversation's own thread is not listed: it is context, not a memory found.
 */
export function MemoriesUsed({ message }: { message: ChatMessage }) {
  const [open, setOpen] = useState(false);
  // A chat saved before Strata 0.2.46 has them under the name Strata now gives its workspace rules; those have an id.
  const memories = message.cerebMemories ?? (message.memoriesUsed as unknown as NonNullable<ChatMessage['cerebMemories']> | undefined)?.filter(m => m.kind in KIND);
  if (!memories?.length) return null;
  return <div className="act" data-open={open || undefined}>
    <button type="button" className="act__line" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <Icon name="memory" size={15}/><span>{memories.length === 1 ? tr('Used 1 memory') : tr('Used {0} memories', [memories.length])}</span>
      <Icon name="chevron" size={14} className="act__chev"/>
    </button>
    {open ? <ul className="act__files">{memories.map((m, i) => <li key={i}><span className="act__skill"><Icon name="memory" size={14}/><span className="act__name">{tr(KIND[m.kind])}</span><span className="small muted">{m.text}</span></span></li>)}</ul> : null}
  </div>;
}
