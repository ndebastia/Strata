import { useEffect, useState } from 'react';
import { Screen } from '../components/layout';
import { Btn, ErrorNotice, Pill, Seg } from '../components/ui';
import { isDaily, isEntry } from '../lib/cereb-remote';
import { type Location, navigate, useLocation } from '../lib/router';
import { stackStatus, type Tone, type WatchItem, watchItems } from '../lib/cereb-watch';
import { asObj, card, getJsonRetry, type Json, Notice, useAction, useRoute } from '../components/CerebKit';
import { openCerebSettings } from '../components/SettingsCereb';
import { CerebServiceCard } from '../components/CerebService';
import { PHASE_TEXT, useService } from '../lib/cereb-service';
import { CerebToday } from '../components/CerebToday';
import { CerebMemory } from '../components/CerebMemory';
import { CerebProgress } from '../components/CerebProgress';

/**
 * The Cereb screen (patch 0004): the door of use. One status line says in plain words whether
 * all is well, a box lists what waits for the operator with the place that settles it, and three
 * views answer one question each: what Cereb does today, what it knows, whether it improves.
 * The administration lives in the view that serves it (patch 0067: safety in Aujourd'hui, mechanisms,
 * learning and benches in Progrès, the rest in Tasks, Monitor, Models, Serving and Settings > Tools);
 * Settings > Cereb is the map. From afar the operator reads the same
 * views and answers the goals; what acts on the poste is not drawn. The gateway (:8012) stays the single
 * owner of the measurement: this screen reads it and recomputes nothing.
 */

const TABS = [
    ['aujourdhui', "Aujourd'hui"],
    ['memoire', 'Mémoire'],
    ['progres', 'Progrès'],
] as const;

type TabKey = (typeof TABS)[number][0];

const TAB_KEYS: readonly string[] = TABS.map(([key]) => key);

/** The view named by `?tab=` or by the address (`#/cereb/memoire`), or `aujourdhui` when absent, retired (`apercu`, `apprentissage`, `systeme`) or unknown. */
function tabOf({ query, param }: Pick<Location, 'query' | 'param'>, fallback: TabKey): TabKey {
    const wanted = query.get('tab') ?? param;
    return wanted && TAB_KEYS.includes(wanted) ? (wanted as TabKey) : fallback;
}

const TONE_PILL: Record<Tone, Tone> = { ok: 'ok', warn: 'warn', danger: 'danger' };

/** A failed read is `{ unreachable: true }` (useRoute): the status line then says so instead of reading an empty payload. */
const reached = (view: Json | null): Json | null => (view && view.unreachable ? null : view);

export function CerebScreen() {
    const location = useLocation();
    const [tab, setTabState] = useState<TabKey>(() => tabOf(location, 'aujourdhui'));
    const [stateView, reloadState] = useRoute('/api/state', 5000);
    const [safety] = useRoute('/api/safety', 30000, getJsonRetry);
    const [goalsView] = useRoute('/api/goals', 30000);
    const { busy, notice, act } = useAction(reloadState);

    // The hash names the view (`#/cereb?tab=memoire`), so a link from Strata or the command palette lands here.
    useEffect(() => {
        const wanted = tabOf(location, 'aujourdhui');
        if (wanted !== tab) setTabState(wanted);
    }, [location, tab]);

    const chooseTab = (next: TabKey) => {
        setTabState(next);
        navigate('cereb', undefined, next === 'aujourdhui' ? {} : { tab: next });
    };

    const state = reached(stateView);
    const goals = reached(goalsView);
    const { state: service } = useService();
    const moving = service !== null && ['veille', 'demarrage', 'arret'].includes(service.phase);
    const status = stackStatus(state, safety, goals, moving ? PHASE_TEXT[service.phase] : '');
    // The proposals open Aujourd'hui: a banner above them would say the same thing twice.
    const items = watchItems(state, safety, goals).filter((item) => !(item.target === 'planning' && tab === 'aujourdhui'));
    const working = asObj(state?.mode).worker === true;

    const open = (item: WatchItem) => {
        if (item.target === 'safety') navigate('cereb', undefined, { tab: 'aujourdhui', focus: 'safety' });
        else if (item.target === 'planning') chooseTab('aujourdhui');
        else chooseTab('memoire');
    };

    const line = stateView === null
        ? <span className="muted">chargement…</span>
        : (
            <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Pill tone={TONE_PILL[status.tone]} dot>{status.text}</Pill>
                {status.details.length ? <span className="muted" title={status.details.join('\n')}>{status.details.join(' · ')}</span> : null}
            </span>
        );

    return (
        <Screen width="wide" plainHeader title="Cereb" titleDetail={line}
            actions={isDaily() ? undefined : (
                <>
                    <Btn size="sm" disabled={busy || state === null}
                        title={working || state === null ? 'Cereb n’étudie plus et ne range plus rien de lui-même ; la conversation reste. Ferme aussi l’agent vocal et la caméra.' : 'Cereb reprend ses études, ses buts et ses travaux de fond quand personne ne se sert du moteur'}
                        onClick={() => { void (working ? act('travaux de fond suspendus', '/api/agent/stop') : act('travaux de fond repris', '/api/worker/start')); }}>
                        {working || state === null ? 'Suspendre les travaux de fond' : 'Reprendre les travaux de fond'}
                    </Btn>
                    <Btn size="sm" title="Ouvrir Réglages > Cereb : marche et arrêt, ce que Cereb fait seul, approbations, proches, images" onClick={() => openCerebSettings()}>Réglages</Btn>
                </>
            )}>
            <Notice text={notice} />
            {isDaily() ? null : <CerebServiceCard />}
            {stateView !== null && state === null && !moving ? (
                <div style={{ marginBottom: 10 }}>
                    <ErrorNotice message="Passerelle indisponible (8012)." next="Démarrer Cereb depuis l’application, le terminal ou l’administration (:8791), puis réessayer." onRetry={reloadState} />
                </div>
            ) : null}
            {items.length ? (
                <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6, margin: '0 0 12px' }} aria-label="À surveiller">
                    <strong className="small">À surveiller</strong>
                    {items.map((item) => (
                        <div key={item.key} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <span style={{ flex: 1 }}>{item.text}</span>
                            {item.target === 'safety' && isDaily()
                                ? isEntry() ? <a className="muted" href="http://127.0.0.1:8791/#/cereb" target="cereb-8791">à régler dans l’administration</a> : <span className="muted">à régler au poste</span>
                                : <Btn size="sm" onClick={() => open(item)}>Voir</Btn>}
                        </div>
                    ))}
                </div>
            ) : null}

            <div style={{ margin: '0 0 12px' }}>
                <Seg value={tab} onChange={chooseTab} ariaLabel="Vues Cereb" panelId="cereb-view"
                    options={TABS.map(([value, label]) => ({ value, label }))} />
            </div>

            {tab === 'aujourdhui' ? <CerebToday /> : null}
            {tab === 'memoire' ? <CerebMemory /> : null}
            {tab === 'progres' ? <CerebProgress /> : null}
        </Screen>
    );
}
