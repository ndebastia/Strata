import { useCallback, useEffect, useState } from 'react';
import { Btn, Icon } from './ui';
import { CerebAdmin, takeCerebFocus } from './CerebAdmin';
import { frText } from './Cognition';
import { gatewayBase } from '../lib/cereb-remote';
import { copyText } from '../lib/clipboard';
import { pushToast } from '../lib/store';

/**
 * Settings -> Cereb (patch 0004): the administration of Cereb. The stack card and its actions
 * first, then one closed row per element (`CerebAdmin`); the Cereb screen keeps the usage.
 *
 * The gateway (:8012) stays the single owner of the measurement; this panel reads
 * `/api/state` and `/api/versions`, and posts only the actions the gateway already exposes
 * (worker, idle cycle, tool refresh). The live camera is unplugged from every surface
 * (operator, 2026-12-20; docs/ROADMAP.md): an open one is only said.
 */

type Json = Record<string, unknown>;
const BASE = gatewayBase();
const asObj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const txt = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const fixed = (value: number | null, digits = 1): string =>
    value === null ? '—' : value.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits });

async function readJson(path: string): Promise<Json> {
    const response = await fetch(BASE + path, { cache: 'no-store' });
    return (await response.json()) as Json;
}

async function postJson(path: string, body: Json = {}): Promise<Json> {
    const response = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    return (await response.json()) as Json;
}

const card = {
    border: '1px solid var(--st-line, rgba(127,127,127,0.25))',
    background: 'var(--st-surface, rgba(127,127,127,0.04))',
    borderRadius: 12,
    padding: '10px 12px',
} as const;
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 11 } as const;

function Badge({ label, value, tone }: { label: string; value: string; tone: string }) {
    return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: tone, flex: '0 0 auto' }} />
            <span style={{ opacity: 0.72 }}>{label}</span>
            <strong style={mono}>{value}</strong>
        </span>
    );
}

export function SettingsCereb() {
    const [state, setState] = useState<Json | null>(null);
    const [versions, setVersions] = useState<Json | null>(null);
    const [busy, setBusy] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [focus] = useState(takeCerebFocus);

    const load = useCallback(async () => {
        try {
            const [nextState, nextVersions] = await Promise.all([
                readJson('/api/state'),
                readJson('/api/versions').catch(() => null),
            ]);
            setState(nextState);
            if (nextVersions) setVersions(nextVersions);
            setError('');
        } catch {
            setError('passerelle indisponible (8012)');
        }
    }, []);

    useEffect(() => {
        void load();
        const timer = window.setInterval(() => {
            if (document.visibilityState !== 'hidden') void load();
        }, 10000);
        return () => window.clearInterval(timer);
    }, [load]);

    const act = async (label: string, path: string, body: Json = {}) => {
        setBusy(label);
        setNotice(`${label}…`);
        try {
            const result = await postJson(path, body);
            setNotice(result.ok === false ? `${label} : ${txt(result.error) || 'refusé'}` : `${label} : ok`);
            await load();
        } catch {
            setNotice(`${label} : passerelle indisponible`);
        } finally {
            setBusy('');
        }
    };

    const mode = asObj(state?.mode);
    const engine = asObj(state?.engine);
    const engineStatus = asObj(engine.status);
    const memory = asObj(state?.memory);
    const worker = asObj(state?.worker);
    const cameraOn = asObj(asObj(asObj(state?.senses).vision).publisher).on === true;
    const decode = num(asObj(engineStatus.last_timings).decode_tps);
    const engineMeta = asObj(asObj(versions).engine);
    const model = txt(engineStatus.model) || txt(engineMeta.model);
    const engineVersion = txt(engineMeta.version);
    const virtualTokens = num(asObj(state?.gateway).virtual_context);
    const servedTokens = num(asObj(engineStatus.context).max_tokens);
    const remote = asObj(asObj(versions).gateway);

    return (
        <div className="stack stack--lg settings-cereb">
            <section className="settings-section">
                <h2 className="h3" style={{ marginBottom: 14 }}>Pile Cereb</h2>
                {error && !state ? (
                    <div style={card}>
                        <p className="small" style={{ color: 'var(--st-danger-text)', margin: 0 }}>{error}</p>
                        <p className="small muted" style={{ margin: '6px 0 0' }}>
                            Démarrer la pile (tâche « Cereb: start »), puis rouvrir ce panneau.
                        </p>
                    </div>
                ) : !state ? (
                    <p className="small muted">Lecture de la passerelle…</p>
                ) : (
                    <div style={card}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                            <Badge label="passerelle" value={mode.gateway ? ':8012 · en ligne' : ':8012 · hors service'} tone={mode.gateway ? '#54c99a' : '#ff8a8a'} />
                            <Badge label="modèle" value={model || '—'} tone={engine.ready ? '#54c99a' : '#e8a94c'} />
                            <Badge label="moteur" value={`${engineVersion || '?'}${decode !== null ? ` · ${fixed(decode, 0)} tok/s` : ''}`} tone={engine.ready ? '#54c99a' : '#e8a94c'} />
                            <Badge label="travailleur" value={mode.worker ? `actif · pid ${txt(mode.worker_pid)}` : 'arrêté'} tone={mode.worker ? '#54c99a' : '#7d8698'} />
                            {cameraOn ? <Badge label="caméra" value="ouverte" tone="#e8a94c" /> : null}
                            <Badge label="contexte" value={virtualTokens ? `${virtualTokens.toLocaleString('fr-FR')} virtuel${servedTokens ? ` · ${servedTokens.toLocaleString('fr-FR')} moteur` : ''}` : '—'} tone="#a18cff" />
                            <Badge label="mémoire" value={`${txt(memory.experience ?? 0)} expériences · ${txt(memory.vectors ?? 0)} vecteurs`} tone="#6aa6ff" />
                            <Badge label="dernier cycle" value={frText(txt(asObj(worker.status).last_event)) || '—'} tone="#7d8698" />
                        </div>
                        {mode.chat ? <p className="small muted" style={{ margin: '8px 0 0' }}>Entrée de chat : {frText(txt(mode.chat)).replace('->', '→')}</p> : null}
                        {remote.reviewer ? <p className="small muted" style={{ margin: '4px 0 0' }}>Relecteur : {txt(remote.reviewer)}{remote.grounding === true ? ' · garde d’ancrage active' : ''}</p> : null}
                    </div>
                )}
            </section>

            <section className="settings-section">
                <h2 className="h3" style={{ marginBottom: 14 }}>Actions</h2>
                <div style={card}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Btn size="sm" variant={mode.worker ? 'secondary' : 'primary'} icon={mode.worker ? 'stop' : 'play'} disabled={busy !== '' || !state}
                            onClick={() => { void act(mode.worker ? 'arrêt' : 'travailleur', mode.worker ? '/api/agent/stop' : '/api/worker/start'); }}>
                            {mode.worker ? 'Arrêter le travailleur' : 'Démarrer le travailleur'}
                        </Btn>
                        <Btn size="sm" icon="refresh" disabled={busy !== '' || !state}
                            onClick={() => { void act('cycle', '/api/idle/cycle'); }}>
                            Réveiller le travailleur
                        </Btn>
                        <Btn size="sm" icon="tool" disabled={busy !== '' || !state}
                            onClick={() => { void act('outils', '/api/tools/refresh'); }}>
                            Relister les outils MCP
                        </Btn>
                        <Btn size="sm" icon="copy" disabled={!state}
                            onClick={() => { void copyText(JSON.stringify({ captured_at: new Date().toISOString(), versions, state }, null, 2), 'État Cereb', { toast: pushToast }); }}>
                            Copier l'état
                        </Btn>
                        <a className="st-btn st-btn--secondary st-btn--sm" href="#/cereb">
                            <Icon name="brain" size={15} /> Ouvrir l’écran Cereb
                        </a>
                    </div>
                    {notice ? <p className="small" style={{ margin: '8px 0 0' }}>{notice}</p> : null}
                    <p className="small muted" style={{ margin: '8px 0 0' }}>
                        « Arrêter le travailleur » arrête aussi l’agent vocal et la caméra (même action que le bouton Pause de l’écran Cereb).
                        Rien ici ne change le moteur, le modèle ni les poids : Strata en reste le propriétaire.
                    </p>
                </div>
            </section>

            <section className="settings-section">
                <h2 className="h3" style={{ marginBottom: 14 }}>Administration</h2>
                <p className="small muted" style={{ margin: '0 0 10px' }}>
                    Aussi dans Strata : <a href="#/tasks?view=schedule">Tâches et planning</a> (buts, travaux de fond, propositions)
                    · <a href="#/monitor">Moniteur</a> (vitesse du moteur, GPU).
                </p>
                <CerebAdmin focus={focus} />
            </section>
        </div>
    );
}
