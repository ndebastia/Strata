import { tr } from '../lib/i18n';
import { modelFamilyIcon } from '../lib/model-icons';
import { useEffect, useRef, useState } from 'react';
import { FloatingMenu } from './FloatingMenu';
import { DictationControl } from './DictationControl';
import { CerebCall } from './CerebCall';
import { isRemote, remoteMode } from '../lib/cereb-remote';
import { chatModeOf } from '../lib/cereb-mode';
import { CEREB_AUTO, cerebEffort, onCerebGateway } from '../lib/cereb-effort';
import { ModeDuotoneIcon } from './ModeDuotoneIcon';
import { Btn, Dialog, Icon, ErrorNotice, type IconName } from './ui';
import { MOD } from '../lib/commands';
import { newSession, pushToast, setChatDefaults, setChatPreferences, useStore } from '../lib/store';
import { attachedText, moveNewDraft } from '../lib/cereb-attachments';
import { artifactFromUrl, type PreviewArtifact } from '../lib/artifacts';
import type { ChatMode, Session } from '../lib/types';
import { attachChatPhoto } from '../lib/chat-photos';
import { uploadChatFile, FILE_ACCEPT, MAX_ATTACH_BYTES, MAX_ATTACH_HERE_BYTES } from '../lib/chat-attach-file';
import { useNative } from '../lib/native';
import { QWEN4_EFFORT_MENU, QWEN4_DEFAULT_EFFORT_MENU, isQwen4Model } from '../lib/qwen4';
import { GLIMMER_EFFORT_MENU, GLIMMER_DEFAULT_EFFORT_MENU } from '../lib/glimmer-catalog';
import { pictureStatus } from '../lib/pictures';
import { busyDropKind } from '../lib/busy-drop';
const modes: {
    value: ChatMode;
    icon: IconName;
    label: string;
    hint: string;
}[] = ([
    // Cereb patch 0057: Manual and Auto, as Claude offers them (operator, 2026-12-21).
    { value: 'manual', icon: 'shield', label: 'Manual', hint: 'Asks before running a command or changing a file' },
    { value: 'auto', icon: 'bolt', label: 'Auto', hint: 'Works on its own and stops to ask when an action looks risky' },
// Cereb patch 0051: from afar the menu offers the modes the remote filter lets through.
] as const).filter(m => m.value === remoteMode(m.value));
const efforts = ['Off', 'Low', 'Medium', 'High', 'Max'];
const hy4Efforts = ['Off', 'High', 'Max'];
/** Ling-3.2-Air has no thinking levels (any level thinks): Off, or On (sent as High). It does not think in a chat that never chose. */
const lingEfforts = ['Off', 'High'];
/** NemoChonk-Nano-95B-A7B has three effort levels, low / high / max (its tekken.json settings), and an Off that leaves the setting out. A chat that never chose starts on High, the model's own default. */
const nemoEfforts = ['Off', 'Low', 'High', 'Max'];
/** Qwen4-35B-A3B has four effort levels, never collapsed: Off, Low, High, X-High (src/lib/qwen4.ts). A chat that never chose starts on High, the model's own default. */
const qwen4Efforts = QWEN4_EFFORT_MENU;
/** The most tokens a reply may spend thinking (the server's reasoning_budget_tokens); 0 = no limit. */
const THINKING_BUDGETS: [number, string][] = [[0, 'No limit'], [2048, '2K'], [8192, '8K'], [32768, '32K']];
const textTypes = /\.(txt|md|markdown|csv|tsx?|jsx?|py|json|css|rs|go|sh|html?|ya?ml|toml|xml|log)$/i;
/** Cereb patch 0056: documents saved to the chat's folder and read there by Cereb's read_document. */
const DOCUMENT = /\.(pdf|docx?|docm|xlsx?|xlsm|pptx?|pptm|odt|ods|odp|rtf|epub|mobi|azw3?|cb[zr7t]|eml|zip|tsv)$/i;
const photoTypes = /\.(png|jpe?g|webp|gif|svg|bmp|heic|heif)$/i;
const isPhoto = (file: File) => file.type.startsWith('image/') || photoTypes.test(file.name);
const photoErrors = new Set([
    'Attach a PNG, JPEG or WebP picture. Other images can be opened in preview.',
    'Attach up to three pictures per message.',
    'Choose a picture smaller than 2 MB.',
    'Could not store this picture. Check browser storage.',
    'This picture could not be saved.',
]);
export function ComposerControls({ session, onPreview, onAttach, onAttachFile, onError, onSlash, streaming, draft, onDraft }: {
    draft: string;
    onDraft: (text: string) => void;
    session: Session | null;
    onPreview: (a: PreviewArtifact) => void;
    streaming: boolean;
    onAttach: (name: string, text: string) => void;
    onAttachFile?: (file: { name: string; kind: 'pdf' }, chatId: string) => void;
    onError: (error: string) => void;
    onSlash: () => void;
}) {
    const remoteModel = useStore(s => s.remoteModel);
    const defaultMode = useStore(s => s.chatDefaults.mode);
    const defaultThinking = useStore(s => s.chatDefaults.thinking);
    const native = useNative();
    const nativeModel = native?.instances.find(i => i.id === native.defaultId);
    const [toolsOpen, setToolsOpen] = useState(false);
    const library = useStore(s => s.library);
    const loaded = library?.variants.find(v => v.id === library.loaded);
    const remote = useStore(s => s.remoteModel), providers = useStore(s => s.providers);
    const apiModel = providers?.connections.find(c => c.id === remote?.connectionId)?.models.find(m => m.id === remote?.modelId);
    const [menu, setMenu] = useState(false), [preferences, setPreferences] = useState<'mode' | 'thinking' | null>(null), [reading, setReading] = useState(false);

    // The mode menu prints 1–3 beside its rows. They were decoration: make those
    // keys pick the mode while the menu is open, and leave modified keys to the app.
    useEffect(() => {
        if (preferences !== 'mode')
            return;
        const onKey = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey)
                return;
            const option = modes[Number(event.key) - 1];
            if (!option)
                return;
            event.preventDefault();
            setChatPreferences(session?.id, { mode: option.value });
            setChatDefaults({ mode: option.value });
            setPreferences(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [preferences, session?.id]);
    const [urlOpen, setUrlOpen] = useState(false), [url, setUrl] = useState(''), [error, setError] = useState('');
    const files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null), previewFile = useRef<HTMLInputElement>(null);
    const trigger = useRef<HTMLButtonElement>(null), modeTrigger = useRef<HTMLButtonElement>(null), thinkingTrigger = useRef<HTMLButtonElement>(null);
    const attachLatest = useRef(onAttach);
    attachLatest.current = onAttach;
    const addFilesLatest = useRef<(files: File[]) => Promise<void>>(async () => { });
    // A model on an API takes a reasoning effort when its provider says it can think (OpenRouter's model list); otherwise the provider decides.
    const apiOnlyDefault = !!apiModel && apiModel.thinks !== true;
    const pictures = pictureStatus(native, remoteModel, providers);
    const isHy4Active = (!remoteModel && !!nativeModel && (nativeModel.arch === 'hy4flash' || /^hy4-flash/i.test(nativeModel.model) || /^hy4-flash/i.test(nativeModel.apiModelId ?? ''))) || (!!apiModel && /^hy4-flash/i.test(apiModel.id));
    const isInklingActive = (!remoteModel && !!nativeModel && (nativeModel.arch === 'inkling2_loop' || /^inkling-2-mini/i.test(nativeModel.model) || /^inkling-2-mini/i.test(nativeModel.apiModelId ?? ''))) || (!!apiModel && /^inkling-2-mini/i.test(apiModel.id));   // Inkling's default level is Low (0.2.21)
    const isLingActive = (!remoteModel && !!nativeModel && (nativeModel.arch === 'ling32' || /^ling-3\.2-air/i.test(nativeModel.model) || /^ling-3\.2-air/i.test(nativeModel.apiModelId ?? ''))) || (!!apiModel && /^ling-3\.2-air/i.test(apiModel.id));
    const isQwen4Active = (!remoteModel && !!nativeModel && (isQwen4Model(nativeModel.arch, nativeModel.model) || isQwen4Model(null, nativeModel.apiModelId))) || (!!apiModel && /^qwen4-35b-a3b/i.test(apiModel.id));
    const isNemoActive = (!remoteModel && !!nativeModel && (nativeModel.arch === 'nemochonk' || /^nemochonk/i.test(nativeModel.model) || /^nemochonk/i.test(nativeModel.apiModelId ?? ''))) || (!!apiModel && /^nemochonk/i.test(apiModel.id));
    const isGlimmerActive = (!remoteModel && !!nativeModel && (nativeModel.arch === 'muse-glimmer' || /^(?:muse-glimmer|glimmer-)/i.test(nativeModel.model) || /^(?:muse-glimmer|glimmer-)/i.test(nativeModel.apiModelId ?? ''))) || (!!apiModel && /^(?:muse-glimmer|glimmer-)/i.test(apiModel.id));
    const baseEfforts = isGlimmerActive ? GLIMMER_EFFORT_MENU : isNemoActive ? nemoEfforts : isHy4Active ? hy4Efforts : isLingActive ? lingEfforts : isQwen4Active ? qwen4Efforts : efforts;
    // Cereb patch 0058: on the gateway Auto comes first and is the default; from afar the effort is Auto, its button hidden.
    const cerebRoute = !!remoteModel && onCerebGateway(providers?.connections.find(c => c.id === remoteModel.connectionId)?.baseUrl);
    const activeEfforts = cerebRoute ? [CEREB_AUTO, ...baseEfforts] : baseEfforts;
    const mode = modes.find(m => m.value === chatModeOf(session?.preferences?.mode ?? defaultMode)) ?? modes[0];
    const selectedThinking = (isQwen4Active || isGlimmerActive) && !session ? defaultThinking : session?.preferences?.thinking;
    const mappedThinking = (isQwen4Active || isGlimmerActive) && selectedThinking === 'Max' ? 'X-High' : selectedThinking;
    const cerebChoice = cerebRoute ? cerebEffort(mappedThinking, true, isRemote()) : undefined;
    const effort = cerebChoice && activeEfforts.includes(cerebChoice) ? cerebChoice : cerebRoute ? CEREB_AUTO : mappedThinking && activeEfforts.includes(mappedThinking) ? mappedThinking : (isGlimmerActive ? GLIMMER_DEFAULT_EFFORT_MENU : isQwen4Active ? QWEN4_DEFAULT_EFFORT_MENU : isHy4Active ? 'High' : isNemoActive ? 'High' : isInklingActive ? 'Low' : isLingActive ? 'Off' : 'Medium');
    const budget = session?.preferences?.thinkingBudget ?? 0;
    const shortcut = MOD === '⌘' ? '⌘⇧A' : 'Ctrl+Shift+A';
    async function openFile(selected: File | undefined) {
        if (!selected)
            return;
        if (selected.size > 20 * 1024 * 1024) {
            onError('Choose a file smaller than 20 MB.');
            return;
        }
        const isPdf = /\.pdf$/i.test(selected.name), isImage = isPhoto(selected), isTable = /\.csv$/i.test(selected.name), isCode = /\.(tsx?|jsx?|py|json|css|rs|go|sh)$/i.test(selected.name), isHtml = /\.html?$/i.test(selected.name);
        try {
            onPreview({ id: crypto.randomUUID(), kind: isPdf ? 'pdf' : isImage ? 'image' : isTable ? 'table' : isCode ? 'code' : isHtml ? 'website' : 'markdown', title: selected.name, ...(isPdf || isImage ? { url: URL.createObjectURL(selected) } : { content: await selected.text() }) });
        }
        catch {
            onError('Could not read the file.');
        }
    }
    async function addFiles(selected: File[], directory = false) {
        if (!selected.length)
            return;
        setReading(true);
        onError('');
        const texts: string[] = [];
        const notices = new Set<string>();
        let bytes = 0;
        let skipped = 0;
        try {
            let chatId = session?.id;
            for (const file of selected.slice(0, 64)) {
                const path = file.webkitRelativePath || file.name;
                if (directory && /(^|\/)(node_modules|\.git|\.strata)(\/|$)/.test(path)) {
                    skipped++;
                    continue;
                }
                if (!directory && isPhoto(file) && pictures.ok) {
                    try {
                        await attachChatPhoto(file, session?.id);
                    } catch (error) {
                        const message = error instanceof Error && photoErrors.has(error.message) ? error.message : 'Some files could not be read. Try adding them separately.';
                        notices.add(tr(message));
                    }
                    continue;
                }
                // Cereb patch 0056: any document, or a text too big to inline, joins the chat as a PDF does; a new chat is made for it.
                if (!directory && (DOCUMENT.test(file.name) || (textTypes.test(file.name) && file.size > 256 * 1024))) {
                    // Cereb (patch 0108): too big, it was only previewed and nothing said that the assistant did not have it.
                    const most = isRemote() ? MAX_ATTACH_BYTES : MAX_ATTACH_HERE_BYTES;
                    if (file.size > most) {
                        notices.add(tr('“{0}” is over {1} MB: it was not added.', [file.name, most / 1024 / 1024]));
                        continue;
                    }
                    // A PDF goes to the chat's folder and is named in the next message; "Open a file" still previews it.
                    if (!chatId) { chatId = newSession().id; moveNewDraft(chatId); }
                    const saved = await uploadChatFile(file, chatId);
                    if (onAttachFile)
                        onAttachFile({ name: saved.name, kind: 'pdf' }, chatId);
                    else
                        pushToast('success', 'PDF added', `${saved.name} is in this chat. Ask about it in your next message.`);
                    continue;
                }
                if (!directory && (isPhoto(file) || /\.pdf$/i.test(file.name))) {
                    await openFile(file);
                    if (isPhoto(file))
                        onError(`${pictures.ok ? '' : tr(pictures.message)} ${tr('It is open in preview.')}`);
                    continue;
                }
                if (!textTypes.test(file.name) || bytes + file.size > 256 * 1024) {
                    skipped++;
                    continue;
                }
                const text = await file.text();
                if (text.includes('\u0000')) {
                    skipped++;
                    continue;
                }
                bytes += file.size;
                texts.push(attachedText(path, text));
            }
            if (texts.length)
                attachLatest.current(directory ? (selected[0].webkitRelativePath.split('/')[0] || 'Folder') : selected.filter(f => textTypes.test(f.name)).map(f => f.name).join(', '), texts.join('\n\n'));
            skipped += Math.max(0, selected.length - 64);
            if (skipped)
                notices.add(`${skipped} file${skipped === 1 ? ' was' : 's were'} skipped. Add up to 64 text files, with 256 KB of text in total. Photos and PDFs can be opened separately.`);
            if (notices.size)
                onError([...notices].join(' '));
        }
        catch {
            onError('Some files could not be read. Try adding them separately.');
        }
        finally {
            setReading(false);
        }
    }
    addFilesLatest.current = files => addFiles(files);
    useEffect(() => {
        folder.current?.setAttribute('webkitdirectory', '');
        const key = (e: KeyboardEvent) => {
            if (!e.defaultPrevented && (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && !document.querySelector('.dialog-layer') && !streaming && !reading) {
                e.preventDefault();
                files.current?.click();
            }
        };
        const website = () => { setUrlOpen(true); setError(''); };
        const preview = () => previewFile.current?.click();
        const dropped = (e: Event) => {
            const incoming = (e as CustomEvent<File[]>).detail ?? [];
            // Tells a sender that keeps its files until they are taken (a share) that these were.
            if (!streaming && !reading) e.preventDefault();
            if (!streaming && !reading) { void addFilesLatest.current(incoming); return; }
            // #5960: not taken while an answer is written or a file is read; it used to vanish without a word.
            const kind = busyDropKind(incoming);
            if (kind === 'picture') pushToast('warn', tr('Picture not added'), tr('Strata is still busy with this chat. Add the picture again when it is done.'));
            else if (kind === 'file') pushToast('warn', tr('The file was not added'), tr('Try dropping it again.'));
        };
        window.addEventListener('strata:drop-files', dropped);
        window.addEventListener('keydown', key);
        window.addEventListener('strata:open-website', website);
        window.addEventListener('strata:open-preview', preview);
        return () => { window.removeEventListener('strata:drop-files', dropped); window.removeEventListener('keydown', key); window.removeEventListener('strata:open-website', website); window.removeEventListener('strata:open-preview', preview); };
    }, [streaming, reading]);
    return <>
    <Dialog open={toolsOpen} compact title={tr("Enable connected tools?")} onClose={() => setToolsOpen(false)} actions={<><Btn onClick={() => setToolsOpen(false)}>{tr("Keep tools off")}</Btn><Btn variant="primary" onClick={() => { setChatPreferences(session?.id, mode.value === 'chat' || mode.value === 'plan' ? { useTools: true, mode: 'manual' } : { useTools: true }); setToolsOpen(false); }}>{tr("Enable tools")}</Btn></>}><p>{tr("Connected servers can act on the resources you configured. Calls run automatically when the model chooses them, and their results appear in chat.")}</p><p className="small muted">{tr(mode.value === 'chat' || mode.value === 'plan' ? "This switches this conversation to Ask first mode. Servers:" : "Uses your current conversation mode. Servers:")}{' '}{tr((nativeModel?.metrics?.mcp?.servers ?? []).map((s: any) => s.name).join(', '))}.</p></Dialog>
    <input ref={files} type="file" multiple hidden accept={FILE_ACCEPT} onChange={e => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}/>
    <input ref={folder} type="file" multiple hidden onChange={e => { void addFiles(Array.from(e.target.files ?? []), true); e.target.value = ''; }}/>
    <input ref={previewFile} type="file" hidden onChange={e => { void openFile(e.target.files?.[0]); e.target.value = ''; }}/>
    <button ref={trigger} className="composer-add" aria-label={tr("Add or open")} title={tr("Add or open")} disabled={reading || streaming} aria-haspopup="menu" aria-expanded={menu} onClick={() => { setPreferences(null); setMenu(v => !v); }}><Icon name="plus" size={20}/></button>
    {isRemote() ? null : <button ref={thinkingTrigger} className="composer-choice composer-effort" disabled={apiOnlyDefault} title={tr(apiOnlyDefault ? "Reasoning uses the API provider’s defaults." : undefined)} aria-label={tr("Reasoning effort: {0}", [apiOnlyDefault ? tr('Provider default') : tr(effort)])} aria-haspopup="menu" aria-expanded={preferences === 'thinking'} onClick={() => { setMenu(false); setPreferences(v => v === 'thinking' ? null : 'thinking'); }}><Icon name="thinking" size={15}/><span>{tr(apiOnlyDefault ? 'Default' : effort === CEREB_AUTO ? 'Auto reasoning' : effort)}</span><Icon name="chevron" size={12}/></button>}
    <button ref={modeTrigger} className="composer-choice composer-mode" aria-label={tr("Mode: {0}", [tr(mode.label)])} aria-haspopup="menu" aria-expanded={preferences === 'mode'} onClick={() => { setMenu(false); setPreferences(v => v === 'mode' ? null : 'mode'); }}><ModeDuotoneIcon mode={mode.value} size={15}/><span>{tr(mode.label)}</span><Icon name="chevron" size={12}/></button>
    <span className="spacer"/>
    {tr(!remoteModel && nativeModel?.metrics?.mcp?.servers?.length ? <button className="composer-choice" aria-label={tr("Use connected MCP tools")} aria-pressed={session?.preferences?.useTools === true} onClick={() => session?.preferences?.useTools ? setChatPreferences(session.id, { useTools: false }) : setToolsOpen(true)}><Icon name="skills" size={16}/>{tr("Tools")}{tr(session?.preferences?.useTools ? ' on' : '')}</button> : null)}
    <DictationControl draft={draft} onDraft={onDraft} sessionId={session?.id} disabled={streaming}/>
    <CerebCall sessionId={session?.id} streaming={streaming}/>
    {tr(menu ? <FloatingMenu anchor={trigger.current} title={tr("Add or open")} width={292} onClose={() => setMenu(false)}>
      <button role="menuitem" className="menu__item" onClick={() => { setMenu(false); files.current?.click(); }}><Icon name="attach"/><span>{tr("Add files or photos")}</span><kbd className="menu-shortcut">{tr(shortcut)}</kbd></button>
      <button role="menuitem" className="menu__item" onClick={() => { setMenu(false); folder.current?.click(); }}><Icon name="folder-plus"/>{tr("Add folder")}</button>
      <button role="menuitem" className="menu__item" onClick={() => { setMenu(false); onSlash(); }}><span className="slash-command-icon" aria-hidden="true">/</span>{tr("Slash commands")}</button>
    </FloatingMenu> : null)}
    {tr(preferences ? <FloatingMenu anchor={preferences === 'mode' ? modeTrigger.current : thinkingTrigger.current} title={tr(preferences === 'mode' ? 'Mode' : 'Reasoning effort')} width={preferences === 'mode' ? 364 : 280} onClose={() => setPreferences(null)}>
      {tr(preferences === 'mode' ? <>{tr(modes.map((option, index) => <button key={option.value} role="menuitemradio" aria-checked={mode.value === option.value} className="menu__item composer-mode-option" onClick={() => { setChatPreferences(session?.id, { mode: option.value }); setChatDefaults({ mode: option.value }); setPreferences(null); }}><span className="composer-mode-icon" aria-hidden="true"><ModeDuotoneIcon mode={option.value} size={21}/></span><span className="composer-mode-copy"><strong>{tr(option.label)}</strong><small>{tr(option.hint)}</small></span>{tr(mode.value === option.value ? <Icon name="check" size={16} className="composer-mode-check"/> : null)}<kbd className="menu-shortcut">{tr(index + 1)}</kbd></button>))}</> : <><div className="reasoning-menu-model"><Icon name={apiModel ? 'link' : modelFamilyIcon(loaded?.family ?? nativeModel?.label)} size={18}/><strong>{tr(apiModel?.name ?? (nativeModel && nativeModel.status === 'ready' ? nativeModel.label : null) ?? loaded?.family ?? 'No model loaded')}</strong></div><p className="composer-menu-heading">{tr("Reasoning effort")}</p>{tr(activeEfforts.map(option => <button key={option} role="menuitemradio" aria-checked={effort === option} className="menu__item" onClick={() => { setChatPreferences(session?.id, { thinking: option }); setPreferences(null); }}>{tr(option)}<span className="spacer"/>{tr(effort === option ? <Icon name="check" size={16}/> : null)}</button>))}{tr(apiModel ? null : <details className="disclosure" open={budget !== 0}><summary className="composer-menu-heading">{tr("Token limit")}</summary>{tr(THINKING_BUDGETS.map(([value, label]) => <button key={value} role="menuitemradio" aria-checked={budget === value} disabled={effort === 'Off'} className="menu__item" onClick={() => { setChatPreferences(session?.id, { thinkingBudget: value }); setPreferences(null); }}>{tr(label)}<span className="spacer"/>{tr(budget === value ? <Icon name="check" size={16}/> : null)}</button>))}</details>)}</>)}
    </FloatingMenu> : null)}

    <Dialog open={urlOpen} title={tr("Open a website")} onClose={() => setUrlOpen(false)} actions={<><Btn onClick={() => setUrlOpen(false)}>{tr("Cancel")}</Btn><Btn variant="primary" disabled={!url.trim()} onClick={() => {
                const a = artifactFromUrl(url.trim());
                if (!a || !/^https?:\/\//i.test(url.trim())) {
                    setError('Enter a full http:// or https:// address.');
                    return;
                }
                onPreview(a);
                setUrlOpen(false);
                setUrl('');
            }}>{tr("Open preview")}</Btn></>}><div className="form-stack"><label className="input-field"><span>{tr("Website address")}</span><input className="st-input" type="url" aria-invalid={!!error} value={url} onChange={e => { setUrl(e.target.value); setError(''); }} placeholder={tr("https://example.com")}/></label>{tr(error ? <ErrorNotice message={error}/> : null)}</div></Dialog>
  </>;
}
