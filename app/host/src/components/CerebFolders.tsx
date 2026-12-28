/** Cereb (patch 0098): the folders of the sidebar, and the one question Cereb asks about them. The rules are in `lib/cereb-folders`. */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { gesture, getCollections, refreshCollections, watchCollections, type Collections } from '../lib/cereb-collections';
import { folderOfChat, foldersOf, placing, question, type Folder } from '../lib/cereb-folders';
import { isRemote } from '../lib/cereb-remote';
import { pageIsOnThisComputer } from '../lib/folder-pick';
import { sessionTitle } from '../lib/session-title';
import { addWorkspace, go, moveSession, moveWorkspace, newSession, pickWorkspace, pushToast, removeWorkspace, renameWorkspace, setActiveWorkspace, setNavOpen } from '../lib/store';
import type { Session, Workspace } from '../lib/types';
import { Btn, Dialog, Icon, IconBtn } from './ui';

const EVERY_MS = 120_000, SHOWN = 20;
/** The folder being written in the dialog; without an id, a new one, which takes `chat` in when it is made for one. */
export type FolderEdit = { id?: string; name: string; path?: string; chat?: string };

/** What the gateway keeps, read again when the page is shown and every two minutes; never asked for when `wanted` is false. */
export function useCollections(wanted: boolean): Collections {
    const kept = useSyncExternalStore(watchCollections, getCollections);
    useEffect(() => {
        if (!wanted) return;
        const read = () => { if (!document.hidden) void refreshCollections(); };
        read();
        const timer = setInterval(read, EVERY_MS);
        document.addEventListener('visibilitychange', read);
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange', read); };
    }, [wanted]);
    return kept;
}

/** One gesture, and a word when the gateway did not keep it. */
async function done(body: Record<string, string>): Promise<boolean> {
    const kept = await gesture(body);
    if (!kept) pushToast('error', 'Rien n’a changé', 'Cereb n’a pas pu ranger. Réessaie dans un instant.');
    return kept;
}

/** A new chat inside a folder, working in its place when it has one. */
function startIn(folder: Folder, workspaces: Workspace[]) {
    const place = folder.path ? folder.id : workspaces[0]?.id;
    if (place) setActiveWorkspace(place);
    const chat = newSession();
    // Told for a folder of the disk too, and quietly: the chat is there already, and Cereb must not tidy it away.
    void (folder.path ? gesture({ action: 'move', chat: chat.id, collection: '' }) : done({ action: 'move', chat: chat.id, collection: folder.id }));
    setNavOpen(false);
    go('chat', chat.id);
}

export function CerebFolders({ sessions, workspaces, kept, row, onAll, onEdit }: {
    sessions: Session[]; workspaces: Workspace[]; kept: Collections; row: (session: Session) => ReactNode; onAll: () => void; onEdit: (folder: FolderEdit) => void;
}) {
    const [closed, setClosed] = useState<Record<string, boolean>>({});
    const folders = foldersOf(workspaces, kept), asked = question(sessions, workspaces, kept);
    const about = asked && sessions.find((s) => s.id === asked.chat), beside = asked?.with && sessions.find((s) => s.id === asked.with);
    const known = asked && folders.some((f) => f.name.toLowerCase() === asked.name.toLowerCase());
    if (!folders.length && !about && !kept.undo) return null;
    return <div className="ws__group cereb-folders">
        {asked && about ? <div className="cereb-folders__ask" role="group" aria-label="Rangement proposé">
            <p className="small">Ranger « {sessionTitle(about)} »{beside && !known ? <> et « {sessionTitle(beside)} »</> : null} dans {known ? 'le dossier' : 'un nouveau dossier'} <strong>{asked.name}</strong> ?</p>
            <div className="row">
                <Btn onClick={() => void done({ action: 'accept', chat: asked.chat })}>Oui</Btn>
                <Btn onClick={() => void done({ action: 'refuse', chat: asked.chat })}>Non</Btn>
            </div>
        </div> : null}
        {folders.map((folder) => {
            const chats = sessions.filter((s) => folderOfChat(s, workspaces, kept) === folder.id), open = !closed[folder.id];
            return <div key={folder.id}>
                <div className="ws__row">
                    <button className="ws__name" aria-expanded={open} onClick={() => setClosed((c) => ({ ...c, [folder.id]: open }))}>
                        <Icon name="chevron" size={14} className={open ? 'ws__chev is-open' : 'ws__chev'}/><Icon name="folder" size={17}/><span title={folder.path ?? folder.name}>{folder.name}</span>
                    </button>
                    <IconBtn name="new-chat" title={`Nouvelle conversation dans ${folder.name}`} onClick={() => startIn(folder, workspaces)}/>
                    <IconBtn name="pencil" title={`Modifier le dossier ${folder.name}`} onClick={() => { setNavOpen(false); onEdit(folder); }}/>
                </div>
                {open ? <div className="navsessions">
                    {chats.slice(0, SHOWN).map(row)}
                    {chats.length ? null : <p className="small muted ws__empty">Vide</p>}
                    {chats.length > SHOWN ? <button className="ws-view small" onClick={onAll}>Voir toutes les conversations</button> : null}
                </div> : null}
            </div>;
        })}
        {kept.undo ? <p className="small muted cereb-folders__undo">{kept.tidied ? `Cereb a rangé ${kept.tidied} conversation${kept.tidied > 1 ? 's' : ''}${kept.recast ? `, dont ${kept.recast} par fusion ou fractionnement` : ''}. ` : 'Rangement fait. '}<button className="ws-view small" onClick={() => void done({ action: 'undo' })}>Annuler</button></p> : null}
    </div>;
}

/** Make a folder, rename it or remove it. A place on the disk is optional, and only chosen on the computer itself. */
export function FolderDialog({ edit, workspaces, kept, sorts, onChange, onClose }: {
    edit: FolderEdit; workspaces: Workspace[]; kept: Collections; sorts: boolean; onChange: (folder: FolderEdit) => void; onClose: () => void;
}) {
    const here = !isRemote() && pageIsOnThisComputer(window.location.hostname);
    const name = edit.name.trim(), twin = foldersOf(workspaces, kept).some((f) => f.id !== edit.id && f.name.toLowerCase() === name.toLowerCase());
    const save = async () => {
        onClose();
        const before = workspaces.find((w) => w.id === edit.id);
        if (before && edit.path) {
            if (name !== before.name) await renameWorkspace(before.id, name);
            if (edit.path !== before.path) await moveWorkspace(before.id, edit.path);
        } else if (edit.id) await done({ action: 'rename', collection: edit.id, name });
        else if (edit.path) {
            const made = await addWorkspace(edit.path, name);
            if (made && edit.chat && moveSession(edit.chat, made)) void gesture({ action: 'move', chat: edit.chat, collection: '' });
        } else await done(edit.chat ? { action: 'move', chat: edit.chat, name } : { action: 'new', name });
    };
    const remove = () => { onClose(); void (edit.path ? removeWorkspace(edit.id!) : done({ action: 'remove', collection: edit.id! })); };
    const choose = async () => {
        const path = await pickWorkspace(edit.path);
        if (path) onChange({ ...edit, path, name: name || path.split(/[\\/]/).filter(Boolean).at(-1) || '' });
    };
    return <Dialog open compact title={edit.id ? 'Modifier le dossier' : 'Nouveau dossier'} onClose={onClose} actions={<>
        {edit.id ? <Btn variant="danger" onClick={remove} title="Supprimer le dossier">Supprimer</Btn> : null}
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" disabled={!name || twin || (!edit.path && !sorts)} onClick={() => void save()}>{edit.id ? 'Enregistrer' : 'Créer'}</Btn>
    </>}>
        <div className="cereb-folders__form">
        <label className="input-field" htmlFor="folder-name"><span>Nom</span><input className="st-input" id="folder-name" maxLength={40} value={edit.name} onChange={(e) => onChange({ ...edit, name: e.target.value })}/></label>
        {twin ? <p className="small" role="alert">Un dossier porte déjà ce nom.</p> : null}
        {edit.path || here && !edit.id ? <div className="input-field"><span>Où Cereb travaille{edit.id ? '' : ' (facultatif)'}</span>
            {edit.path ? <code className="small" style={{ overflowWrap: 'anywhere' }}>{edit.path}</code> : null}
            {!here ? null : <Btn onClick={() => void choose()}>{edit.path ? 'Choisir un autre emplacement' : 'Choisir un emplacement'}</Btn>}
        </div> : null}
        <p className="small muted">{edit.path ? 'Cereb lit et écrit ici les fichiers dont tu parles dans ce dossier. Les conversations elles-mêmes n’y sont pas gardées.' : 'Sans emplacement, le dossier sert seulement à ranger.'}</p>
        {edit.id ? <p className="small muted">Supprimer le dossier remet ses conversations dans la liste. Aucune conversation et aucun fichier n’est effacé.</p> : null}
        </div>
    </Dialog>;
}

/** The choices of a chat's menu: into another folder, a new one, or out of its own. */
export function FolderItems({ session, workspaces, kept, sorts, busy, onDone, onEdit }: {
    session: Session; workspaces: Workspace[]; kept: Collections; sorts: boolean; busy: boolean; onDone: () => void; onEdit: (folder: FolderEdit) => void;
}) {
    const own = folderOfChat(session, workspaces, kept);
    const put = async (folder: string | null) => {
        onDone();
        const { gesture: body, workspace } = placing(session, folder, workspaces, kept);
        // Out of a folder that only sorts, the gateway must have done its part; between places of the disk the host is enough.
        const sorted = kept.collections.some((c) => c.id === own);
        if (await (workspace && !sorted ? gesture(body).then(() => true) : done(body)) && workspace) moveSession(session.id, workspace);
    };
    const held = busy ? 'Cereb répond dans cette conversation : attends la fin pour la déplacer.' : undefined;
    return <>
        {foldersOf(workspaces, kept).filter((f) => f.id !== own).map((f) => <button key={f.id} role="menuitem" className="menu__item" disabled={busy} title={held ?? f.path} onClick={() => void put(f.id)}><Icon name="folder"/>Ranger dans {f.name}</button>)}
        {sorts ? <button role="menuitem" className="menu__item" disabled={busy} title={held} onClick={() => { onDone(); setNavOpen(false); onEdit({ name: '', chat: session.id }); }}><Icon name="folder-plus"/>Ranger dans un nouveau dossier</button> : null}
        {own ? <button role="menuitem" className="menu__item" disabled={busy} title={held} onClick={() => void put(null)}><Icon name="x"/>Sortir du dossier</button> : null}
    </>;
}
