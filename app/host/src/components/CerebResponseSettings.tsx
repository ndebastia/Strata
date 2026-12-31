import { Btn, Dialog } from './ui';
import { localeTag, tr } from '../lib/i18n';
import { lastServed, servedRows } from '../lib/cereb-settings';
import type { Session } from '../lib/types';

/**
 * Cereb patch 0157: "Response settings" behind Cereb's gateway. Nobody sets them by hand there, the gateway decides each turn:
 * the dialog shows what the last reply of the chat was served with, for whoever is signed in.
 */
export function CerebResponseSettings({ open, session, onClose }: { open: boolean; session: Session | null; onClose: () => void }) {
  const served = lastServed(session?.messages);
  return <Dialog open={open} compact title={tr('Response settings')} onClose={onClose} actions={<Btn onClick={onClose}>{tr('Done')}</Btn>}>
    <div className="stack">
    <p className="small muted">{tr(served ? 'Cereb sets each answer itself, from your request and from what your feedback taught it. Here is what the last answer of this chat received.' : 'Cereb sets each answer itself, from your request and from what your feedback taught it. These settings will appear with the first answer.')}</p>
    {served && servedRows(served).map(row => <div className="row row--between" key={row.label}>
      <span className="strong">{tr(row.label)}</span>
      <span>{typeof row.value === 'number' ? row.value.toLocaleString(localeTag(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : tr(row.value)}{row.note && <span className="small muted"> · {tr(row.note)}</span>}</span>
    </div>)}
    </div>
  </Dialog>;
}
