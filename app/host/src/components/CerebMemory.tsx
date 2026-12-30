import { Pill } from './cereb-ui';
import { useState } from 'react';
import { frText, Section, truncate } from './Cognition';
import { Btn, Empty, Seg } from './ui';
import { useImeKeys } from '../lib/ime-keys';
import { isDaily } from '../lib/cereb-remote';
import { asArr, asObj, baseName, dim, getJson, type Json, mono, Notice, num, timeOfDay, txt, useAction, useRoute } from './CerebKit';

/**
 * Cereb (patch 0004), view "Mémoire": what Cereb knows about the operator and the means to
 * correct it. One line of figures, then three open sections (identity, keep and search,
 * sessions); the worker's notes and the provenance stay closed and load only when opened.
 */
export function CerebMemory() {
    const [state, reloadState] = useRoute('/api/state', 30000);
    const [limit, setLimit] = useState(5);
    const [memory, reloadMemory] = useRoute(`/api/memory?limit=${limit}`, 0);
    const { busy, notice, act } = useAction(() => { reloadMemory(); reloadState(); });
    const stats = asObj(state?.memory);
    const hidden = num(asObj(memory).hidden) ?? 0;
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {state === null ? <div style={dim}>chargement…</div> : state.unreachable ? <div style={dim}>la passerelle ne répond pas</div> : <MemoryFigures stats={stats} />}
            <Section id="memory-identity" title="Ce que Cereb sait de vous" sub={`il le lit avant chaque réponse${isDaily() ? '' : ' ; retirez ou corrigez une ligne ci-dessous'}`} defaultOpen>
                <IdentityList view={memory} busy={busy} onRetire={(key) => { void act('retrait', '/api/memory/identity', { key, retire: true }); }} />
                {isDaily() ? null : <IdentityFix busy={busy} onFix={(key, value) => act('identité', '/api/memory/identity', { key, value })} />}
            </Section>
            <Section id="memory-keep" title={isDaily() ? 'Chercher' : 'Retenir et chercher'} sub={isDaily() ? 'une recherche dans toute la mémoire' : 'un fait à retenir, une recherche dans toute la mémoire'} defaultOpen>
                <KeepAndSearch busy={busy} onKeep={(text, kind) => act('retenir', '/api/memory/remember', { text, kind })} />
            </Section>
            <Notice text={notice} />
            <Section id="memory-sessions" title="Conversations récentes"
                sub={`ouvrez-en une pour lire ce que Cereb en a gardé${hidden > 0 ? ` · ${hidden} sans échange, non montrées` : ''}`}
                defaultOpen>
                <SessionsRow view={memory} limit={limit} onMore={() => setLimit((current) => Math.min(100, current * 5))} />
            </Section>
            <Section id="memory-notes" title="Notes de Cereb" sub="ce qu'il s'écrit pendant ses études : des pistes, pas des preuves" defaultOpen={false}>
                <NotesRow />
            </Section>
            <Section id="memory-components" title="D'où vient chaque fait" sub="sa valeur, ses sources, son historique et les contradictions" defaultOpen={false}>
                <ComponentsRow />
            </Section>
        </div>
    );
}

const count = (value: unknown): string => (num(value) ?? 0).toLocaleString('fr-FR');

/** The memory's size in one line; the rows under the embedding floor never get a vector, so they are said apart. */
function MemoryFigures({ stats }: { stats: Json }) {
    const short = (num(stats.experience) ?? 0) - (num(stats.vectors) ?? 0) - (num(stats.pending) ?? 0);
    const since = typeof stats.oldest === 'number' ? ` · depuis le ${new Date(stats.oldest * 1000).toLocaleDateString('fr-FR')}` : '';
    return (
        <div style={{ ...dim, fontSize: 13 }}
            title={`${baseName(stats.db)} · ${baseName(stats.embed_model)}${short > 0 ? ` · ${short.toLocaleString('fr-FR')} expériences trop courtes pour un vecteur` : ''} · une session close d'au moins 4 échanges est résumée au repos ; les échanges ne sont jamais effacés`}>
            {`${count(stats.experience)} expériences · ${count(stats.pending)} à indexer · ${count(stats.facts)} faits · ${count(stats.documents)} documents · ${txt(stats.sessions_summarised ?? '—')}/${txt(stats.sessions_eligible ?? '—')} conversations résumées${since}`}
        </div>
    );
}

function IdentityFix({ busy, onFix }: { busy: boolean; onFix: (key: string, value: string) => Promise<boolean> }) {
    const [key, setKey] = useState('prénom');
    const [value, setValue] = useState('');
    return (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
            <span className="small muted">corriger</span>
            <input className="st-input" style={{ width: 120 }} value={key} onChange={(event) => setKey(event.target.value)} placeholder="quoi (prénom)" aria-label="clé d'identité" />
            <input className="st-input" style={{ flex: '1 1 140px' }} value={value} onChange={(event) => setValue(event.target.value)} placeholder="valeur" aria-label="valeur d'identité" />
            <Btn size="sm" disabled={busy || !key.trim() || !value.trim()} onClick={() => { void onFix(storeKey(key), value).then((ok) => { if (ok) setValue(''); }); }}>Corriger</Btn>
        </div>
    );
}

function KeepAndSearch({ busy, onKeep }: { busy: boolean; onKeep: (text: string, kind: string) => Promise<boolean> }) {
    const ime = useImeKeys();
    const [note, setNote] = useState('');
    const [kind, setKind] = useState('note');
    const [query, setQuery] = useState('');
    const [hits, setHits] = useState<Json | null>(null);
    const [searching, setSearching] = useState(false);
    const search = async () => {
        setSearching(true);
        try {
            setHits(await getJson(`/api/memory/search?q=${encodeURIComponent(query)}`));
        } catch {
            setHits({ ok: false, error: 'passerelle indisponible' });
        } finally {
            setSearching(false);
        }
    };
    return (
        <div style={{ display: 'grid', gap: 8 }}>
            {isDaily() ? null : <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <Seg value={kind} onChange={setKind} ariaLabel="type de fait"
                    options={[{ value: 'note', label: 'note' }, { value: 'fait', label: 'fait' }, { value: 'preference', label: 'préférence' }]} />
                <input className="st-input" style={{ flex: '1 1 160px' }} value={note} onChange={(event) => setNote(event.target.value)} placeholder="ce qu'il faut retenir" aria-label="fait à retenir" />
                <Btn size="sm" disabled={busy || !note.trim()} onClick={() => { void onKeep(note, kind).then((ok) => { if (ok) setNote(''); }); }}>Retenir</Btn>
            </div>}
            <div style={{ display: 'flex', gap: 6 }}>
                <input className="st-input" style={{ flex: 1 }} value={query} onChange={(event) => setQuery(event.target.value)}
                    {...ime.events} onKeyDown={(event) => { if (ime.owns(event)) return; if (event.key === 'Enter' && query.trim()) { void search(); } }}
                    placeholder="chercher dans la mémoire" aria-label="recherche mémoire" />
                <Btn size="sm" disabled={searching || !query.trim()} onClick={() => { void search(); }}>Chercher</Btn>
            </div>
            {hits ? (
                asArr<Json>(hits.hits).length ? (
                    <div style={{ maxHeight: '38vh', overflowY: 'auto' }}>
                        {asArr<Json>(hits.hits).map((hit, index) => (
                            <div key={index} style={{ ...dim, fontSize: 12, padding: '3px 0', borderTop: '1px solid var(--st-line-soft)' }}>
                                <strong>{txt(hit.kind)}</strong>{' '}
                                <span style={{ opacity: 0.7 }}>{typeof hit.when === 'number' ? new Date(hit.when * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>{' '}
                                {/* The route serves `snip` (FTS brackets) and `title` for documents, never `text`. */}
                                {truncate([txt(hit.title), String(hit.text ?? hit.snip ?? '').replace(/[[\]]/g, '')].filter(Boolean).join(' · '), 220)}
                            </div>
                        ))}
                    </div>
                ) : <Empty icon="search" title="Aucun résultat" body="Essaie un mot du texte, d'un fait ou d'un document." />
            ) : null}
        </div>
    );
}

function SessionsRow({ view, limit, onMore }: { view: Json | null; limit: number; onMore: () => void }) {
    const [open, setOpen] = useState<Json | null>(null);
    const onOpen = async (id: string) => {
        if (open && txt(asObj(open.session).id) === id) {
            setOpen(null);
            return;
        }
        try {
            setOpen(await getJson(`/api/memory/session?id=${encodeURIComponent(id)}`));
        } catch {
            setOpen({ ok: false, error: 'passerelle indisponible' });
        }
    };
    return <Sessions view={view} limit={limit} open={open} onMore={onMore} onOpen={(id) => { void onOpen(id); }} />;
}

function NotesRow() {
    const [view] = useRoute('/api/memory/notes?limit=20', 0);
    return <MemoryNotes view={view} />;
}

function ComponentsRow() {
    const [view] = useRoute('/api/components', 0);
    return <MemoryComponents view={view} />;
}

/** The keys and the sources are the store's words, in ASCII; the table says them in the person's. */
const keyText = (key: string): string => frText(key.replace(/_/g, ' '));
/** The store's keys are ASCII: `Prénom` and `prenom` are the same line. */
const storeKey = (key: string): string => key.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_');
const sourceText = (source: string): string => (source.startsWith('operateur') ? 'dit par vous' : source.startsWith('agent') ? 'noté par Cereb' : source);

function IdentityList({ view, busy, onRetire }: { view: Json | null; busy: boolean; onRetire: (key: string) => void }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>passerelle indisponible</div>;
    const rows = asArr<Json>(view.identity);
    if (!rows.length) return <div style={dim}>aucune identité enregistrée</div>;
    const history = asArr<Json>(view.identity_history);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <table className="st-table">
                <thead>
                    <tr>
                        <th>quoi</th>
                        <th>valeur</th>
                        <th>appris</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, index) => (
                        <tr key={index}>
                            <td style={{ overflowWrap: 'anywhere' }}>{keyText(txt(row.key))}</td>
                            <td title={txt(row.value)}>{truncate(txt(row.value), 220)}</td>
                            <td className="small muted">{sourceText(txt(row.source))}{row.ts ? ` · ${new Date(Number(row.ts) * 1000).toLocaleDateString('fr-FR')}` : ''}</td>
                            <td>
                                {isDaily() ? null : <Btn size="sm" variant="ghost" disabled={busy} onClick={() => onRetire(txt(row.key))}
                                    title="Retirer ce fait de l'identité servie au modèle (il reste dans l'historique)">retirer</Btn>}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {history.length ? (
                <details className="st-collapse">
                    <summary>historique <span className="muted">({history.length})</span><span className="st-chev">▾</span></summary>
                    <div className="st-collapse__body">
                        {history.slice(0, 12).map((row, index) => (
                            <div key={index} style={{ ...dim, fontSize: 12, padding: '2px 0' }}>
                                {txt(row.key)} = {truncate(txt(row.value), 120)} · {txt(row.source)}
                            </div>
                        ))}
                    </div>
                </details>
            ) : null}
        </div>
    );
}

function Sessions({ view, limit, open, onMore, onOpen }: {
    view: Json | null;
    limit: number;
    open: Json | null;
    onMore: () => void;
    onOpen: (id: string) => void;
}) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>la passerelle ne répond pas</div>;
    const rows = asArr<Json>(view.sessions);
    if (!rows.length) return <div style={dim}>aucune conversation</div>;
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {rows.map((session) => {
                const id = txt(session.id);
                const shown = open && txt(asObj(open.session).id) === id ? asArr<Json>(open.turns) : null;
                const opened = open !== null && open.ok !== false && shown !== null;
                return (
                    <div key={id} style={{ borderTop: '1px solid var(--st-line-soft)', paddingTop: 4 }}>
                        <div style={{ fontSize: 13, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                            <span title={`n° ${id} · ${txt(session.source)}`}>{timeOfDay(session.ended ?? session.started ?? session.when)}</span>
                            <span className="muted">{num(session.exchanges) === 1 ? '1 échange' : `${txt(session.exchanges)} échanges`}</span>
                            <span style={{ flex: 1 }} />
                            {session.summary ? <Pill tone="ok" badge>résumée</Pill> : null}
                            <Btn size="sm" variant="ghost" onClick={() => onOpen(id)}>{opened ? 'refermer' : 'ouvrir'}</Btn>
                        </div>
                        {session.summary ? (
                            <div style={{ ...dim, margin: '2px 0 4px' }}>{truncate(txt(session.summary), 300)}</div>
                        ) : null}
                        {opened ? (
                            <div style={{ maxHeight: '30vh', overflowY: 'auto', margin: '4px 0 4px 14px' }}>
                                {shown.length ? shown.map((turn) => (
                                    <div key={txt(turn.id)} style={{ ...mono, fontSize: 12, padding: '2px 0', borderTop: '1px solid var(--st-line-soft)' }}>
                                        <strong>{txt(turn.kind)}</strong>{' '}
                                        <span style={{ opacity: 0.6 }}>{timeOfDay(turn.when)}</span>{' '}
                                        {truncate(String(turn.text ?? ''), 400)}
                                    </div>
                                )) : <div style={dim}>aucun tour lisible</div>}
                            </div>
                        ) : null}
                    </div>
                );
            })}
            {limit < 100 && rows.length >= limit ? (
                <Btn size="sm" onClick={onMore}>Plus de conversations ({rows.length} affichées)</Btn>
            ) : null}
        </div>
    );
}

/** The notes the worker wrote during its idle cycles (`/api/memory/notes`): leads, never proofs. */
function MemoryNotes({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>passerelle indisponible</div>;
    const rows = asArr<Json>(view.notes);
    if (!rows.length) return <div style={dim}>aucune note de l'agent : le travailleur en écrit pendant ses cycles IDLE.</div>;
    return (
        <div style={{ maxHeight: '42vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {rows.map((row, index) => (
                <div key={index} style={{ fontSize: 12, padding: '3px 0', borderTop: index ? '1px solid var(--st-line-soft)' : undefined }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                        <Pill tone="plain" badge>{txt(row.kind) || 'note'}</Pill>
                        <span style={{ opacity: 0.65 }}>{timeOfDay(row.when)}</span>
                        <span style={{ ...mono, opacity: 0.6 }}>{txt(row.source)}{txt(row.store) ? ` · ${txt(row.store)}` : ''}</span>
                    </div>
                    <div style={{ opacity: 0.9, overflowWrap: 'anywhere' }} title={txt(row.text)}>{truncate(txt(row.text ?? row.snip), 300)}</div>
                </div>
            ))}
        </div>
    );
}

/** Memory components with their sources, conflicts and history (`/api/components`): provenance made visible. */
function MemoryComponents({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>passerelle indisponible</div>;
    const groups = asArr<Json>(view.groups);
    const conflicts = asArr<Json>(view.conflicts);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ ...dim, fontSize: 12 }}>
                {txt(view.components ?? groups.length)} composant(s) · source : {txt(view.source) || '—'} · {conflicts.length} conflit(s)
            </div>
            {conflicts.length ? (
                <div style={{ fontSize: 12, color: 'var(--st-warn-text)' }}>
                    conflits signalés : {conflicts.slice(0, 4).map((entry, index) => {
                        const item = asObj(entry);
                        return <span key={index}>{txt(item.entity)}{txt(item.key) ? `.${txt(item.key)}` : ''}{index < Math.min(conflicts.length, 4) - 1 ? ' · ' : ''}</span>;
                    })}
                </div>
            ) : null}
            <div style={{ maxHeight: '42vh', overflowY: 'auto' }}>
                <table className="st-table">
                    <thead><tr><th>entité</th><th>clé</th><th>valeur</th><th>sources</th><th>état</th></tr></thead>
                    <tbody>
                        {groups.slice(0, 40).map((row, index) => {
                            const sources = asArr<string>(row.sources);
                            const history = asArr<Json>(row.history);
                            return (
                                <tr key={index} title={history.length ? `historique : ${history.length} entrée(s)` : undefined}>
                                    <td style={mono}>{truncate(txt(row.entity), 26)}</td>
                                    <td style={mono}>{truncate(txt(row.key), 20)}</td>
                                    <td title={txt(row.value)}>{truncate(txt(row.value), 80)}</td>
                                    <td style={{ ...dim, fontSize: 12 }}>{truncate(sources.join(', '), 40)}</td>
                                    <td>{row.conflicted === true ? <Pill tone="warn" badge>conflit</Pill> : <Pill tone="ok" badge>ok</Pill>}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {groups.length > 40 ? <div style={dim}>… et {groups.length - 40} autre(s) composant(s)</div> : null}
            </div>
        </div>
    );
}
