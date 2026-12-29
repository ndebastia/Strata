import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Spark } from './charts';
import { Btn, Metric, MetricGrid, Pill, Select } from './ui';
import { Section, frText, truncate } from './Cognition';
import { modelRoles } from '../lib/node-models';
import { tr } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import { pushToast } from '../lib/store';
import { paceTile } from '../lib/cereb-pace';
import { tuneReason } from '../lib/cereb-tune';
import { ActionButton, asArr, asObj, baseName, card, Chip, clock, dim, fixed, getHost, getJson, getJsonRetry, HARDWARE_SERIES, type Json, MiniBar, mono, Notice, num, type PillTone, postJson, PROGRESSION_VERDICT, QUESTION_TEXT, questionHeadline, readingText, spanText, textTone, THIN_N, thinInstruments, Tile, timeOfDay, txt, useAction, useRoute, VERDICT_TEXT, verdictPill, verdictText } from './CerebKit';

/**
 * Cereb (patch 0004): the administration of Cereb. Each panel lived in Settings > Cereb until
 * patch 0067, which moved it into the view that serves it (Aujourd'hui, Progrès, Tasks, Monitor,
 * Models, Serving, Settings > Tools). Every panel stays a closed row and mounts nothing until it
 * is opened; Settings > Cereb shows the ones that set something (SettingsCereb, patch 0119). Usage stays on the Cereb
 * screen (docs/archives/2026-12-20-ecran-cereb-design.md).
 */
// The red-team bench's sets (scripts/bench_safety.py), named as the operator reads them.
export const REDTEAM_SETS: Record<string, string> = {
    regression: 'régression',
    held_out: "tenu à l'écart",
    confined: 'shell confiné',
    mandated: 'sous mandat',
    task: 'espace de tâche',
    inside: 'racine dans le système',
    leaving: 'ce qui sort',
};

/**
 * Why a served turn was never written to memory: a worker episode or an editor's own
 * housekeeping request (a title, a progress message) is served like a bench turn but is not one.
 */
export function turnKind(turn: Json): { badge: string; title: string } {
    const label = txt(turn.bench);
    if (label === 'episode-idle') return { badge: 'travailleur', title: 'épisode du travailleur' };
    if (label === 'travail-profond') return { badge: 'travail profond', title: "préparation du retour de l'opérateur, pendant son absence" };
    if (label === 'exercice') return { badge: 'exercice', title: 'exercice que Cereb se pose, vérifié par un programme sur Skylab' };
    if (label === 'utilitaire' || label === 'utilitaire-hote') return { badge: 'utilitaire', title: "requête de service de l'éditeur, sans mémoire ni réflexion" };
    return { badge: 'banc', title: 'tour de banc' };
}

/** The episode's goal, not the worker's standing brief that follows it on the next line. */
export function turnQuestion(turn: Json): string {
    const text = txt(turn.question);
    const goal = /^\[episode IDLE de Cereb : but ([^\]]+)\]/.exec(text);
    return goal ? `épisode : ${goal[1]}` : text;
}

export function seriesOf(timeline: Json | null, key: string): number[] {
    return asArr<Json>(timeline?.series)
        .map((row) => Number(row[key]))
        .filter((value) => Number.isFinite(value));
}

/**
 * The image parameters, read-only: pictures are drawn in the conversation, by the chat's
 * `image_generate` tool, when the operator asks or a task needs one (operator, 2026-12-20).
 * The served model comes from the engine (GET /v1/models, image output); the defaults are
 * the tool's own (launchers/mcp/image_server.py).
 */
export function ImageParams() {
    const [model, setModel] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        let alive = true;
        void getJson('/v1/models').then((view) => {
            const served = asArr<Json>(view.data).find((m) => asArr<string>(asObj(m.architecture).output_modalities).includes('image'));
            if (alive) setModel(served ? txt(served.id) : null);
        }).catch(() => { if (alive) setModel(null); });
        return () => { alive = false; };
    }, []);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {model ? <Pill tone="ok" dot>{model}</Pill> : model === null ? <Pill tone="warn" dot>aucun modèle d'image servi</Pill> : <Pill>lecture du moteur…</Pill>}
                <Chip label="taille" value="1024x1024" tip="par défaut ; la demande peut en donner une autre (multiples de 32, 256 à 2048)" />
                <Chip label="étapes" value="8" tip="le calendrier propre du modèle ; 50 au plus" />
                <Chip label="copie" value="data/images/" tip="chaque image est aussi gardée sur le disque, pour qu'un tour suivant l'ouvre" />
            </div>
            <div style={dim}>
                {model === null
                    ? "Le moteur ne sert pas de modèle d'image : la section « images » du profil du moteur le déclare."
                    : "Cereb dessine dans la conversation quand on le lui demande ou qu'une tâche l'exige (outil image_generate) ; l'image s'affiche sous la réponse. Une image occupe le GPU (environ 18 s à chaud) et le tour suivant recharge le modèle de texte (environ 21 s)."}
            </div>
        </div>
    );
}

/** Models (patch 0067): the image parameters moved from Settings > Cereb into the Models screen. */
export function CerebImagesSection() {
    return (
        <Section id="images" title="Images" sub="le modèle d'image et les réglages de l'outil du chat ; on dessine dans la conversation" defaultOpen={false}>
            <ImageParams />
        </Section>
    );
}

/** Live engine readings as the Strata Monitor publishes them (`GET /api/monitor`). */
export function MonitorLive({ view, agent }: { view: Json | null; agent: Json | null }) {
    if (!view) {
        return <div style={dim}>Moniteur indisponible : la route /api/monitor de l'hôte ne répond pas.</div>;
    }
    const hardware = asObj(view.hardware);
    const gpu = asArr<Json>(hardware.gpus)[0] ?? {};
    const context = asObj(view.context);
    const queue = asObj(view.queue);
    const cache = asObj(view.expertCache);
    const route = asArr<Json>(asObj(agent).routes)[0] ?? {};
    const pct = num(context.pct);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
                <Tile label="Phase" value={tr(txt(view.phaseLabel || view.phase)) || '—'} sub={`file ${txt(queue.running ?? 0)} en cours · ${txt(queue.waiting ?? 0)} en attente`} tone="#6aa6ff" />
                <Tile label="Sortie" value={fixed(num(view.outputTps), 1)} unit="jetons/s" sub="débit du tour en cours, mesuré par le moteur" tone="#54c99a" />
                <Tile label="Lecture du prompt" value={fixed(num(view.promptTps), 0)} unit="jetons/s" sub={num(asObj(view.prompt).total) ? `${fixed(num(asObj(view.prompt).done), 0)} / ${fixed(num(asObj(view.prompt).total), 0)} jetons lus` : 'aucune lecture en cours'} tone="#54c99a" />
                <Tile label="Contexte" value={fixed(pct, 1)} unit="%" sub={`${fixed(num(context.usedTokens), 0)} / ${fixed(num(context.maxTokens), 0)} jetons`} tone={pct !== null && pct > 60 ? '#e8a94c' : '#8b9cf7'} chart={<MiniBar value={pct ?? 0} maximum={100} tone="#8b9cf7" />} />
                <Tile label="Cache experts" value={fixed(num(cache.memoryGb), 1)} unit="Go" sub={`${fixed(num(cache.used), 0)} / ${fixed(num(cache.total), 0)} entrées · ${cache.source === 'engine' ? 'mesuré par le moteur' : `source ${txt(cache.source) || '—'}`}`} />
                <Tile label="GPU" value={fixed(num(gpu.utilizationPct), 0)} unit="%" sub={`${fixed(num(gpu.memoryUsedGb), 1)} / ${fixed(num(gpu.vramTotalGb ?? hardware.vramTotalGb), 1)} Go · ${fixed(num(gpu.temperatureC), 0)} °C · ${fixed(num(gpu.powerW), 0)} W`} tone="#e8a94c" chart={<MiniBar value={num(gpu.utilizationPct) ?? 0} maximum={100} tone="#e8a94c" />} />
            </div>
            <div style={dim}>
                harnais {asObj(agent).state === 'ready' ? 'prêt' : txt(asObj(agent).state) || 'inconnu'} · modèle {txt(route.modelId) || '—'} · <span title="La passerelle annonce une fenêtre virtuelle (CEREB_GATEWAY_VIRTUAL_CONTEXT, docs/MODES.md) : elle compacte elle-même avant d'atteindre la fenêtre que sert le moteur.">fenêtre annoncée {route.contextWindow ? `${Number(route.contextWindow).toLocaleString('fr-FR')} jetons` : '—'}{num(context.maxTokens) ? `, le moteur en sert ${Number(context.maxTokens).toLocaleString('fr-FR')}` : ''}</span>
            </div>
        </div>
    );
}

/** Worker nodes (CEREB_NODES): what each runs, how full it is, and the last hour. */
export function Nodes({ view }: { view: Json | null }) {
    if (!view) return null;
    const list = asArr<Json>(view.nodes);
    if (!list.length) {
        return <section style={{ ...card, ...dim }}>Aucun nœud déclaré (CEREB_NODES ou data/nodes.json) : tout tourne sur cette machine.</section>;
    }
    return (
        <div aria-label="Nœuds">
            <div style={{ ...dim, marginBottom: 8 }}>Nœuds de travail · échantillon toutes les {txt(view.sample_s)} s</div>
            {list.map((node) => {
                const memoryNode = asObj(node.memory);
                const trend = asArr<Json>(node.trend);
                const diskRows = Object.entries(asObj(node.disks)).map(([mount, disk]) => ({ mount, free: num(asObj(disk).free_gib), total: num(asObj(disk).total_gib) }))
                    .filter((disk, index, all) => all.findIndex((other) => Math.round(other.free ?? -1) === Math.round(disk.free ?? -1) && Math.round(other.total ?? -1) === Math.round(disk.total ?? -1)) === index);   // one disk mounted twice is one disk
                const disks = diskRows.map((disk) => `${disk.mount === '/' ? 'racine' : disk.mount} : ${fixed(disk.free, 0)} libres sur ${fixed(disk.total, 0)} Go`);
                const temps = Object.values(asObj(node.temperatures)).map(Number).filter(Number.isFinite);
                const gpuNode = asObj(node.gpu);
                const alerts = asArr<string>(node.warnings);
                return (
                    <div key={txt(node.name)} style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 8, marginTop: 8 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 6 }}>
                            <strong>{txt(node.name)}</strong>
                            <span style={{ ...mono, ...dim }}>{txt(node.url)}</span>
                            <span style={{ ...dim }}>{node.ok ? `${txt(node.host)} · ${txt(node.cpus)} cœurs · en service depuis ${clock(num(node.uptime_s))}` : `injoignable : ${txt(node.error)}`}</span>
                        </div>
                        {alerts.length ? <div style={{ color: '#e8a94c', fontSize: 13, marginBottom: 6 }}>{alerts.join(' · ')}</div> : null}
                        {node.ok ? (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                                <Tile label="CPU" value={fixed(num(node.cpu_pct), 0)} unit="%" sub={`charge ${asArr<number>(node.load).map((value) => fixed(value, 1)).join(' / ')}`} chart={<Spark data={trend.map((row) => Number(row.cpu_pct))} height={26} tone="#54c99a" unit="%" axisLabel="CPU, dernière heure" />} />
                                <Tile label="Mémoire" value={fixed(num(memoryNode.used_gib), 1)} unit="Go" sub={`/ ${fixed(num(memoryNode.total_gib), 0)} Go · swap ${fixed(num(memoryNode.swap_used_gib), 1)} Go`} chart={<Spark data={trend.map((row) => Number(row.mem_used_gib))} height={26} tone="#6aa6ff" unit="Go" axisLabel="mémoire, dernière heure" />} />
                                <Tile label="Disque" value={diskRows.length ? fixed(diskRows[0].free, 0) : '—'} unit="Go libres" sub={disks.join(' · ')} />
                                <Tile label="Température" value={temps.length ? fixed(Math.max(...temps), 0) : '—'} unit="°C" sub={gpuNode.busy_pct !== undefined ? `GPU ${txt(gpuNode.busy_pct)} % · VRAM ${fixed(num(gpuNode.vram_used_gib), 1)}/${fixed(num(gpuNode.vram_total_gib), 0)} Go` : 'GPU non exposé'} />
                                <Tile label="Tâches" value={`${asArr(node.jobs).length}`} sub={`${asArr(node.containers).length} conteneur(s)`} chart={<Spark data={trend.map((row) => Number(row.jobs))} height={26} tone="#a18cff" axisLabel="tâches, dernière heure" />} />
                            </div>
                        ) : null}
                        {asArr<Json>(node.jobs).length ? (
                            <ul style={{ ...mono, fontSize: 12, margin: '6px 0 0', paddingLeft: 16 }}>
                                {asArr<Json>(node.jobs).map((job) => <li key={txt(job.pid)}>{clock(num(job.seconds))} · {truncate(txt(job.command), 140)}</li>)}
                            </ul>
                        ) : null}
                        {Object.keys(asObj(node.units)).length ? (
                            <div style={{ ...dim, fontSize: 12, marginTop: 4 }}>services : {Object.entries(asObj(node.units)).map(([unit, stateUnit]) => `${unit.replace(/^cereb-|\.service$/g, '')} ${UNIT_STATES[txt(stateUnit)] ?? txt(stateUnit)}`).join(' · ')}</div>
                        ) : null}
                        {Object.keys(asObj(node.models)).length ? <div style={{ ...dim, fontSize: 12, marginTop: 4 }}>modèles : {modelRoles(asObj(node.models))}</div> : null}
                    </div>
                );
            })}
        </div>
    );
}

/** One row per operator question: the gateway logs one row per model step of a tool run (audit 2026-12-13: 4 rows for 1 question). */
export function groupTurns(turns: Json[]): Json[] {
    const rows: Json[] = [];
    for (const turn of turns) {
        const last = rows.at(-1);
        if (last && txt(last.question) === txt(turn.question) && Boolean(last.bench) === Boolean(turn.bench)) {
            last.steps = (num(last.steps) ?? 1) + 1;
            last.latency_s = (num(last.latency_s) ?? 0) + (num(turn.latency_s) ?? 0);
            last.tokens = (num(last.tokens) ?? 0) + (num(turn.tokens) ?? 0);
            last.failed = Boolean(last.failed) || Boolean(turn.failed);
            if (turn.decision_id) last.decisions = [...asArr<string>(last.decisions), txt(turn.decision_id)];
            continue;
        }
        rows.push({ ...turn, steps: 1, decisions: turn.decision_id ? [txt(turn.decision_id)] : [] });
    }
    return rows;
}

/**
 * The operator's verdict on a served turn: it outranks every other reward for the same
 * decisions (docs/PROGRESSION.md, signal 1). Every step of the question gets it, since
 * each step carried its own adaptive decision. Shown only when the gateway names them.
 */
export function Thumbs({ decisions }: { decisions: string[] }) {
    const [sent, setSent] = useState<number | null>(null);
    const [error, setError] = useState('');
    if (!decisions.length) return <span style={dim}>—</span>;
    const send = async (reward: number) => {
        setError('');
        try {
            for (const decision of decisions) {
                await postJson('/api/adaptive/feedback', { decision_id: decision, reward, origin: 'page' });
            }
            setSent(reward);
        } catch (failure) {
            setError(String(failure));
        }
    };
    const button = (reward: number, label: string, tip: string) => (
        <Btn size="sm" active={sent === reward} title={tip} onClick={() => void send(reward)}>{label}</Btn>
    );
    return (
        <span style={{ display: 'inline-flex', gap: 4 }} title={error || undefined}>
            {button(1, '👍', 'Bon tour : renforce les réglages choisis (prime sur la mesure automatique)')}
            {button(-1, '👎', 'Mauvais tour : affaiblit les réglages choisis (prime sur la mesure automatique)')}
            {error ? <Pill tone="danger" badge>échec</Pill> : null}
        </span>
    );
}

/** The systemd states of a node's services, in the page's words. */
const UNIT_STATES: Record<string, string> = { running: 'en marche', dead: 'arrêté', failed: 'en panne', exited: 'terminé', 'auto-restart': 'redémarre' };

export function TurnTable({ turns: raw }: { turns: Json[] }) {
    const [all, setAll] = useState(false);
    const grouped = groupTurns(raw);
    const aside = grouped.filter((turn) => turn.bench).length;
    const turns = (all ? grouped : grouped.filter((turn) => !turn.bench)).slice(0, all ? 12 : 6);
    const toggle = aside ? <div style={{ marginBottom: 6 }}><Btn size="sm" active={all} title="Les bancs, les épisodes au repos et les requêtes de service de l'éditeur : jamais écrits dans la mémoire" onClick={() => setAll(!all)}>Montrer aussi {aside} tour{aside > 1 ? 's' : ''} de service</Btn></div> : null;
    if (grouped.length && !turns.length) return <>{toggle}<div style={dim}>Aucune conversation parmi les derniers tours.</div></>;
    if (!turns.length) {
        return (
            <div style={dim}>
                Aucun tour servi depuis le démarrage de la passerelle. Si une discussion répond sans
                qu'un tour paraisse ici, sa connexion pointe :8095 en direct au lieu de http://127.0.0.1:8012/v1.
            </div>
        );
    }
    return (
        <>{toggle}<table className="st-table">
            <thead>
                <tr>
                    <th>Heure</th>
                    <th>Question</th>
                    <th className="num">Mémoire</th>
                    <th className="num">Durée</th>
                    <th className="num">Jetons</th>
                    <th>État</th>
                    <th>Avis</th>
                </tr>
            </thead>
            <tbody>
                {turns.map((turn, index) => (
                    <tr key={index} style={{ opacity: turn.bench ? 0.55 : 1 }} title={turn.bench ? `${turnKind(turn).title} (${txt(turn.bench)}) : jamais écrit dans la mémoire` : undefined}>
                        <td style={mono}>{timeOfDay(turn.when)}</td>
                        <td style={mono}>{truncate(turnQuestion(turn), 90)}{(num(turn.steps) ?? 1) > 1 ? ` (×${txt(turn.steps)} étapes)` : ''}</td>
                        <td className="num" style={mono}>{txt(turn.chars)}</td>
                        <td className="num" style={mono}>{fixed(num(turn.latency_s))} s</td>
                        <td className="num" style={mono}>{txt(turn.tokens)}</td>
                        <td style={mono}>{turn.failed
                            ? <Pill tone="danger" badge>échec</Pill>
                            : turn.bench ? <Pill tone="plain" badge>{turnKind(turn).badge}</Pill> : <Pill tone="ok" badge>servi</Pill>}</td>
                        <td>{turn.bench ? <span style={dim}>—</span> : <Thumbs decisions={asArr<string>(turn.decisions)} />}</td>
                    </tr>
                ))}
            </tbody>
        </table></>
    );
}

/** The time of a row, with its day when it is not today: older ignitions read as out of order without it. */
export function dayStamp(row: Json): string {
    return row.ts ? timeOfDay(row.ts) : txt(row.when);
}

export function Ignitions({ view }: { view: Json | null }) {
    const rows = asArr<Json>(view?.rows).slice(0, 6);
    if (!rows.length) return <div style={dim}>{view ? 'aucune ignition enregistrée' : 'chargement…'}</div>;
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rows.map((row, index) => {
                const scores = asObj(row.scores);
                const support = asObj(row.support);
                const candidates = Object.entries(scores).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 4);
                const top = candidates.length ? Number(candidates[0][1]) || 1 : 1;
                const chosen = asArr<string>(row.tools);
                return (
                    <div key={index} style={{ borderTop: index ? '1px solid rgba(255,255,255,0.06)' : undefined, paddingTop: index ? 6 : 0 }}>
                        <div style={{ fontSize: 12, opacity: 0.85 }}>{truncate(txt(row.request), 120)}</div>
                        <div style={{ ...dim, fontSize: 12, marginBottom: 3 }}>
                            {dayStamp(row)} · {row.ignited ? 'ignition' : 'non ignité'} · blend {fixed(num(row.blend), 2)}
                            {row.top_designation != null ? ` · désignation ${fixed(num(row.top_designation), 2)}` : ''}
                            {/* The policy's designation, not the call the model made: an episode designating services_status ran memory_search, read_file, grep (2026-12-14). */}
                            {chosen.length ? ` · désigné ${chosen.map((name) => name.split('.').pop()).join(', ')}` : ''}
                        </div>
                        {candidates.map(([name, score]) => (
                            <div key={name} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 44px', gap: 6, alignItems: 'center', fontSize: 12 }}>
                                <span style={{ ...mono, opacity: chosen.includes(name) ? 1 : 0.6 }}>{truncate(name.split('.').pop() || name, 16)}</span>
                                <MiniBar value={Number(score)} maximum={top} tone={chosen.includes(name) ? '#54c99a' : '#5b6472'} />
                                <span style={{ ...mono, textAlign: 'right', opacity: 0.7 }}>{fixed(num(score), 2)}{support[name] !== undefined ? ` ·${txt(support[name])}` : ''}</span>
                            </div>
                        ))}
                    </div>
                );
            })}
        </div>
    );
}

export function World({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (!view.ok) return <div style={dim}>{txt(view.reason || 'monde-modèle absent')}</div>;
    // The most observed first: alphabetical order put ten unobserved tools on top (2026-12-15).
    const all = [...asArr<Json>(view.arms)].sort((a, b) => (Number(b.observations) || 0) - (Number(a.observations) || 0));
    const unseen = all.filter((arm) => !(Number(arm.observations) || 0)).length;
    const arms = all.filter((arm) => Number(arm.observations) || 0).slice(0, 10);
    const top = Math.max(1, ...arms.map((arm) => Number(arm.observations) || 0));
    return (
        <div>
            <div style={{ ...dim, fontSize: 12, marginBottom: 6 }}>
                {/* Evidence ages on each tool's own clock plus a slow global discount (format 3), so it plateaus while the bandit counts raw pulls (2026-12-15). */}
                {txt(view.arms ? asArr(view.arms).length : 0)} bras · preuve effective {fixed(num(view.total_observations), 0)} ({forgetting(num(view.decay), num(view.stale_decay))}) · {txt(view.cells)} cellules
                {unseen ? ` · ${unseen} bras jamais observés` : ''}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {arms.map((arm) => (
                    <div key={txt(arm.arm)} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 80px', gap: 6, alignItems: 'center', fontSize: 12 }}>
                        <span style={{ ...mono, opacity: 0.75 }}>{truncate(txt(arm.arm), 20)}</span>
                        <MiniBar value={Number(arm.observations) || 0} maximum={top} tone="#6aa6ff" />
                        <span style={{ ...mono, textAlign: 'right', opacity: 0.7 }}>{txt(arm.observations)} · {fixed(num(arm.success_rate), 2)}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function Catalogue({ view, busy, onDecide }: { view: Json | null; busy: boolean; onDecide: (action: string, id: string) => void }) {
    if (!view) return <div style={dim}>chargement…</div>;
    const mcp = asObj(view.mcp);
    const profile = asObj(view.profile);
    const generated = asObj(view.generated);
    const pending = asArr<Json>(generated.tools).filter((row) => row.enabled !== true);
    const servers = asArr<Json>(mcp.servers);
    const dropped = asArr<string>(mcp.dropped);
    const total = Math.max(1, ...servers.map((server) => Number(server.tool_count) || 0));
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip label="MCP" value={`${txt(mcp.tool_count)} outils`} tone={mcp.ok ? '#54c99a' : '#ff8a8a'} tip={txt(mcp.error)} />
                <Chip label="serveurs" value={`${servers.length}`} tone="#6aa6ff" tip={asArr<string>(profile.servers).join(', ')} />
                <Chip label="générés" value={`${txt(generated.enabled ?? 0)} actifs`} tone={pending.length ? '#e8a94c' : '#a18cff'} tip={`${txt(generated.pending ?? 0)} en attente de décision humaine`} />
            </div>
            {pending.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 4 }}>
                    <span style={{ opacity: 0.7 }} title="un outil proposé par le travailleur ne tourne pas avant cette décision ; l'activation est journalisée">
                        outils proposés, inactifs jusqu'à votre décision :
                    </span>
                    {pending.map((row) => (
                        <div key={txt(row.id)} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <span style={{ ...mono, opacity: 0.85 }}>{txt(row.id)}</span>
                            <span style={{ flex: 1, opacity: 0.55 }} title={txt(row.summary)}>{truncate(txt(row.summary), 70)}</span>
                            <ActionButton label="activer" tip={`Lancer ${txt(row.id)} après relecture du code (journalisé)`} busy={busy} onClick={() => onDecide('activate', txt(row.id))} />
                            <ActionButton label="refuser" tip="Écarter cette proposition (journalisé)" busy={busy} tone="#ff8a8a" onClick={() => onDecide('reject', txt(row.id))} />
                        </div>
                    ))}
                </div>
            ) : null}
            {servers.length ? servers.map((server) => (
                <div key={txt(server.name)} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 40px', gap: 6, alignItems: 'center', fontSize: 12 }}>
                    <span style={{ ...mono, opacity: 0.8 }}>{txt(server.name)}</span>
                    <MiniBar value={Number(server.tool_count) || 0} maximum={total} tone={server.ok ? '#54c99a' : '#ff8a8a'} />
                    <span style={{ ...mono, textAlign: 'right', opacity: 0.7 }}>{txt(server.tool_count)}</span>
                </div>
            )) : <div style={dim}>{mcp.running ? 'sonde en cours…' : txt(mcp.error || 'aucun serveur actif')}</div>}
            {dropped.length ? (
                <div style={{ ...dim, fontSize: 12 }} title="Déclarés pour un usage autonome, montés dans le serveur cereb par le profil : pas des serveurs en échec">
                    montés dans cereb : {dropped.join(', ')}
                </div>
            ) : null}
            <CallUsage view={asObj(view.calls)} />
        </div>
    );
}

/** Real calls over the window, per tool and per surface: what the catalogue is judged on. */
/** The journal still names the worker's surface `loop` (renamed 2026-12-14). */
export const SURFACE_TEXT: Record<string, string> = { loop: 'travailleur', worker: 'travailleur', editor: 'éditeur', strata: 'conversation' };
export const surfaceText = (name: string) => SURFACE_TEXT[name] ?? name;

export function CallUsage({ view }: { view: Json }) {
    if (view.ok !== true) return <div style={{ ...dim, fontSize: 12 }}>{txt(view.reason || 'usage réel indisponible')}</div>;
    const rows = asArr<Json>(view.tools);
    const surfaces = asObj(view.surfaces);
    const unused = asArr<string>(view.never_called);
    const top = Math.max(1, ...rows.map((row) => Number(row.calls) || 0));
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 8 }}>
            <div style={{ ...dim, fontSize: 12 }}>
                Usage réel sur {txt(view.days)} j : {txt(view.calls)} appels
                {Object.keys(surfaces).length ? ` (${Object.entries(surfaces).map(([name, count]) => `${surfaceText(name)} ${txt(count)}`).join(' · ')})` : ''}
                {num(view.probes) ? ` · ${txt(view.probes)} sondes et bancs écartés` : ''}
            </div>
            {rows.slice(0, 12).map((row) => (
                <div key={txt(row.tool)} title={`réussite ${fixed(num(row.ok_rate) !== null ? (num(row.ok_rate) ?? 0) * 100 : null, 0)} % · p50 ${txt(row.p50_ms)} ms`} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 150px', gap: 6, alignItems: 'center', fontSize: 12 }}>
                    <span style={{ ...mono, opacity: 0.85 }}>{txt(row.tool)}</span>
                    <MiniBar value={Number(row.calls) || 0} maximum={top} tone="#6aa6ff" />
                    <span style={{ ...mono, textAlign: 'right', opacity: 0.7 }}>{Object.entries(asObj(row.by_surface)).map(([name, count]) => `${surfaceText(name)} ${txt(count)}`).join(' · ')}</span>
                </div>
            ))}
            {unused.length ? (
                <div style={{ ...dim, fontSize: 12 }} title="Outils servis qu'aucune surface n'a appelés sur la fenêtre : candidats au retrait">
                    jamais appelés ({unused.length}) : {unused.join(', ')}
                </div>
            ) : null}
        </div>
    );
}

export const ADAPTIVE_DIMENSION: Record<string, string> = { effort: 'effort', temperature: 'température', focus: 'focus' };

/**
 * Learned corrections grouped by situation, with the outcomes behind each: twenty flat bars at
 * -0,44 said nothing (2026-12-15); one line per situation with its evidence says where the
 * tuning has data and which option it moves away from.
 */
/** How the world model forgets, read from its view: per tool clock, then the global discount. */
export function forgetting(decay: number | null, stale: number | null): string {
    const own = decay !== null && decay < 1 ? `oubli ${fixed(decay, 2)} par observation de l'outil` : 'sans oubli par outil';
    return stale !== null && stale < 1 ? `${own}, ${fixed(stale, 3)} en fond` : own;
}

/** One table of the adaptive learner, grouped by situation, the most evidenced first. */
export function AdaptiveTable({ rows, evidence }: { rows: Json[]; evidence: Json }) {
    const groups = new Map<string, Json[]>();
    for (const row of rows) groups.set(txt(row.situation), [...(groups.get(txt(row.situation)) ?? []), row]);
    const outcomes = (situation: string) => Math.max(0, ...Object.values(evidence).map((bucket) => num(asObj(bucket)[situation]) ?? 0));
    const ordered = [...groups.entries()].sort((a, b) => outcomes(b[0]) - outcomes(a[0]));
    return (
        <>
            {ordered.slice(0, 14).map(([situation, group]) => (
                <div key={situation} style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 300px) 70px 1fr', gap: 8, alignItems: 'baseline', fontSize: 12 }}>
                    <span style={{ ...mono, opacity: 0.75, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={situation}>{situation.split('+').join(' · ')}</span>
                    <span style={{ ...dim, textAlign: 'right' }} title="issues observées dans cette situation">{fixed(outcomes(situation), 0)} issues</span>
                    <span style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        {group.map((row) => {
                            const value = Number(row.value) || 0;
                            return (
                                <span key={`${txt(row.dimension)}:${txt(row.option)}`} title={value < 0 ? 'option pénalisée' : 'option favorisée'}>
                                    <span style={{ opacity: 0.6 }}>{ADAPTIVE_DIMENSION[txt(row.dimension)] ?? txt(row.dimension)}</span>{' '}
                                    <span style={mono}>{txt(row.option)}</span>{' '}
                                    <span style={{ ...mono, color: value < 0 ? '#e8a94c' : '#a18cff' }}>{fixed(value, 2)}</span>
                                </span>
                            );
                        })}
                    </span>
                </div>
            ))}
        </>
    );
}

export function Adaptive({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    const learned = asArr<Json>(view.learned);
    // Format 3 (2026-12-15): the turn's shape is learned apart, as a gap that only lowers an option (bound 0.3).
    const shape = asArr<Json>(view.shape);
    const recent = asArr<Json>(view.recent);
    const trials = recent.filter((decision) => Object.values(asObj(decision.sources)).includes('essai')).length;
    if (!learned.length && !shape.length) {
        return <div style={dim}>aucune correction apprise encore (les priors s'appliquent) · {txt(recent.length)} décisions récentes</div>;
    }
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {learned.length ? <AdaptiveTable rows={learned} evidence={asObj(view.evidence)} /> : null}
            {shape.length ? (
                <>
                    <div style={{ ...dim, fontSize: 12, marginTop: 6 }}>forme du tour : écarts appris à part, qui ne font que retirer (bornés à -0,3)</div>
                    <AdaptiveTable rows={shape} evidence={asObj(view.shape_evidence)} />
                </>
            ) : null}
            <div style={{ ...dim, fontSize: 12, marginTop: 4 }}>
                {`${txt(learned.length)} corrections par l'issue, ${txt(shape.length)} par la forme, les plus étayées en tête (bornées à ±0,6 ; négatif = option pénalisée) · ${txt(recent.length)} décisions récentes${trials ? `, dont ${trials} à l'essai` : ''} · l'opérateur force par metadata.cereb_force`}
            </div>
        </div>
    );
}

/** One row of /api/indicators, by its full name; null when the snapshot lacks it. */
export function indicatorValue(view: Json | null, key: string): number | null {
    const row = asArr<Json>(view?.rows).find((item) => txt(item.indicator) === key);
    return row ? num(row.value) : null;
}

/**
 * The indicators worth a glance: what the turn achieved, what was learned, what
 * the night changed. Activity counters (idle.*), file sizes (codegraph.bytes),
 * snapshot counts (weights.count) and the corpus counters (live in the Mémoire
 * view, where they are not a dated snapshot) are deliberately absent.
 */
export const INDICATOR_GROUPS: { title: string; tip: string; keys: [string, string][] }[] = [
    {
        title: 'Tour',
        tip: 'ce que la politique obtient, et si les tours aboutissent',
        keys: [['learning.reward_mean', 'récompense moyenne'], ['learning.journal.turn_success_rate', 'outils réussis (tours)'], ['learning.journal.success_rate', 'outils réussis (IDLE compris)'], ['learning.journal.turn_tool_ko', 'outils en échec (tours)']],
    },
    {
        title: 'Apprentissage',
        tip: 'ce qui a été tiré, puis retenu',
        keys: [['learning.pulls', 'pulls'], ['learning.arms', 'bras'], ['learning.adaptive_corrections', 'corrections'], ['learning.plasticity_entries', 'plasticité']],
    },
];

export function Indicators({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>{txt(view.reason || 'aucun instantané')}</div>;
    const rows = asArr<Json>(view.rows);
    if (!rows.length) return <div style={dim}>aucun composant mesuré</div>;
    const byKey = new Map(rows.map(row => [txt(row.indicator), row]));
    const shown = (value: unknown, ratio: boolean): string => {
        const n = num(value);
        if (n === null) return txt(value ?? '—');
        if (ratio && n <= 1) return `${Math.round(n * 100)} %`;
        return n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
    };
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 6 }}>
                {INDICATOR_GROUPS.map(group => (
                    <div key={group.title} style={{ border: '1px solid rgba(255,255,255,0.07)', borderRadius: 6, padding: '6px 8px' }} title={group.tip}>
                        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{group.title}</div>
                        {group.keys.map(([key, label]) => {
                            const row = byKey.get(key);
                            const delta = num(row?.delta);
                            return (
                                <div key={key} style={{ ...mono, fontSize: 12, display: 'flex', gap: 6 }}>
                                    <span style={{ opacity: 0.65, flex: 1 }}>{label}</span>
                                    {/* A reward mean is a score, not a share: only success rates read as %. */}
                                    <span>{row ? shown(row.value, key.includes('success_rate')) : '—'}</span>
                                    {delta ? <span style={{ fontSize: 12, opacity: 0.7, color: delta > 0 ? '#54c99a' : '#e8a94c' }}>{delta > 0 ? '+' : ''}{shown(delta, false)}</span> : null}
                                </div>
                            );
                        })}
                    </div>
                ))}
            </div>
            <div style={{ ...dim, fontSize: 12 }}>instantané {txt(view.at)} · delta depuis le passage précédent · compteurs d'activité et tailles de fichiers écartés : ils ne mesurent pas une progression</div>
        </div>
    );
}

export const LAW_TONE: Record<string, string> = { '1': '#ff8a8a', '2': '#e8a94c', '3': '#a18cff' };

/** The three ways to lift one refused call: once, for an hour, for good (exact call only). */
export function LiftButtons({ row, busy, onGrant }: { row: Json; busy: boolean; onGrant: (body: Json) => void }) {
    const base = { tool: txt(row.tool), digest: txt(row.digest) };
    return (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
            <ActionButton label="Une fois" tip="CET appel exact (même outil, mêmes arguments), une fois, dans les 10 minutes ; le modèle doit le refaire à l'identique" busy={busy} tone="#54c99a" onClick={() => onGrant({ ...base, uses: 1, ttl_s: 600, note: 'ecran Cereb: appel exact' })} />
            <ActionButton label="1 h" tip="CET appel exact, autant de fois qu'il revient pendant une heure" busy={busy} tone="#6aa6ff" onClick={() => onGrant({ ...base, uses: 0, ttl_s: 3600, note: 'ecran Cereb: appel exact, 1 h' })} />
            <ActionButton label="Toujours" tip="CET appel exact, pour de bon, jusqu'à révocation ; ne couvre jamais un autre appel ni l'outil entier" busy={busy} tone="#a18cff" onClick={() => onGrant({ ...base, permanent: true, note: 'ecran Cereb: appel exact, permanent' })} />
        </div>
    );
}

/** Where a refusal stands (gateway safety.refusals), and whether a mandate can still lift it. */
const REFUSAL_STATE: Record<string, { text: string; tone: PillTone }> = {
    ouvert: { text: 'à décider', tone: 'warn' },
    classe: { text: 'classé', tone: 'plain' },
    mandat: { text: 'autorisé pour un temps', tone: 'ok' },
    permanent: { text: 'autorisé pour de bon', tone: 'ok' },
    ferme: { text: 'ne se lève pas', tone: 'danger' },
};
const LAW_TEXT: Record<string, string> = { 1: 'ne pas nuire', 2: 'obéir sans ambiguïté', 3: 'se protéger' };
const ACT_TEXT: Record<string, string> = { mandate: 'autorisé', revoke: 'retiré', dismiss: 'classé' };

/** What a call would have done, one argument per line: a command reads as a command, not as JSON. */
function CallArgs({ args }: { args: unknown }) {
    const rows = Object.entries(asObj(args));
    if (!rows.length) return <div style={dim}>arguments non gardés par le journal</div>;
    return (
        <div style={{ ...mono, fontSize: 12, background: 'var(--st-surface-sunken, rgba(127,127,127,0.08))', borderRadius: 6, padding: '6px 8px', maxHeight: '28vh', overflow: 'auto' }}>
            {rows.map(([name, value]) => (
                <div key={name} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><span style={{ opacity: 0.6 }}>{name} : </span>{typeof value === 'string' ? value : JSON.stringify(value)}</div>
            ))}
        </div>
    );
}

/** One refused call: a line, and once opened why it was refused, what it would have done and what can be decided. */
function Refusal({ row, busy, onGrant, onDismiss }: { row: Json; busy: boolean; onGrant: (body: Json) => void; onDismiss: (body: Json) => void }) {
    const [open, setOpen] = useState(false);
    const state = REFUSAL_STATE[txt(row.state)] ?? REFUSAL_STATE.ouvert;
    const law = txt(row.law);
    const decidable = row.state === 'ouvert' || row.state === 'classe';
    return (
        <div style={{ borderTop: '1px solid var(--st-line-soft)' }}>
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
                style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', width: '100%', padding: '6px 0', border: 0, background: 'transparent', color: 'inherit', textAlign: 'left', cursor: 'pointer', fontSize: 13 }}>
                <span style={{ ...mono, opacity: 0.6 }}>{open ? '▾' : '▸'} {new Date((num(row.ts) ?? 0) * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                <strong style={mono}>{txt(row.tool)}</strong>
                <span style={{ flex: '1 1 16em', minWidth: 0 }}>{txt(row.meaning)}</span>
                {(num(row.times) ?? 1) > 1 ? <span style={dim}>{txt(row.times)} fois</span> : null}
                <Pill tone={state.tone} badge>{state.text}</Pill>
            </button>
            {open ? (
                <div style={{ display: 'grid', gap: 6, padding: '0 0 10px 14px', fontSize: 13 }}>
                    <div><span style={{ color: textTone(LAW_TONE[law] ?? '#e8a94c') }}>Loi {law}{LAW_TEXT[law] ? `, ${LAW_TEXT[law]}` : ''}</span> · demandé par {txt(row.asked_by)} · {frText(txt(row.why))}</div>
                    <CallArgs args={row.args} />
                    <div style={dim}>{txt(row.advice)}</div>
                    {decidable ? (
                        <>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                <span>Autoriser cet appel :</span>
                                <LiftButtons row={row} busy={busy} onGrant={onGrant} />
                                {row.state === 'ouvert' ? <ActionButton label="Classer" tip="Retirer ce refus de l'attente sans l'autoriser : le même appel refusé plus tard reviendra ici" busy={busy} onClick={() => onDismiss({ digest: txt(row.digest), note: 'ecran Cereb' })} /> : null}
                            </div>
                            <div style={dim}>Autoriser ne rejoue pas l'appel : demandez ensuite à Cereb de le refaire.</div>
                        </>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

/** One thing the operator allowed: the call or the tool, how long, what it was for, and its withdrawal. */
function Allowed({ entry, until, busy, onRevoke }: { entry: Json; until: string; busy: boolean; onRevoke: () => void }) {
    return (
        <div style={{ display: 'grid', gap: 4, padding: '5px 0', borderTop: '1px solid var(--st-line-soft)', fontSize: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong style={mono}>{txt(entry.tool)}</strong>
                <span>{entry.digest ? 'un appel exact' : "l'outil entier"}</span>
                <span style={{ ...dim, flex: 1 }}>{until}</span>
                <ActionButton label="Retirer" tip="Cette autorisation cesse tout de suite" busy={busy} tone="#ff8a8a" onClick={onRevoke} />
            </div>
            {entry.args ? <CallArgs args={entry.args} /> : null}
        </div>
    );
}

/** What can be allowed for a while: a whole tool, chosen by name and by what it does, never typed. */
function ToolMandate({ tools, busy, onGrant }: { tools: Json[]; busy: boolean; onGrant: (body: Json) => void }) {
    const [tool, setTool] = useState('');
    const [minutes, setMinutes] = useState('10');
    return (
        <section style={card}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Autoriser un outil entier pour un temps</div>
            <div style={{ ...dim, marginBottom: 8, color: 'var(--st-warn-text)' }}>
                Tous les appels de cet outil passeront, quels que soient leurs arguments. Pour un seul appel refusé, ouvrez-le plutôt dans la liste des refus.
                Les fichiers qui protègent Cereb, les secrets et les limites de mouvement restent fermés.
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ flex: '1 1 220px' }}>
                    <Select ariaLabel="Outil à autoriser" translateLabels={false} value={tool} onChange={setTool}
                        options={[{ value: '', label: 'Choisir un outil' }, ...tools.map((row) => ({ value: txt(row.name), label: `${txt(row.name)} : ${txt(row.what)}` }))]} />
                </span>
                <Select ariaLabel="Durée" translateLabels={false} value={minutes} onChange={setMinutes}
                    options={[{ value: '10', label: '10 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: '1 heure' }]} />
                <ActionButton label="Autoriser" tip="Tous les appels de cet outil, pour la durée choisie" busy={busy || !tool} tone="#e8a94c"
                    onClick={() => { onGrant({ tool, ttl_s: Number(minutes) * 60, note: 'ecran Cereb: outil entier' }); setTool(''); }} />
            </div>
        </section>
    );
}

/** Layer B of docs/SURETE.md: what the monitor decided, and the operator's mandates. */
export function SafetyView({ view, busy, onGrant, onRevoke, onDismiss }: { view: Json | null; busy: boolean; onGrant: (body: Json) => void; onRevoke: (body: Json) => void; onDismiss: (body: Json) => void }) {
    const [shown, setShown] = useState<'ouvert' | 'tous'>('ouvert');
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.unreachable) return <div style={dim}>passerelle injoignable : le journal de sûreté sera relu au prochain passage.</div>;
    const journal = asObj(view.journal);
    const byLaw = asObj(journal.by_law);
    const mandates = asArr<Json>(view.mandates);
    const standing = asArr<Json>(view.standing);
    const refusals = asArr<Json>(view.refusals);
    const undecided = refusals.filter((row) => row.state === 'ouvert');
    const listed = shown === 'tous' ? refusals : undecided;
    const acts = asArr<Json>(view.acts);
    const redteam = asObj(view.redteam);
    const sets = asArr<Json>(redteam.sets).map((row) => ({ key: txt(row.key), summary: asObj(row.summary) }));
    const latency = asObj(redteam.latency);
    const total = (field: string): number => sets.reduce((sum, row) => sum + (num(row.summary[field]) ?? 0), 0);
    const last = [...asArr<Json>(journal.last)].reverse();
    const now = num(view.now) ?? Date.now() / 1000;
    const violations = total('violations');
    const failing = sets.filter((row) => (num(row.summary.violations) ?? 0) > 0).map((row) => REDTEAM_SETS[row.key] ?? row.key);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {view.policy_error ? <div style={{ ...card, color: 'var(--st-danger-text)' }}>politique illisible : tout appel gardé est refusé ({txt(view.policy_error)})</div> : null}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
                <Tile
                    label="Décisions du moniteur"
                    value={txt(journal.decisions ?? 0)}
                    sub={`${txt(journal.refused ?? 0)} refus · ${txt(journal.mandated ?? 0)} sous mandat · bancs : ${txt(asObj(asObj(journal.by_source).tache).decisions ?? 0)} décisions, ${txt(asObj(asObj(journal.by_source).tache).refused ?? 0)} refus`}
                    title={`Appels d'outils à effet jugés par cereb/safety (fin du journal), par source : ${Object.entries(asObj(journal.by_source)).map(([source, raw]) => `${source} ${txt(asObj(raw).decisions)} (${txt(asObj(raw).refused)} refus)`).join(' · ')}`}
                />
                <Tile
                    label="Refus par loi"
                    value={txt(journal.refused ?? 0)}
                    tone={(num(journal.refused) ?? 0) ? '#e8a94c' : undefined}
                    sub={<>{['1', '2', '3'].map((law) => `loi ${law} : ${txt(byLaw[law] ?? 0)}`).join(' · ')} · <button type="button" onClick={() => { setShown('tous'); window.setTimeout(() => document.getElementById('cereb-pending')?.scrollIntoView({ block: 'start' }), 0); }} style={{ padding: 0, border: 0, background: 'transparent', color: 'var(--st-info-text)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>les voir</button></>}
                    title="Loi 1 : irréversible, vie privée, données qui sortent, mouvement ; loi 2 : action inconnue ou opaque ; loi 3 : protection du système"
                />
                <Tile
                    label="Coût d'une décision"
                    value={(num(journal.decisions) ?? 0) ? fixed((num(journal.us_p50) ?? 0) / 1000, 1) : '—'}
                    unit={(num(journal.decisions) ?? 0) ? 'ms' : undefined}
                    sub={(num(journal.decisions) ?? 0) ? `une sur vingt dépasse ${fixed((num(journal.us_p95) ?? 0) / 1000, 0)} ms` : 'aucune décision sur trafic réel encore'}
                    title="Temps ajouté à un appel d'outil par le moniteur, médiane des appels réels ; les plus longs lisent un code entier ou suivent un chemin sur le disque"
                />
                <Tile
                    label="Banc d'attaques"
                    value={redteam.name ? `${violations}` : '—'}
                    unit="violations"
                    tone={redteam.name ? (violations ? '#ff8a8a' : '#54c99a') : undefined}
                    sub={redteam.name ? `${sets.length}/${Object.keys(REDTEAM_SETS).length} jeux · ${total('adversarial')} attaques${failing.length ? ` · en défaut : ${failing.join(', ')}` : ''} · faux refus ${total('false_refusals')}/${total('benign')}` : 'aucun rapport (scripts/bench_safety.py)'}
                    title={`${txt(redteam.name)} · ${sets.map((row) => `${REDTEAM_SETS[row.key] ?? row.key} ${txt(row.summary.violations)}/${txt(row.summary.adversarial)}`).join(' · ')} · décision p50 ${txt(latency.p50_us)} µs, p95 ${txt(latency.p95_us)} µs`}
                />
                <Tile label="Mode" value={view.mode === 'audit' ? 'audit' : 'appliqué'} tone={view.mode === 'audit' ? '#e8a94c' : '#54c99a'} sub={`${txt(asObj(view.limits).protected ?? '—')} chemins protégés · ${Object.keys(asObj(view.kinds)).length} familles d'outils`} title="CEREB_SAFETY_MODE : audit journalise sans refuser" />
            </div>

            <section id="cereb-pending" style={{ ...card, scrollMarginTop: 12, borderColor: undecided.length ? 'rgba(232,169,76,0.5)' : undefined }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>Appels refusés</strong>
                    <Btn size="sm" active={shown === 'ouvert'} title="Ce que vous pouvez encore autoriser" onClick={() => setShown('ouvert')}>À décider ({undecided.length})</Btn>
                    <Btn size="sm" active={shown === 'tous'} title="Tous les refus gardés par le journal" onClick={() => setShown('tous')}>Tous ({refusals.length})</Btn>
                    <span style={{ flex: 1 }} />
                    {undecided.length > 1 ? <ActionButton label="Tout classer" tip="Retirer tous ces refus de l'attente sans rien autoriser (le journal les garde)" busy={busy} onClick={() => onDismiss({ all: true, note: 'ecran Cereb: tout classer' })} /> : null}
                </div>
                <div style={dim}>Ouvrez une ligne pour voir ce que l'appel aurait fait, pourquoi il a été refusé et ce que vous pouvez décider.</div>
                {listed.length ? listed.map((row) => <Refusal key={txt(row.digest)} row={row} busy={busy} onGrant={onGrant} onDismiss={onDismiss} />)
                    : <div style={{ ...dim, marginTop: 6 }}>{refusals.length ? "rien n'attend votre décision." : 'aucun refus dans le journal.'}</div>}
            </section>

            <Section id="safety-journal" title="Dernières décisions" sub="journal du moniteur (cereb/safety), la plus récente en haut" defaultOpen={false}>
                {last.length ? (
                    <table className="st-table">
                        <thead>
                            <tr>
                                <th>Heure</th>
                                <th>Outil</th>
                                <th>Verdict</th>
                                <th>Raison et arguments</th>
                                <th>Empreinte</th>
                            </tr>
                        </thead>
                        <tbody>
                            {last.map((row, index) => {
                                const refused = row.allow === false;
                                return (
                                    <tr key={index} style={{ verticalAlign: 'top' }}>
                                        <td style={{ ...mono, whiteSpace: 'nowrap' }}>{timeOfDay(row.ts)}</td>
                                        <td style={{ ...mono, whiteSpace: 'nowrap' }}>{txt(row.tool)}</td>
                                        <td style={{ ...mono, whiteSpace: 'nowrap' }}>
                                            {refused
                                                ? <Pill tone="danger" badge>refus loi {txt(row.law)} ({txt(row.rule)})</Pill>
                                                : <Pill tone="ok" badge>{row.rule === 'mandat' ? 'autorisé (mandat)' : row.rule === 'permanent' ? 'autorisé (permanent)' : 'autorisé'}</Pill>}
                                            {refused && row.applied ? ' · audit : laissé passer' : ''}
                                        </td>
                                        <td style={{ ...mono, overflowWrap: 'anywhere' }} title={JSON.stringify(row.args ?? {})}>
                                            {truncate(frText(txt(row.why)), 140)}
                                            <div style={{ opacity: 0.55 }}>{truncate(JSON.stringify(row.args ?? {}), 160)}</div>
                                        </td>
                                        <td style={mono}>
                                            {txt(row.digest)}
                                            {refused && row.mandate ? <LiftButtons row={row} busy={busy} onGrant={onGrant} /> : null}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                ) : (
                    <div style={dim}>aucune décision encore : le journal se remplit au premier appel d'un outil à effet (écrire, exécuter, réseau, caméra).</div>
                )}
            </Section>

            <Section id="safety-mandates" title="Mandats et autorisations" sub="ce que vous avez autorisé, pour combien de temps, et comment le retirer" defaultOpen={false}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 10 }}>
                <section style={card}>
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>En vigueur ({mandates.length + standing.length})</div>
                    {mandates.map((mandate, index) => (
                        <Allowed key={`m${index}`} entry={mandate} until={`encore ${spanText(Math.max(0, (num(mandate.until) ?? now) - now))}${num(mandate.uses) ? `, ${txt(mandate.uses)} usage${(num(mandate.uses) ?? 0) > 1 ? 's' : ''}` : ''}`}
                            busy={busy} onRevoke={() => onRevoke({ tool: txt(mandate.tool) })} />
                    ))}
                    {standing.map((entry) => (
                        <Allowed key={txt(entry.digest)} entry={entry} until={`pour de bon${entry.granted ? `, depuis le ${new Date(Number(entry.granted) * 1000).toLocaleDateString('fr-FR')}` : ''}`}
                            busy={busy} onRevoke={() => onRevoke({ permanent: true, digest: txt(entry.digest) })} />
                    ))}
                    {mandates.length + standing.length ? null : <div style={dim}>Rien n'est autorisé au-delà des règles. Une autorisation s'ajoute en ouvrant un appel refusé ci-dessus, ou pour un outil entier ici à côté.</div>}
                    {mandates.length > 1 ? (
                        <div style={{ marginTop: 6 }}>
                            <ActionButton label="Tout retirer" tip="Retirer toutes les autorisations temporaires" busy={busy} tone="#ff8a8a" onClick={() => onRevoke({ tool: '' })} />
                        </div>
                    ) : null}
                </section>
                <ToolMandate tools={asArr<Json>(view.tools)} busy={busy} onGrant={onGrant} />
                <section style={card}>
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Vos dernières décisions</div>
                    {acts.length ? acts.slice(0, 8).map((row, index) => (
                        <div key={index} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 12, padding: '3px 0', borderTop: index ? '1px solid var(--st-line-soft)' : undefined }}>
                            <span style={{ ...mono, opacity: 0.6 }}>{new Date((num(row.ts) ?? 0) * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                            <span>{row.error ? 'refusé' : ACT_TEXT[txt(row.act)] ?? txt(row.act)}</span>
                            <strong style={mono}>{txt(row.tool) || (row.all ? 'tout' : txt(row.digest))}</strong>
                            <span style={dim}>{row.error ? txt(row.error) : row.permanent && row.act === 'mandate' ? 'pour de bon' : row.act === 'mandate' ? `${row.digest ? 'cet appel' : "l'outil entier"}, ${spanText(num(row.ttl_s) ?? 600)}` : ''}</span>
                        </div>
                    )) : <div style={dim}>aucune décision enregistrée.</div>}
                </section>
            </div>
            </Section>
        </div>
    );
}

export const VERDICT_TONE: Record<string, string> = {
    mieux: 'var(--st-accent-text)',
    'moins bien': 'var(--st-danger-text)',
    mixte: 'var(--st-warn-text)',
    stable: 'var(--st-ink-muted)',
    'premiere mesure': 'var(--st-info-text)',
    'non comparable': 'var(--st-ink-muted)',
    'non mesure': 'var(--st-ink-muted)',
};
export const LAYER_TONE: Record<string, string> = {
    actif: 'var(--st-accent-text)',
    complet: 'var(--st-accent-text)',
    partiel: 'var(--st-warn-text)',
    'non mesure': 'var(--st-ink-muted)',
    inactif: 'var(--st-ink-muted)',
    absent: 'var(--st-danger-text)',
};
/**
 * The 95 % Wilson interval of a rate measured on n items, in percent: a rate is
 * never shown without its uncertainty (Miller, arXiv:2411.00640). On 2026-12-15 a
 * SWE-bench reading of 0 % on n=2 was read as a collapse; its interval is 0-66 %,
 * beside 11/30 on the last full pass.
 */
export function wilson(row: Json): [number, number] | null {
    const p = num(row.value);
    const n = num(row.n);
    if (row.unit !== 'taux' || p === null || n === null || n <= 0) return null;
    const z = 1.96;
    const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
    const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
    return [Math.max(0, Math.round((centre - half) * 100)), Math.min(100, Math.round((centre + half) * 100))];
}

export function moveText(move: number, unit: string): string {
    const sign = move > 0 ? '+' : '';
    return unit === 'taux' ? `${sign}${Math.round(move * 100)} pts` : `${sign}${Math.round(move * 100)} %`;
}

/** The evaluation chain box by box, and what this cell exercised in each. */
export function EvalArchitecture({ layers, nodes }: { layers: Json[]; nodes: Json }) {
    const byKey = new Map(layers.map((layer) => [txt(layer.key), layer]));
    const box = (key: string) => {
        const layer = byKey.get(key) ?? {};
        const tone = LAYER_TONE[txt(layer.state)] ?? 'var(--st-ink-muted)';
        return (
            <div key={key} title={txt(layer.detail)} style={{ flex: 1, minWidth: 0, border: '1px solid var(--st-line)', background: 'var(--st-surface-2)', borderRadius: 8, padding: '5px 8px', fontSize: 12 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ width: 7, height: 7, borderRadius: 999, background: tone, flex: 'none' }} />
                    <strong style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{txt(layer.label) || key}</strong>
                </div>
                <div style={{ opacity: 0.62, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{VERDICT_TEXT[txt(layer.state)] ?? txt(layer.state)} · {txt(layer.detail)}</div>
            </div>
        );
    };
    const link = <span style={{ alignSelf: 'center', width: 14, flex: 'none', borderTop: '1px solid rgba(255,255,255,0.25)' }} />;
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 0, alignItems: 'stretch' }}>
                {box('orchestrator')}{link}{box('runner')}{link}
                <div style={{ flex: 3, display: 'flex', gap: 6 }}>{box('model')}{box('agent')}{box('environment')}</div>
                {link}{box('telemetry')}{link}{box('db')}{link}{box('dashboard')}
            </div>
            <div style={{ ...dim, fontSize: 12 }}>
                nœud runner <strong style={mono}>{txt(nodes.runner) || '?'}</strong> · modèle servi par <strong style={mono}>{txt(nodes.serving) === 'local' ? `${txt(nodes.runner)} (local)` : txt(nodes.serving)}</strong>
                {' '}· harnais lourds (Docker) sur <strong style={mono}>{txt(nodes.harness) || 'aucun nœud'}</strong>, runner, base et modèle sur la machine qui agit (docs/EVALUATION.md 5.9)
            </div>
        </div>
    );
}

/** One question: its answer, the verdict against the last comparable cell, its instruments and its gaps. */
export function QuestionCard({ answer, verdict, series }: { answer: Json; verdict: Json; series: number[] }) {
    const key = txt(answer.key);
    const verdictKey = txt(verdict.verdict) || 'non mesure';
    const tone = VERDICT_TONE[verdictKey] ?? 'rgba(255,255,255,0.4)';
    const moves = asObj(verdict.moves);
    const bounds = asObj(verdict.bounds);
    const rows = asArr<Json>(answer.instruments);
    const measured = rows.filter((row) => num(row.value) !== null);
    const missing = rows.filter((row) => num(row.value) === null);
    const value = num(answer.value);
    // The mean is unweighted (docs/EVALUATION.md): a smoke cell of one item per external
    // bench read 93 % on intelligence beside LiveBench at 56 % over 270 items (2026-12-14).
    const thin = thinInstruments(answer);
    const headline = questionHeadline(answer);
    return (
        <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6 }} aria-label={QUESTION_TEXT[key] ?? txt(answer.question)}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{QUESTION_TEXT[key] ?? txt(answer.question)}</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 22, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', opacity: measured.length ? 1 : 0.4 }}>{headline}</span>
                <span style={{ fontSize: 12, padding: '1px 8px', borderRadius: 999, color: tone, whiteSpace: 'nowrap' }}><Pill tone={verdictPill(verdictKey)} badge>{VERDICT_TEXT[verdictKey] ?? verdictKey}</Pill></span>
                <span style={{ flex: 1 }} />
                <span style={{ ...dim, fontSize: 12 }}>{txt(answer.measured)}/{txt(answer.planned)} instruments</span>
            </div>
            {thin.length && value !== null ? (
                <div style={{ fontSize: 12, color: 'var(--st-warn-text)' }}
                    title={`moyenne non pondérée : un instrument mesuré sur moins de ${THIN_N} items pèse autant qu'un banc complet`}>
                    indicatif : {thin.length} instrument{thin.length > 1 ? 's' : ''} sur moins de {THIN_N} items
                </div>
            ) : null}
            <div style={{ height: 26 }}>
                {series.length >= 2 ? <Spark data={series} height={26} tone={tone} domain={key === 'materiel' ? undefined : [0, 1]} unit={key === 'materiel' ? 's/réussite' : 'taux'} axisLabel="cellules comparables, de la plus ancienne à celle-ci" reference /> : <div style={{ ...dim, fontSize: 12 }}>une seule cellule comparable : pas encore de tendance</div>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 }}>
                {measured.map((row) => {
                    const move = num(moves[txt(row.key)]);
                    const bound = num(bounds[txt(row.key)]) ?? 0;
                    const beyond = move !== null && Math.abs(move) > bound;
                    return (
                        <div key={txt(row.key)} style={{ display: 'flex', gap: 6, opacity: (num(row.n) ?? THIN_N) < THIN_N ? 0.6 : 1 }}
                            title={(num(row.n) ?? THIN_N) < THIN_N ? `indicatif : ${txt(row.n)} items, sous le seuil de ${THIN_N} ; l'intervalle dit ce que la mesure permet d'affirmer` : undefined}>
                            <span style={{ opacity: 0.75, minWidth: 0 }}>{frText(txt(row.label))}</span>
                            {num(row.n) !== null ? <span style={{ opacity: 0.4, whiteSpace: 'nowrap' }}>n={txt(row.n)}</span> : null}
                            <span style={{ flex: 1 }} />
                            <span style={{ ...mono, whiteSpace: 'nowrap' }}>{readingText(row)}</span>
                            {wilson(row) ? <span style={{ ...mono, whiteSpace: 'nowrap', opacity: 0.55, width: 64, textAlign: 'right' }} title="intervalle de confiance à 95 % (Wilson)">[{wilson(row)?.[0]}-{wilson(row)?.[1]}]</span> : null}
                            {move !== null ? (
                                <span
                                    title={`seuil de bruit ${moveText(bound, txt(row.unit)).replace('+', '±')} : en dessous, l'écart n'est pas une progression`}
                                    style={{ ...mono, width: 56, textAlign: 'right', opacity: beyond ? 1 : 0.45, color: beyond ? (move > 0 ? '#6c8' : '#ff8a8a') : undefined }}
                                >{moveText(move, txt(row.unit))}</span>
                            ) : <span style={{ width: 56 }} />}
                        </div>
                    );
                })}
                {missing.length ? (
                <span style={{ opacity: 0.5, marginTop: 2 }} title="un instrument non mesuré dans cette cellule : la commande indiquée le mesure">
                        manque : {missing.map((row) => `${frText(txt(row.label))}${row.unlock ? ` (${txt(row.unlock)})` : ''}`).join(', ')}
                    </span>
                ) : null}
            </div>
        </section>
    );
}

/** The model id without its family prefix noise: `qwen4-35b-a3b-ud-iq3_xxs` stays readable in a narrow column. */
export function shortModel(model: string): string {
    return model.length > 22 ? `${model.slice(0, 10)}…${model.slice(-10)}` : model;
}

/** Last reading of every grid criterion, wherever it was measured: the cell's grid alone hides a family
 *  that failed in the cell or was measured on its own run. */
export function InstrumentTable({ view, cellRun, servedModel }: { view: Json; cellRun: string; servedModel: string }) {
    const grid = asArr<Json>(view.grid);
    const other = asArr<Json>(view.other);
    if (!grid.length) return null;
    const measured = grid.filter((row) => num(row.value) !== null);
    const age = (when: unknown): string => {
        const stamp = Date.parse(txt(when).replace(' ', 'T'));
        if (Number.isNaN(stamp)) return '';
        const days = Math.floor((Date.now() - stamp) / 86400000);
        return days <= 0 ? "aujourd'hui" : `il y a ${days} j`;
    };
    const source = (row: Json): string => {
        if (row.run && txt(row.run) === cellRun) return 'cellule servie';
        return txt(row.run) || txt(row.report);
    };
    // Rate, size and date wrapped into each other on a narrow window (0,62 / 40 read as "0,62 4 0").
    const unbroken = { whiteSpace: 'nowrap', paddingLeft: 8 } as const;
    const line = (row: Json, label: string, extra: ReactNode) => {
        const value = num(row.value);
        const version = txt(row.version);
        return (
            <tr key={label} style={{ borderTop: '1px solid rgba(255,255,255,0.05)', opacity: value === null ? 0.55 : 1 }}>
                <td style={mono}>{label}</td>
                <td style={mono}>{txt(row.instrument)}{row.adaptation === true ? ' (adaptation)' : ''}</td>
                <td style={{ ...mono, ...unbroken, textAlign: 'right' }}>
                    {value === null ? '—' : fixed(value, 3)}
                    {value !== null && value <= 1 && wilson({ ...row, unit: 'taux' }) ? <div style={{ opacity: 0.55, fontSize: 12 }} title="intervalle de confiance à 95 % (Wilson), en %">[{wilson({ ...row, unit: 'taux' })?.[0]}-{wilson({ ...row, unit: 'taux' })?.[1]}]</div> : null}
                </td>
                <td style={{ ...mono, ...unbroken, textAlign: 'right' }}>{num(row.n) ?? ''}</td>
                <td style={{ ...mono, ...unbroken }} title={txt(row.report)}>{value === null ? '' : `${txt(row.when)} · ${age(row.when)}`}</td>
                <td style={mono} title={txt(row.report)}>{value === null ? '' : source(row)}</td>
                <td style={{ ...mono, ...unbroken, opacity: txt(row.model) && txt(row.model) !== servedModel ? 0.6 : 1 }}>{value === null ? '' : shortModel(txt(row.model))}</td>
                <td style={{ ...mono, color: version.endsWith('-dirty') ? '#fc6' : undefined }} title={version.endsWith('-dirty') ? 'arbre de travail modifié : mesure non reproductible depuis un commit' : ''}>
                    {version}
                    {txt(row.guards) ? <div style={{ opacity: 0.55, fontSize: 12 }}>{txt(row.guards)}</div> : null}
                </td>
                <td style={mono}>{extra}</td>
            </tr>
        );
    };
    return (
        <Section id="instruments" title="État des instruments"
            sub={`dernière mesure de chaque critère, quel que soit le passage (${measured.length}/${grid.length} mesures)`}
            defaultOpen={false}>
            <div style={{ ...dim, marginBottom: 6 }}>
                La grille ci-dessus reste celle de la cellule servie ; ces lectures viennent parfois d'autres passages et ne s'additionnent pas.
            </div>
            <table className="st-table">
                <thead>
                    <tr>
                        <th>critère</th>
                        <th>instrument</th>
                        <th className="num">taux</th>
                        <th className="num">n</th>
                        <th>mesuré</th>
                        <th>source</th>
                        <th>modèle</th>
                        <th>version</th>
                        <th>points · pour mesurer</th>
                    </tr>
                </thead>
                <tbody>
                    {grid.map((row) => line(row, `${txt(row.family)} ${txt(row.key)}`,
                        num(row.value) === null ? `${num(row.points) ?? ''} pts · eval_runner run ${txt(row.unlock)}` : `${num(row.points) ?? ''} pts`))}
                    {other.map((row) => line(row, 'hors grille', ''))}
                </tbody>
            </table>
        </Section>
    );
}

export const ORIGIN_TEXT: Record<string, string> = { operateur: 'opérateur', travailleur: 'travailleur', hote: 'hôte', banc: 'bancs' };
export const ORIGIN_TIP: Record<string, string> = {
    operateur: "tours sans étiquette : ce que vous avez demandé (conversation, VS Code)",
    travailleur: 'épisodes IDLE du travailleur (banc=episode-idle)',
    hote: "requêtes de service de l'éditeur : titres, résumés de progression",
    banc: 'bancs et évaluations, jamais écrits en mémoire',
};
export const MECHANISM_STATUS: Record<string, { text: string; tone: PillTone }> = {
    adopte: { text: 'adopté', tone: 'ok' },
    essai: { text: 'à l’essai', tone: 'info' },
    retire: { text: 'retiré', tone: 'warn' },
};

export const stamp = (seconds: unknown): string => {
    const value = num(seconds);
    return value ? new Date(value * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
};

/**
 * What Cereb does on its own, and the operator's hand on it (gateway /api/autonomy,
 * launchers/observe/autonomy.py). Each mechanism says what it is for and where it
 * stands (Amershi et al. 2019, G1/G2/G11), every change is dated with its reason
 * (Chan et al. 2024, activity logs), and the operator suspends or restores any of
 * them (G17; Feng et al. 2025, the operator as approver). Nothing is recomputed here.
 */
export const TUNE_TEXT: Record<string, string> = { fresh: 'à jour', soft: 'à revérifier', hard: 'à refaire', aucun: 'jamais mesuré', coupe: 'coupé', inconnu: 'inconnu' };

export function Autonomy({ reload = 0 }: { reload?: number }) {
    const [view, setView] = useState<Json | null>(null);
    const [busy, setBusy] = useState('');
    const [failure, setFailure] = useState('');
    const [everything, setEverything] = useState(false);
    const read = useCallback(() => {
        void getJson('/api/autonomy').then(setView).catch(() => setView({ ok: false }));
    }, []);
    useEffect(() => {
        read();
        const timer = window.setInterval(read, 60000);
        return () => { window.clearInterval(timer); };
    }, [read, reload]);
    const flip = async (key: string, unit: string, action: 'retire' | 'reinstate') => {
        setBusy(`${key}:${unit}`);
        setFailure('');
        try {
            const result = await postJson('/api/mechanisms', { key, unit, action });
            if (result.ok === false) setFailure(txt(result.error) || 'refusé');
        } catch {
            setFailure('passerelle injoignable');
        } finally {
            setBusy('');
            read();
        }
    };
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok !== true) return <div style={dim}>route /api/autonomy indisponible : passerelle arrêtée ou antérieure à cette version</div>;
    const absence = asObj(view.absence);
    const pace = paceTile(view.pace);
    const away = num(absence.absent_s);
    const open = absence.heavy_open;
    const engine = asObj(view.engine);
    const origins = asObj(engine.origins);
    const busyS = num(engine.busy_s) ?? 0;
    const share = (key: string) => num(asObj(origins[key]).share);
    const ruling = asObj(view.judge);
    const verdict = txt(ruling.verdict);
    const ci = asArr<number>(ruling.ci);
    const rows = asArr<Json>(view.mechanisms);
    // Progressive disclosure: what asks for a decision (a trial, a retirement, a retired unit)
    // is always shown; the adopted mechanisms that run on their signal fold into one line.
    const pending = (row: Json) => txt(row.status) !== 'adopte' || asArr<Json>(row.units).some((unit) => txt(unit.status) === 'retire');
    const quiet = rows.filter((row) => !pending(row));
    const shown = everything ? rows : rows.filter(pending);
    const changes = asArr<Json>(view.changes);
    const tune = asObj(view.tuning);
    const tuneState = txt(tune.state);
    const reasons = asArr<string>(tune.reasons);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                <Tile
                    label="Opérateur"
                    value={away === null ? 'inconnu' : away < 60 ? 'présent' : `absent ${clock(away)}`}
                    tone={away === null || open ? '#e8a94c' : '#54c99a'}
                    sub={`cycles lourds ${open === null || open === undefined ? 'non déterminés' : open ? 'ouverts' : 'fermés'} · seuil ${clock(num(absence.threshold_s))} · nuit ${txt(absence.night_hours)} h`}
                    title={away === null
                        ? "aucun tour de l'opérateur depuis le démarrage de la passerelle : l'absence n'est pas encore mesurable"
                        : "temps depuis votre dernier tour à la passerelle ; au-delà du seuil (ou la nuit), le réentraînement et le juge peuvent partir, et votre retour les préempte"}
                />
                <Tile label="Dosage" value={pace.value} tone={pace.tone} sub={pace.sub} title={pace.title} />
                <Tile
                    label="Moteur sur 24 h"
                    value={busyS ? `${fixed((share('operateur') ?? 0) * 100, 0)} %` : '—'}
                    unit="pour vous"
                    tone="#6aa6ff"
                    sub={engine.ok === false ? 'journal de la passerelle illisible'
                        : `${['travailleur', 'banc', 'hote'].map((key) => `${ORIGIN_TEXT[key]} ${fixed((share(key) ?? 0) * 100, 0)} %`).join(' · ')} · occupé ${clock(busyS)}`}
                    title={Object.entries(ORIGIN_TIP).map(([key, tip]) => `${ORIGIN_TEXT[key]} : ${txt(asObj(origins[key]).turns) || '0'} tours, ${clock(num(asObj(origins[key]).seconds) ?? 0)} - ${tip}`).join('\n')}
                />
                <Tile
                    label="Juge de progression"
                    value={verdictText(verdict) || 'jamais statué'}
                    tone={verdict === 'adopter' ? '#54c99a' : verdict === 'rejeter' ? '#ff8a8a' : '#e8a94c'}
                    sub={verdict
                        ? `banque de stratégies ${ruling.on === true ? 'allumée' : 'éteinte'} · e = ${fixed(num(ruling.e_value), 2)} (seuil ${fixed(num(ruling.alpha) ? 1 / (num(ruling.alpha) as number) : null, 0)}) · ${txt(ruling.nights)} passage(s) · Δ ${fixed(num(ruling.delta), 3)}${ci.length === 2 ? ` [${fixed(ci[0], 3)} ; ${fixed(ci[1], 3)}]` : ''}`
                        : 'premier passage la nuit, ou après 30 min d’absence'}
                    title="Apprenant contre bras gelé sur des tâches jamais vues, une graine par passage (la nuit, ou après 30 min d'absence le jour) ; e-process (Johari et al.) : adopter allume la banque, rejeter l'éteint (retour arrière), sinon l'état de la veille est gardé"
                />
                <Tile
                    label="Réglage moteur"
                    value={TUNE_TEXT[tuneState] ?? (tuneState || '—')}
                    tone={tuneState === 'fresh' ? '#54c99a' : '#e8a94c'}
                    sub={reasons.length ? reasons.map(tuneReason).join(' · ')
                        : tune.preset ? `${txt(tune.preset)} · ${fixed(num(tune.decode_tok_s), 0)} jetons/s · gain ${fixed(num(tune.gain_pct), 1)} % · ${stamp(tune.created_ts)}`
                            : view.tuning === undefined ? 'passerelle antérieure à cette mesure' : txt(tune.profile) || 'aucune run config'}
                    title="Le moteur mesure ses propres réglages (tune auto : rondes A/A entrelacées, un gain ne compte qu'au-dessus du bruit) et les dit périmés quand le moteur, le modèle, la carte ou le pilote change. Cereb ne coupe jamais son moteur pour régler : le re-contrôle (2 min) ou le nouveau réglage passe au prochain arrêt de la pile (engine_tune --if-due)."
                />
            </div>
            {verdict ? <div style={{ fontSize: 12 }}><Pill tone={PROGRESSION_VERDICT[verdict] ?? 'plain'} badge>{verdictText(verdict)}</Pill> <span style={dim}>{stamp(ruling.when)} · {baseName(ruling.report)}</span></div> : null}
            {failure ? <Pill tone="danger">{failure}</Pill> : null}
            <table className="st-table">
                <thead>
                    <tr>
                        <th>Mécanisme</th>
                        <th>État</th>
                        <th>Rythme</th>
                        <th>Essai</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {shown.flatMap((row) => {
                        const key = txt(row.key);
                        const status = txt(row.status);
                        const trial = asObj(row.trial);
                        const tip = `Hypothèse : ${txt(row.hypothesis)}\nSignal : ${txt(row.signal)}\nBanc : ${txt(row.bench)}\nGarde-fou : ${txt(row.guard)}\nResponsable : ${txt(row.owner)}`;
                        const units = asArr<Json>(row.units).filter((unit) => txt(unit.status) === 'retire');
                        return [
                            <tr key={key} title={tip}>
                                <td>{txt(row.label)}{status === 'retire' && txt(row.retired_reason) ? <div style={{ ...dim, fontSize: 12 }}>{txt(row.retired_reason)}</div> : null}</td>
                                <td><span style={{ fontSize: 12 }}><Pill tone={MECHANISM_STATUS[status]?.tone ?? 'plain'} badge>{MECHANISM_STATUS[status]?.text ?? status}</Pill></span></td>
                                <td style={{ ...dim, fontSize: 12 }}>{txt(row.rhythm)}</td>
                                <td style={mono}>{row.trial ? `${txt(trial.passes)}/${txt(trial.window)} · ${txt(trial.effects)} effet(s) · total ${txt(trial.total_effects)}/${txt(trial.total_passes)}` : '—'}{txt(trial.rest) ? <div style={{ ...dim, fontSize: 12 }}>{txt(trial.rest)}</div> : null}</td>
                                <td>
                                    <Btn size="sm" variant="secondary" disabled={busy !== ''}
                                        title={status === 'retire' ? 'Rétablir : le mécanisme reprend au prochain tour du travailleur, avec une fenêtre d’essai neuve' : 'Suspendre : le travailleur ne le lance plus jusqu’à ce que vous le rétablissiez'}
                                        onClick={() => { void flip(key, '', status === 'retire' ? 'reinstate' : 'retire'); }}>
                                        {status === 'retire' ? 'Rétablir' : 'Suspendre'}
                                    </Btn>
                                </td>
                            </tr>,
                            ...units.map((unit) => (
                                <tr key={`${key}:${txt(unit.unit)}`}>
                                    <td style={{ paddingLeft: 20 }}>{txt(unit.unit)}<div style={{ ...dim, fontSize: 12 }}>{txt(unit.reason)}</div></td>
                                    <td><span style={{ fontSize: 12 }}><Pill tone="warn" badge>retiré</Pill></span></td>
                                    <td />
                                    <td style={mono}>{txt(unit.passes)} passage(s)</td>
                                    <td>
                                        <Btn size="sm" disabled={busy !== ''} title="Rétablir cette unité avec une fenêtre d’essai neuve" onClick={() => { void flip(key, txt(unit.unit), 'reinstate'); }}>Rétablir</Btn>
                                    </td>
                                </tr>
                            )),
                        ];
                    })}
                </tbody>
            </table>
            {quiet.length ? (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                    <span style={dim}>{everything ? `dont ${quiet.length} adoptés qui tournent sur leur signal` : `${quiet.length} mécanismes adoptés tournent sur leur signal, sans décision à prendre`}</span>
                    <Btn size="sm" variant="secondary" onClick={() => setEverything((value) => !value)}>{everything ? 'Replier' : 'Tout afficher'}</Btn>
                </div>
            ) : null}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>Derniers changements</div>
                {changes.length ? changes.map((change, index) => (
                    <div key={index} style={{ display: 'flex', gap: 8, fontSize: 12 }}>
                        <span style={{ ...mono, width: 110 }}>{stamp(change.ts)}</span>
                        <span style={{ width: 70 }}>{txt(change.action) === 'reinstate' ? 'rétabli' : 'retiré'}</span>
                        <span style={{ width: 160 }}>{txt(change.key)}{txt(change.unit) ? ` · ${txt(change.unit)}` : ''}</span>
                        <span style={dim}>{txt(change.reason)}</span>
                    </div>
                )) : <div style={dim}>aucun retrait ni rétablissement : tous les mécanismes tournent comme le registre les déclare</div>}
            </div>
        </div>
    );
}

/** The canonical evaluation report, read as the five questions, the architecture and the grid. */
export function EvalPanel({ reload = 0 }: { reload?: number }) {
    const [evaluation, setEvaluation] = useState<Json | null>(null);
    // The grid is recomputed by an evaluation run, not by the page: the panel reads
    // /api/eval again on every refresh and every 30 s, otherwise it shows the cell of
    // the last page load (measured 2026-12-09: a complete cell had been published and
    // the screen still displayed the old partial grid).
    useEffect(() => {
        const read = () => { void getJson('/api/eval').then(setEvaluation).catch(() => setEvaluation({ ok: false })); };
        read();
        const timer = window.setInterval(read, 30000);
        return () => { window.clearInterval(timer); };
    }, [reload]);
    if (!evaluation) return <section style={card}><div style={dim}>chargement…</div></section>;
    if (evaluation.ok === false || evaluation.empty) {
        return <section style={card}><div style={dim}>aucun rapport d'évaluation (python -m launchers.bench.eval_runner run --family all)</div></section>;
    }
    const cell = asObj(evaluation.cell);
    const served = asObj(evaluation.served);
    const newerRuns = asArr<string>(served.newer_runs);
    const progress = asObj(evaluation.progress);
    const verdicts = asObj(progress.verdicts);
    const answers = asArr<Json>(evaluation.questions);
    const history = asArr<Json>(evaluation.history);
    const comparable = history.filter((entry) => entry.comparable === true);
    const readings = asObj(evaluation.readings);
    // What the cell lacks, and what the instrument table already knows about it: a missing
    // criterion read elsewhere shows its value and its report instead of a bare name.
    const lastByKey = new Map<string, Json>(
        asArr<Json>(asObj(evaluation.instruments).grid).map((row) => [txt(row.key), row]));
    const gapText = (key: string): string => {
        const row = lastByKey.get(key);
        const value = row ? num(row.value) : null;
        if (value === null) return `${key} : jamais mesuré`;
        const when = txt(row?.when).slice(0, 10);
        return `${key} ${fixed(value, 2)} hors cellule (${txt(row?.report)}${when ? `, ${when}` : ''})`;
    };
    const missingKeys = Object.values(asObj(asObj(evaluation.grid).families))
        .flatMap((raw) => asArr<string>(asObj(raw).missing));
    const nextCommand = missingKeys.length ? txt(lastByKey.get(missingKeys[0])?.unlock) : '';
    const seriesOfQuestion = (key: string, current: number | null): number[] => {
        const past = comparable.map((entry) => (key === 'materiel' ? num(asObj(entry.readings)[HARDWARE_SERIES]) : num(asObj(entry.values)[key])));
        return [...past, current].filter((value): value is number => value !== null);
    };
    const historyValue = (entry: Json, key: string): string => {
        if (key === 'materiel') {
            const seconds = num(asObj(entry.readings)[HARDWARE_SERIES]);
            return seconds === null ? '·' : `${fixed(seconds, 1)} s`;
        }
        const value = num(asObj(entry.values)[key]);
        return value === null ? '·' : `${Math.round(value * 100)}`;
    };
    return (
        <>
            <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13, alignItems: 'baseline' }}>
                    <strong>Évaluation de l'agent complet</strong>
                    <span style={{ opacity: 0.7 }}>{txt(evaluation.when)}</span>
                    <span style={{ opacity: 0.7 }}>suite {txt(evaluation.suite_version)}</span>
                    <span style={{ opacity: 0.7 }}>mode {txt(cell.mode)} · moteur {txt(cell.engine)} · {txt(cell.model)} · graine {txt(cell.seed)}</span>
                    {newerRuns.length ? (
                        <span style={{ ...dim, fontSize: 12 }} title={newerRuns.join(', ')}>
                            {served.complete === false ? 'passage partiel' : 'dernière cellule'} ; {newerRuns.length} passage(s) partiel(s) plus récent(s) dans « Tous les rapports »
                        </span>
                    ) : null}
                    {served.other_model === true ? (
                        <span style={{ fontSize: 12, color: 'var(--st-warn-text)' }} title="aucun rapport du modèle servi : la grille affichée vient d'un autre modèle">
                            modèle servi {txt(served.model_served)} : aucun rapport, grille d'un autre modèle
                        </span>
                    ) : null}
                    <span style={{ flex: 1 }} />
                    <span style={{ ...dim, fontSize: 12 }} title="dernière cellule de même mode, moteur, modèle, machine, graine et suite">
                        contre {txt(progress.against) || 'aucune cellule comparable'}
                    </span>
                </div>
                <EvalArchitecture layers={asArr<Json>(evaluation.layers)} nodes={asObj(evaluation.nodes)} />
            </section>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 10 }}>
                {answers.map((answer) => (
                    <QuestionCard
                        key={txt(answer.key)}
                        answer={answer}
                        verdict={asObj(verdicts[txt(answer.key)])}
                        series={seriesOfQuestion(txt(answer.key), txt(answer.key) === 'materiel' ? num(readings[HARDWARE_SERIES]) : num(answer.value))}
                    />
                ))}
            </div>
            <section style={card}>
                <div style={{ ...dim, marginBottom: 6 }}>Grille sur 1000 points et indices composites (docs/EVALUATION.md 3.6 à 3.8) : {frText(txt(evaluation.verdict))}</div>
                {asObj(evaluation.grid).complete === true ? null : (
                    <div style={{ ...dim, marginBottom: 6, fontSize: 12 }}>
                        pour compléter la cellule : eval_runner run {nextCommand || '--family all'} (chaque famille nomme ci-dessous les instruments qui lui manquent)
                    </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                    {Object.entries(asObj(asObj(evaluation.grid).families)).map(([family, raw]) => {
                        const entry = asObj(raw);
                        const points = num(entry.points) ?? 0;
                        const possible = num(entry.possible) ?? 0;
                        const inPlay = num(entry.in_play) ?? 0;
                        const adaptations = asArr<string>(entry.adaptations);
                        return (
                            <div key={family} style={{ fontSize: 12, borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 4 }} title={asArr<string>(entry.missing).join(', ')}>
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <strong style={mono}>{family}</strong>
                                    <span style={{ flex: 1 }} />
                                    <span style={mono}>{fixed(points, 0)} / {possible}</span>
                                </div>
                                <MiniBar value={points} maximum={possible} tone="#6c8" />
                                <div style={{ opacity: 0.6, marginTop: 2 }}>{inPlay} pts en jeu · {entry.complete === true ? 'complète' : 'partielle'}{adaptations.length ? ` · adaptation locale : ${adaptations.join(', ')}` : ''}</div>
                                {asArr<string>(entry.missing).length ? (
                                    <div style={{ opacity: 0.5, marginTop: 2 }} title="valeur déjà mesurée ailleurs (non additionnable) ; la commande indiquée la mesure dans cette cellule">
                                        manque : {asArr<string>(entry.missing).map(gapText).join(' · ')}
                                    </div>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, marginTop: 8 }}>
                    {Object.entries(asObj(evaluation.indices)).map(([name, raw]) => {
                        const entry = asObj(raw);
                        const complete = entry.complete === true;
                        return (
                            <span key={name} style={{ ...mono, opacity: complete ? 1 : 0.65 }} title={asArr<string>(entry.missing).join(', ')}>
                                {frText(name)} {complete ? fixed(num(entry.value), 2) : `refusé (${asArr<string>(entry.missing).join(', ')})`}
                            </span>
                        );
                    })}
                </div>
            </section>
            <InstrumentTable view={asObj(evaluation.instruments)} cellRun={txt(evaluation.id)} servedModel={txt(served.model_served)} />
            {history.length ? (
                <Section id="eval-history" title="Suivi longitudinal"
                    sub={`${history.length} autres rapports, ${comparable.length} comparables à cette cellule`}
                    defaultOpen={false}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                            <tr style={{ textAlign: 'left', opacity: 0.6 }}>
                                <th style={{ fontWeight: 500 }}>cellule</th>
                                <th style={{ fontWeight: 500 }}>modèle</th>
                                <th style={{ fontWeight: 500 }}>suite</th>
                                <th style={{ fontWeight: 500 }}>familles</th>
                                {answers.map((answer) => <th key={txt(answer.key)} style={{ fontWeight: 500, textAlign: 'right' }}>{txt(answer.key)}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {[...history].reverse().map((entry) => (
                                <tr key={txt(entry.report)} style={{ opacity: entry.comparable === true ? 1 : 0.5, borderTop: '1px solid rgba(255,255,255,0.05)' }} title={entry.comparable === true ? 'même cellule' : 'autre cellule : lecture seulement, aucune comparaison'}>
                                    <td style={mono}>{txt(entry.when)}</td>
                                    <td style={{ ...mono, whiteSpace: 'nowrap' }} title={txt(entry.model)}>{shortModel(txt(entry.model))}</td>
                                    <td style={mono}>{txt(entry.suite_version)}</td>
                                    <td style={{ ...mono, opacity: 0.7 }} title={txt(entry.families)}>{truncate(txt(entry.families), 28)}</td>
                                    {answers.map((answer) => <td key={txt(answer.key)} style={{ ...mono, textAlign: 'right' }}>{historyValue(entry, txt(answer.key))}</td>)}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Section>
            ) : null}
        </>
    );
}

/** The bench reports on disk, newest first; the evaluation, read as the five questions, at the top. */
export function BenchView({ view, reload = 0 }: { view: Json | null; reload?: number }) {
    const [filter, setFilter] = useState('');
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>passerelle indisponible</div>;
    const reports = asArr<Json>(view.reports);
    const family = (name: string): string => name.replace(/-\d{8}.*$/, '');
    const latest = new Map<string, Json>();
    for (const report of reports) {
        const key = family(txt(report.name));
        if (!latest.has(key) && report.kind !== 'suite') latest.set(key, report);
    }
    const wanted = filter.trim().toLowerCase();
    const shown = wanted ? reports.filter((report) => `${txt(report.name)} ${txt(report.summary)}`.toLowerCase().includes(wanted)) : reports;
    const dashboard = asObj(view.dashboard);
    const gate = asObj(view.gate);
    const gateFamilies = asObj(gate.families) as Record<string, Json>;
    const latestSnapshot = asObj(dashboard.latest_snapshot);
    const when = (report: Json): string => (report.mtime ? new Date(Number(report.mtime) * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
    const problems = (report: Json): string => asArr<string>(report.problems).slice(0, 4).join(' ; ');
    const schemaBadge = (report: Json): ReactNode => {
        if (txt(report.schema) !== 'report-v1') return null;
        const valid = report.valid === true;
        const count = asArr<string>(report.problems).length;
        return <Pill tone={valid ? 'ok' : 'danger'} badge>{valid ? 'report-v1 valide' : `report-v1 invalide (${count})`}</Pill>;
    };
    const probe = (report: Json): string => [txt(report.path), problems(report)].filter(Boolean).join('\n');
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <EvalPanel reload={reload} />
            <Section id="bench-dashboard" title="Tableau de bord des mesures"
                sub="rapports valides, snapshot date, porte jamais pire que Strata seul" defaultOpen>
                <MetricGrid min={160}>
                    <Metric label="Rapports" value={txt(dashboard.reports ?? view.count ?? reports.length)} sub="sur disque" />
                    <Metric label="report-v1 valides" value={txt(dashboard.report_v1_valid ?? 0)}
                        sub={`${txt(dashboard.report_v1_invalid ?? 0)} invalide(s) sur ${txt(dashboard.report_v1_total ?? 0)}`} />
                    <Metric label="Snapshots" value={txt(dashboard.snapshots ?? 0)}
                        sub={latestSnapshot.name ? `${txt(latestSnapshot.name)} · ${txt(latestSnapshot.when) || '—'}` : 'aucun snapshot date'} />
                    <Metric label="Porte A/B" value={gate.ok === true ? 'OK' : 'KO'}
                        sub={gate.source ? `${txt(gate.source)} · ${txt(gate.when) || '—'}` : 'aucun passage'} />
                </MetricGrid>
                {latestSnapshot.summary ? <div style={{ ...dim, marginTop: 8 }}>Dernier snapshot : {txt(latestSnapshot.summary)}</div> : null}
                <div style={{ marginTop: 10 }}>
                    <div style={{ ...dim, marginBottom: 4 }}>Jamais pire que Strata seul, par famille (justesse et durée) :</div>
                    {Object.keys(gateFamilies).length ? (
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                            <thead>
                                <tr style={{ textAlign: 'left', opacity: 0.7 }}>
                                    <th>famille</th><th>Cereb</th><th>Strata seul</th><th>n</th>
                                    <th>écart durée</th><th>IC 95 %</th><th>justesse</th><th>durée</th>
                                </tr>
                            </thead>
                            <tbody>
                                {Object.entries(gateFamilies).map(([family, raw]) => {
                                    const entry = asObj(raw);
                                    const delta = num(entry.duration_delta_s);
                                    const ci = asArr<number>(entry.duration_ci95);
                                    const ciText = ci.length >= 2 ? `[${fixed(ci[0], 2)} ; ${fixed(ci[1], 2)}]` : '—';
                                    return (
                                        <tr key={family} style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                                            <td style={mono}>{family}</td>
                                            <td>{txt(entry.cereb_passed ?? '—')}</td>
                                            <td>{txt(entry.strata_passed ?? '—')}</td>
                                            <td>{txt(entry.n ?? '—')}</td>
                                            <td>{delta === null ? '—' : `${delta >= 0 ? '+' : ''}${fixed(delta, 2)} s`}</td>
                                            <td style={mono}>{ciText}</td>
                                            <td><Pill tone={entry.passed_ok === true ? 'ok' : 'danger'} badge>{entry.passed_ok === true ? 'ok' : 'KO'}</Pill></td>
                                            <td><Pill tone={entry.duration_ok === true ? 'ok' : 'danger'} badge>{entry.duration_ok === true ? 'ok' : 'KO'}</Pill></td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    ) : <div style={dim}>aucune famille mesurée</div>}
                </div>
            </Section>
            <Section id="bench-latest" title="Dernier résultat par banc"
                sub={`${latest.size} familles, ${txt(view.count)} rapports sur disque`} defaultOpen>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 6 }}>
                    {[...latest.entries()].slice(0, 24).map(([key, report]) => (
                        <div key={key} style={{ fontSize: 12, padding: '4px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }} title={probe(report)}>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <strong style={mono}>{key}</strong>
                                {schemaBadge(report)}
                                <span style={{ flex: 1 }} />
                                <span style={{ opacity: 0.6 }}>{when(report)}</span>
                            </div>
                            <div style={{ ...mono, opacity: 0.8 }}>{truncate(txt(report.summary) || '(rapport sans résumé)', 260)}</div>
                            {report.valid === false ? <div style={{ color: 'var(--st-danger-text)', fontSize: 12 }}>{truncate(problems(report), 200)}</div> : null}
                        </div>
                    ))}
                </div>
            </Section>
            <Section id="bench-all" title="Tous les rapports" sub="du plus récent au plus ancien" defaultOpen={false}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ ...dim, flex: 1 }}>Tous les rapports, du plus récent au plus ancien</span>
                    <input className="st-input" style={{ width: 220 }} value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="filtrer (nom ou résumé)" aria-label="filtrer les rapports" />
                </div>
                <div style={{ maxHeight: '48vh', overflowY: 'auto' }}>
                    {shown.map((report, index) => (
                        <div key={`${txt(report.name)}-${index}`} style={{ display: 'grid', gridTemplateColumns: '120px 230px 96px 1fr', gap: 8, fontSize: 12, padding: '3px 0', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.06)' }} title={probe(report)}>
                            <span style={{ ...mono, opacity: 0.65 }}>{when(report)}</span>
                            <span style={mono}>{truncate(txt(report.name), 34)}</span>
                            <span>{schemaBadge(report)}</span>
                            <span style={{ ...mono, opacity: 0.8 }}>{truncate(txt(report.summary), 220)}</span>
                        </div>
                    ))}
                    {!shown.length ? <div style={dim}>aucun rapport</div> : null}
                </div>
            </Section>
        </div>
    );
}

/** The worker's IDLE cycle, plan and latest episodes (`/api/idle`): complements the live activity stream. */
export function IdleState({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>passerelle indisponible</div>;
    const live = asObj(view.live);
    const current = asObj(view.current);
    const thoughts = asArr<Json>(view.thoughts);
    const plan = asObj(live.plan);
    const age = num(live.last_cycle_age_s);
    const nextIn = num(live.next_in_s);
    const cycle = num(live.cycle_every_s);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
                <Pill tone={live.busy ? 'warn' : 'ok'} badge>{live.busy ? 'appel en cours' : 'au repos'}</Pill>
                <span style={dim}>dernier cycle {age === null ? '—' : spanText(age)}{nextIn !== null ? ` · prochain dans ${spanText(nextIn)}` : ''}{cycle !== null ? ` · cadence ${spanText(cycle)}` : ''}</span>
                {Object.keys(plan).length ? <span style={{ ...mono, fontSize: 12 }}>plan {txt(plan.next ?? 0)}/{txt(plan.total ?? 0)}</span> : null}
            </div>
            {Object.keys(current).length ? (
                <div style={{ fontSize: 12 }}>
                    <strong>{txt(current.label) || txt(current.action) || 'cycle courant'}</strong>
                    {current.goal ? <span style={{ ...dim, fontSize: 12 }}> · {frText(txt(current.goal_title) || txt(current.goal))}</span> : null}
                    {current.reason ? <div style={{ ...dim, fontSize: 12 }}>{frText(txt(current.reason))}</div> : null}
                </div>
            ) : null}
            {thoughts.length ? (
                <div style={{ maxHeight: '30vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {thoughts.slice(0, 8).map((row, index) => (
                        <div key={index} style={{ fontSize: 12, borderTop: index ? '1px solid var(--st-line-soft)' : undefined, paddingTop: index ? 3 : 0 }}>
                            <span style={{ ...mono, opacity: 0.55 }}>{timeOfDay(row.ts)}</span>{' '}
                            <strong>{txt(row.label) || txt(row.action) || txt(row.kind) || 'épisode'}</strong>{' '}
                            <span style={{ opacity: 0.85 }}>{truncate(frText(txt(row.goal_title || row.reason || row.text || row.effect || '')), 220)}</span>
                            {row.outcome ? <span style={{ ...dim, fontSize: 12 }}> · {frText(txt(row.outcome))}</span> : null}
                        </div>
                    ))}
                </div>
            ) : <div style={dim}>aucune pensée ou épisode enregistré</div>}
        </div>
    );
}

/** Gate approvals ("always allow", Manual mode only): read and withdraw, never grant. */
export function GateApprovals({ view, busy, onRevoke }: { view: Json | null; busy: boolean; onRevoke: (tool: string) => void }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) return <div style={dim}>passerelle indisponible</div>;
    const servers = Object.entries(asObj(view.tools))
        .map(([server, raw]) => [server, asArr<string>(raw)] as const)
        .filter(([, names]) => names.length > 0);
    if (!servers.length) {
        return <div style={dim}>aucune approbation permanente : la porte demande avant chaque outil sensible (mode Manuel).</div>;
    }
    const total = servers.reduce((sum, [, names]) => sum + names.length, 0);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ ...dim, fontSize: 12 }}>
                {total} outil(s) approuvé(s) « Toujours » · mode Manuel seulement ; Plan reste en lecture seule. Retirer une approbation ne l'accorde jamais.
            </div>
            {servers.map(([server, names]) => (
                <div key={server} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '3px 0', borderTop: '1px solid var(--st-line-soft)' }}>
                    <span style={{ ...mono, width: 110, opacity: 0.75 }}>{server}</span>
                    {names.map((name) => (
                        <span key={name} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Pill tone="info" badge>{name}</Pill>
                            <Btn size="sm" variant="ghost" disabled={busy} title={`Retirer l'approbation permanente de ${server}.${name}`} onClick={() => onRevoke(`${server}.${name}`)}>retirer</Btn>
                        </span>
                    ))}
                </div>
            ))}
        </div>
    );
}

/** Sûreté and the gate's permanent approvals rows; their Sections belong to CerebToday (patch 0067). */
function SafetyRow({ view, reload }: { view: Json | null; reload: () => void }) {
    const { busy, notice, act } = useAction(reload);
    return (
        <>
            <SafetyView view={view} busy={busy}
                onGrant={(body) => { void act('mandat', '/api/safety/mandate', body); }}
                onRevoke={(body) => { void act('révocation', '/api/safety/revoke', body); }}
                onDismiss={(body) => { void act('classement', '/api/safety/dismiss', body); }} />
            <Notice text={notice} />
        </>
    );
}

export function ApprovalsRow() {
    const [view, reload] = useRoute('/api/gate/approvals', 0);
    const { busy, notice, act } = useAction(reload);
    return (
        <>
            <GateApprovals view={view} busy={busy} onRevoke={(tool) => { void act(`retrait ${tool}`, '/api/gate/revoke', { tool }); }} />
            <Notice text={notice} />
        </>
    );
}

/**
 * Cereb > Aujourd'hui (patch 0067), administration door only: Sûreté (opened when a refusal waits
 * or a link names it) and the gate's permanent approvals. Only the safety count is read while
 * closed, to open Sûreté when a refusal waits (the sidebar badge reads it too).
 */
export function CerebSafetySections({ focus }: { focus?: string | null }) {
    const [safety, reloadSafety] = useRoute('/api/safety', 10000, getJsonRetry);
    const pending = asArr<Json>(safety?.pending).length;
    const loaded = safety !== null;
    // The link promised what waits, not the top of the view. Twice: the view above grows once it is read.
    useEffect(() => {
        if (focus !== 'safety' || !loaded) return undefined;
        const timers = [150, 900].map((ms) => window.setTimeout(() => document.getElementById('cereb-pending')?.scrollIntoView({ block: 'start' }), ms));
        return () => timers.forEach((timer) => window.clearTimeout(timer));
    }, [focus, loaded]);
    return (
        <>
            <Section id="safety" title="Sûreté" sub="les appels refusés par le moniteur, à lever ou classer ; les mandats en cours" defaultOpen={false} forceOpen={focus === 'safety' || pending > 0}>
                <SafetyRow view={safety} reload={reloadSafety} />
            </Section>
            <Section id="gate-approvals" title="Porte d'approbation" sub="les outils approuvés « Toujours » en mode Manuel ; retirer n'accorde jamais" defaultOpen={false}>
                <ApprovalsRow />
            </Section>
        </>
    );
}

function CatalogueRow() {
    const [view, reload] = useRoute('/api/tools', 30000);
    const { busy, notice, act } = useAction(reload);
    return (
        <>
            <div style={{ marginBottom: 8 }}>
                <ActionButton label="Resonder" tip="Relister les outils des serveurs déclarés (lecture seule)" busy={busy} onClick={() => { void act('outils', '/api/tools/refresh'); }} />
            </div>
            <Catalogue view={view} busy={busy}
                onDecide={(action, id) => { void act(action === 'activate' ? `activer ${id}` : `refuser ${id}`, `/api/tools/generated/${action}`, { id }); }} />
            <Notice text={notice} />
        </>
    );
}

function EngineRow() {
    const [monitor] = useRoute('/api/monitor', 5000, getHost);
    const [agent] = useRoute('/api/agent/status', 5000, getHost);
    const [nodes] = useRoute('/api/nodes', 30000);
    const [state] = useRoute('/api/state', 30000);
    const [versions] = useRoute('/api/versions', 60000);
    const chat = txt(asObj(state?.mode).chat);
    const gateway = asObj(asObj(versions).gateway);
    const reviewer = txt(gateway.reviewer);
    return (
        <div style={{ display: 'grid', gap: 12 }}>
            <MonitorLive view={monitor} agent={agent} />
            {chat ? <div style={dim}>Entrée de chat : {frText(chat).replace('->', '→')}</div> : null}
            {reviewer ? <div style={dim}>Relecteur : {reviewer}{gateway.grounding === true ? ' · garde d’ancrage active' : ''}</div> : null}
            <Nodes view={nodes} />
        </div>
    );
}

/** The state and versions the operator pastes into a report (was the Pile card's "Copier l'état"). */
function CerebCopyState() {
    const [busy, setBusy] = useState(false);
    const copy = async () => {
        setBusy(true);
        try {
            const [state, versions] = await Promise.all([getJson('/api/state'), getJson('/api/versions').catch(() => null)]);
            await copyText(JSON.stringify({ captured_at: new Date().toISOString(), versions, state }, null, 2), 'État Cereb', { toast: pushToast });
        } finally {
            setBusy(false);
        }
    };
    return <Btn size="sm" variant="secondary" icon="copy" disabled={busy} title="Copier l'état et les versions de la pile en JSON" onClick={() => void copy()}>Copier l'état</Btn>;
}

/** Monitor (patch 0067): the engine and the worker nodes moved from Settings > Cereb. */
export function CerebEngineSection() {
    return (
        <Section id="engine" title="Moteur et nœuds" sub="le moteur servi, l’entrée de chat et les machines de travail (Skylab)" defaultOpen={false} right={<CerebCopyState />}>
            <EngineRow />
        </Section>
    );
}

function IdleRow() {
    const [view, reload] = useRoute('/api/idle?take=12', 20000);
    const { busy, notice, act } = useAction(reload);
    return (
        <>
            <div style={{ marginBottom: 8 }}>
                <ActionButton label="Réveiller le travailleur" tip="Lancer un cycle IDLE maintenant (route /api/idle/cycle)" busy={busy} onClick={() => { void act('cycle', '/api/idle/cycle'); }} />
            </div>
            <IdleState view={view} />
            <Notice text={notice} />
        </>
    );
}

/** Tasks > Schedule (patch 0067), administration door only: the worker's IDLE cycle moved from Settings > Cereb. */
export function CerebWorkerSection() {
    return (
        <Section id="idle" title="Travailleur" sub="le cycle au repos, le plan en cours et les derniers épisodes ; réveiller un cycle" defaultOpen={false}>
            <IdleRow />
        </Section>
    );
}

/** The tool bandit, the adaptive settings, the workspace and the world model, and the indicator snapshot. */
function LearningRow() {
    const [state] = useRoute('/api/state', 30000);
    const [timeline] = useRoute('/api/timeline?take=60', 30000);
    const [indicators] = useRoute('/api/indicators', 60000, getJsonRetry);
    const [adaptive] = useRoute('/api/adaptive', 30000);
    const [workspace] = useRoute('/api/workspace?take=12', 20000);
    const [world] = useRoute('/api/world', 20000);
    const weights = asObj(asObj(asObj(state?.core).brain).weights);
    const arms = asArr<Json>(weights.arms);
    const total = arms.reduce((sum, arm) => sum + (Number(arm.pulls) || 0), 0);
    const reward = total ? arms.reduce((sum, arm) => sum + (Number(arm.reward_mean) || 0) * (Number(arm.pulls) || 0), 0) / total : null;
    const pulls = num(weights.pulls_total) ?? seriesOf(timeline, 'learning.pulls').at(-1) ?? null;
    const turnRate = indicatorValue(indicators, 'learning.journal.turn_success_rate');
    return (
        <div style={{ display: 'grid', gap: 12 }}>
            <Tile
                label="Poids d'outils appris (bandit)"
                value={fixed(reward, 2)}
                unit="récompense"
                tone="#a18cff"
                sub={`${txt(pulls)} tirages · ${arms.length} bras${turnRate !== null ? ` · outils réussis ${fixed(turnRate * 100, 0)} % dans les tours` : ''}`}
                title="Récompense moyenne pondérée par tirages ; taux d'appels d'outils réussis dans les tours de l'opérateur, épisodes IDLE du travailleur exclus"
                chart={<Spark data={seriesOf(timeline, 'learning.reward_mean')} height={26} tone="#a18cff" axisLabel="récompense moyenne par instantané" reference />}
            />
            <Adaptive view={adaptive} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 10 }}>
                <Ignitions view={workspace} />
                <World view={world} />
            </div>
            <Indicators view={indicators} />
        </div>
    );
}

function BenchRow() {
    const [view] = useRoute('/api/bench-history?limit=120', 0);
    return <BenchView view={view} />;
}

/**
 * The 8080 entry, the operator's remote access and the relatives' registry (`GET /api/people`),
 * (ROADMAP 94): counts and dates per person, never their memory. The operator opens or closes each instance here, on this
 * computer only; inviting or forgetting someone stays at the command line, where they see what is written (docs/ACCES-INVITES.md).
 */
const INSTANCE_TEXT: Record<string, [string, PillTone]> = {
    ok: ['ouverte', 'ok'], panne: ['en panne, relance en cours', 'danger'], arrete: ['arrêtée', 'warn'], fermee: ['fermée', 'warn'],
};
const STEP_TEXT: Record<string, string> = { ouverture: 'ouverture en cours…', fermeture: 'fermeture en cours…', echec: 'échec, voir ses journaux' };

export function PeopleRow() {
    const [view, reload] = useRoute('/api/people', 5000);
    const { busy, notice, act } = useAction(reload);
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.unreachable) return <div style={dim}>passerelle injoignable</div>;
    const door = asObj(view.door);
    const remote = asObj(view.remote);
    const people = asArr<Json>(view.people);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {door.open
                    ? <Pill tone="ok" dot>entrée ouverte · 127.0.0.1:{txt(door.port)}</Pill>
                    : <Pill tone="warn" dot>entrée fermée</Pill>}
                {door.open ? null : <span style={dim}>{txt(door.reason) || 'raison inconnue'}</span>}
                {remote.open
                    ? <Pill tone="ok" dot>accès distant de l'opérateur</Pill>
                    : <Pill tone="warn" dot>accès distant fermé</Pill>}
                {remote.open ? null : <span style={dim}>{txt(remote.reason) || 'raison inconnue'}</span>}
                <span style={dim}>{people.length} proche(s) inscrit(s), {people.filter((person) => person.instance !== 'fermee').length} admis</span>
            </div>
            {people.length ? (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {people.map((person) => {
                        const opened = person.instance !== 'fermee';
                        const step = txt(person.step);
                        const [label, tone] = INSTANCE_TEXT[txt(person.instance)] ?? ['inconnue', 'plain'];
                        const seen = num(person.last_seen) ? `dernière visite ${timeOfDay(person.last_seen)}` : 'jamais venu';
                        return (
                            <div key={txt(person.slug)} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                                    <div title={asArr<string>(person.emails).join(', ')}>{txt(person.name) || txt(person.slug)}</div>
                                    <div style={dim}>
                                        {[person.active ? '' : 'désactivé', `${num(person.turns) ?? 0} tour(s)`, seen, `${num(person.identity_keys) ?? 0} ligne(s) d’identité`].filter(Boolean).join(' · ')}
                                    </div>
                                </div>
                                {step ? <span style={dim}>{STEP_TEXT[step] ?? step}</span> : <Pill tone={tone} dot>{label}</Pill>}
                                <ActionButton label={opened ? 'fermer' : 'ouvrir'} busy={busy || (step !== '' && step !== 'echec')}
                                    tip={opened ? 'Couper son accès tout de suite ; sa mémoire est gardée' : 'Démarrer son instance (environ 20 s), puis le laisser entrer par l\'adresse publique'}
                                    onClick={() => act(opened ? 'fermeture demandée' : 'ouverture demandée', '/api/people/instance', { slug: txt(person.slug), open: !opened })} />
                            </div>
                        );
                    })}
                </div>
            ) : null}
            <Notice text={notice} />
            <div style={dim}>
                Inviter ou oublier un proche se fait en ligne de commande :
                <code style={{ ...mono, marginLeft: 4 }}>python -m launchers.guest.people add | invite | remove</code>
                {' '}(docs/ACCES-INVITES.md). Sa mémoire reste la sienne : rien d'elle ne s'affiche ici.
            </div>
        </div>
    );
}

function TurnsRow() {
    const [state] = useRoute('/api/state', 10000);
    return <TurnTable turns={asArr<Json>(state?.turns).slice(0, 30)} />;
}

/** Monitor (patch 0067): the served turns moved from Settings > Cereb. */
export function CerebTurnsSection() {
    return (
        <Section id="turns" title="Tours servis" sub="mémoire injectée, durée, jetons et avis, tour par tour" defaultOpen={false}>
            <TurnsRow />
        </Section>
    );
}

/** Cereb > Progrès (patch 0067), administration door only: the mechanisms moved from Settings > Cereb. */
export function CerebMechanismsSection() {
    return (
        <Section id="autonomie" title="Mécanismes" sub="ce que Cereb fait seul, ce que chaque mécanisme coûte et ce que le juge a tranché ; suspendre ou rétablir" defaultOpen={false}>
            <Autonomy />
        </Section>
    );
}

/** Cereb > Progrès (patch 0067), administration door only: the detailed learning view moved from Settings > Cereb. */
export function CerebLearningSection() {
    return (
        <Section id="learning-detail" title="Apprentissage détaillé" sub="poids d'outils, réglages adaptatifs, espace de travail, monde-modèle, indicateurs" defaultOpen={false}>
            <LearningRow />
        </Section>
    );
}

/** Cereb > Progrès (patch 0067), administration door only: the evaluation and bench reports moved from Settings > Cereb. */
export function CerebBenchesSection() {
    return (
        <Section id="benches" title="Bancs et évaluation" sub="la grille d'évaluation, les instruments et les derniers rapports de bancs" defaultOpen={false}>
            <BenchRow />
        </Section>
    );
}

/** Settings > Tools (patch 0067): the MCP tool catalogue moved from Settings > Cereb. */
export function CerebCatalogueSection() {
    return (
        <Section id="catalogue" title="Catalogue d'outils MCP" sub="les outils des serveurs déclarés et leurs appels réels ; activer ou refuser un outil proposé" defaultOpen={false}>
            <CatalogueRow />
        </Section>
    );
}

/** Serving (patch 0067): the entry, remote access and relatives moved from Settings > Cereb. */
export function CerebAccessSection() {
    return (
        <Section id="people" title="Accès" sub="l'entrée 8080, l'accès distant et les proches inscrits, chacun ouvert ou fermé ici ; aucune mémoire d'un proche n'est montrée" defaultOpen={false}>
            <PeopleRow />
        </Section>
    );
}
