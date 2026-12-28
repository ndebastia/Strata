import { tr } from '../lib/i18n';
import { pageIsOnThisComputer } from '../lib/folder-pick';
import { Btn, Select, type IconName } from './ui';
import { CHAT_BUDGET_CHOICES, CHAT_EFFORT_CHOICES, moveWorkspace, pickWorkspace, setChatDefaults, useStore } from '../lib/store';

/** The composer's own names, so a default and the chat's own menu never show two words for one thing. */
const MODES: { value: string; label: string; icon: IconName }[] = [
  { value: 'manual', label: 'Manual', icon: 'shield' },   // Cereb patch 0057
  { value: 'auto', label: 'Auto', icon: 'bolt' },
];
const MODE_ICON: Record<string, IconName> = Object.fromEntries(MODES.map(m => [m.value, m.icon]));
const BUDGET_LABELS: Record<number, string> = { 0: 'No limit', 2048: '2K', 8192: '8K', 32768: '32K' };

/** What every new conversation starts with (Settings → General). Each chat can still be changed inside itself. */
export function ChatDefaultsSetting() {
  const defaults = useStore(s => s.chatDefaults);
  const root = useStore(s => s.workspaces[0]);   // Cereb patch 0098: where a chat in no folder works
  return <div className="chat-defaults-grid">
    <div className="chat-defaults-row"><span className="xs muted">{tr("What a new chat may do")}</span><Select ariaLabel={tr("What a new chat may do")} value={defaults.mode} optionIcon={v => MODE_ICON[v] ?? 'chat'} options={MODES.map(m => ({ value: m.value, label: tr(m.label) }))} onChange={mode => setChatDefaults({ mode: mode as typeof defaults.mode })} /></div>
    <div className="chat-defaults-row"><span className="xs muted">{tr("How deeply a new chat thinks")}</span><Select ariaLabel={tr("How deeply a new chat thinks")} value={defaults.thinking} options={CHAT_EFFORT_CHOICES.map(e => ({ value: e, label: tr(e) }))} onChange={thinking => setChatDefaults({ thinking })} /></div>
    <div className="chat-defaults-row"><span className="xs muted">{tr("How long a new chat's answer may be")}</span><Select ariaLabel={tr("How long a new chat's answer may be")} value={String(defaults.thinkingBudget)} options={CHAT_BUDGET_CHOICES.map(v => ({ value: String(v), label: tr(BUDGET_LABELS[v]) }))} onChange={value => setChatDefaults({ thinkingBudget: Number(value) })} /></div>
    {root && pageIsOnThisComputer(window.location.hostname) ? <div className="chat-defaults-row"><span className="xs muted">Où travaille une conversation sans dossier</span><Btn title={root.path} icon="folder" onClick={() => void pickWorkspace(root.path).then(path => path ? moveWorkspace(root.id, path) : undefined)}>{root.path.split(/[\\/]/).filter(Boolean).at(-1) ?? root.path}</Btn></div> : null}
  </div>;
}
