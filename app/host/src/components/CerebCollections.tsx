/** Cereb (patch 0064): the collections in the sidebar, and the one question Cereb asks about them. */
import { useEffect, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { gesture, getCollections, grouped, question, refreshCollections, watchCollections, type Collections } from '../lib/cereb-collections';
import { relTimeShort } from '../lib/format';
import { href } from '../lib/router';
import { sessionTitle } from '../lib/session-title';
import type { Session } from '../lib/types';
import { Btn, Dialog, Icon, IconBtn } from './ui';

const EVERY_MS = 120_000;

/** The collections, read again when the page is shown and every two minutes; never asked for when ``wanted`` is false. */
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

export function CerebCollections({ sessions, kept, active, onOpen, onMenu }: {
    sessions: Session[]; kept: Collections; active: string | null; onOpen: (id: string) => void; onMenu: (id: string, trigger: HTMLElement) => void;
}) {
    const [closed, setClosed] = useState<Record<string, boolean>>({});
    const [naming, setNaming] = useState<{ id: string; name: string } | null>(null);
    const groups = grouped(sessions, kept), asked = question(sessions, kept);
    const about = asked && sessions.find((s) => s.id === asked.chat);
    if (!groups.length && !about && !kept.undo) return null;
    const rename = () => { if (naming?.name.trim()) void gesture({ action: 'rename', collection: naming.id, name: naming.name.trim() }); setNaming(null); };
    return <div className="ws__group cereb-collections">
        {asked && about ? <div className="cereb-collections__ask" role="group" aria-label="Rangement proposé">
            <p className="small">Ranger « {sessionTitle(about)} » dans <strong>{asked.name}</strong> ?</p>
            <div className="row">
                <Btn onClick={() => void gesture({ action: 'accept', chat: asked.chat })}>Oui</Btn>
                <Btn onClick={() => void gesture({ action: 'refuse', chat: asked.chat })}>Non</Btn>
            </div>
        </div> : null}
        {groups.map((group) => <div key={group.id}>
            <div className="ws__row">
                <button className="ws__name" aria-expanded={!closed[group.id]} onClick={() => setClosed((c) => ({ ...c, [group.id]: !c[group.id] }))}>
                    <Icon name="chevron" size={14} className={closed[group.id] ? 'ws__chev' : 'ws__chev is-open'}/><span>{group.name}</span>
                </button>
                <IconBtn name="pencil" title={`Renommer la collection ${group.name}`} onClick={() => setNaming({ id: group.id, name: group.name })}/>
            </div>
            {closed[group.id] ? null : <div className="navsessions">{group.sessions.map((s) => {
                const menu = (e: MouseEvent<HTMLElement>) => { e.preventDefault(); onMenu(s.id, e.currentTarget); };
                return <div className="ws__session row" key={s.id}>
                    <a className="navsession" href={href('chat', s.id)} aria-current={active === s.id ? 'page' : undefined} title={sessionTitle(s)} onClick={() => onOpen(s.id)} onContextMenu={menu}>
                        <span className="navsession__title">{sessionTitle(s)}</span><span className="navsession__time">{relTimeShort(s.updatedAt)}</span>
                    </a>
                    <button type="button" className="st-btn st-btn--icon session-overflow" aria-haspopup="menu" aria-label={`Actions pour ${sessionTitle(s)}`} onClick={menu}><Icon name="ellipsis" size={16}/></button>
                </div>;
            })}</div>}
        </div>)}
        {kept.undo ? <button className="ws-view small" onClick={() => void gesture({ action: 'undo' })}>Annuler le dernier rangement</button> : null}
        <Dialog open={!!naming} compact title="Renommer la collection" onClose={() => setNaming(null)} actions={<><Btn onClick={() => setNaming(null)}>Annuler</Btn><Btn variant="primary" disabled={!naming?.name.trim()} onClick={rename}>Enregistrer</Btn></>}>
            <label className="input-field" htmlFor="collection-name"><span>Nom de la collection</span><input className="st-input" id="collection-name" value={naming?.name ?? ''} onChange={(e) => setNaming((n) => n && { ...n, name: e.target.value })}/></label>
        </Dialog>
    </div>;
}

/** The choices of a chat's menu: into each other collection, a new one bearing its title, or out of its own. */
export function CollectionItems({ session, kept, onDone }: { session: Session; kept: Collections; onDone: () => void }) {
    const own = kept.chats[session.id]?.collection;
    const go = (body: Record<string, string>) => { void gesture({ action: 'move', chat: session.id, ...body }); onDone(); };
    return <>
        {kept.collections.filter((c) => c.id !== own).map((c) => <button key={c.id} role="menuitem" className="menu__item" onClick={() => go({ collection: c.id })}><Icon name="folder"/>Ranger dans {c.name}</button>)}
        <button role="menuitem" className="menu__item" onClick={() => go({ name: sessionTitle(session) })}><Icon name="folder-plus"/>Nouvelle collection</button>
        {own ? <button role="menuitem" className="menu__item" onClick={() => go({ collection: '' })}><Icon name="x"/>Retirer de la collection</button> : null}
    </>;
}
