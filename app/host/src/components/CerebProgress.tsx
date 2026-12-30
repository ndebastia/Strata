import { Pill } from './cereb-ui';
import { Fragment, useEffect, useState } from 'react';
import { frText, Section, truncate } from './Cognition';
import { asArr, asObj, dim, fixed, getJson, type Json, mono, num, PROGRESSION_VERDICT, QUESTION_TEXT, questionHeadline, THIN_N, thinInstruments, txt, useRoute, VERDICT_TEXT, verdictPill, verdictText } from './CerebKit';
import { isDaily } from '../lib/cereb-remote';
import { pShown } from '../lib/cereb-stats';
import { CerebBenchesSection, CerebLearningSection, CerebMechanismsSection } from './CerebAdmin';

/** "2026-12-25 20:32:23", as the report writes it, in the words of the page. */
const measuredAt = (when: unknown): string => {
    const at = new Date(txt(when).replace(' ', 'T'));
    return Number.isNaN(at.getTime()) ? txt(when) || 'date inconnue' : at.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
};

/**
 * Cereb (patch 0004), view "Progrès": does Cereb improve? The five questions of the last
 * comparable cell and the progression bench are open; the strategy bank stays closed. On the
 * administration door (patch 0067) the mechanisms, the detailed learning view and the benches
 * follow, closed too. Usage stays identical on :8080 and from afar.
 */
export function CerebProgress() {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Section id="progress-verdicts" title="Cereb s'améliore-t-il ?" sub="la dernière évaluation complète, comparée à la précédente" defaultOpen>
                <EvalVerdicts />
            </Section>
            <Section id="progress-curve" title="Apprend-il de son expérience ?" sub="le Cereb qui apprend contre une copie figée, sur des tâches qu'aucun des deux n'a vues" defaultOpen>
                <CurveRow />
            </Section>
            <Section id="progress-strategies" title="Stratégies apprises" sub="des façons de faire retenues, jamais des réponses ; mises en service seulement si la mesure les confirme" defaultOpen={false}>
                <StrategiesRow />
            </Section>
            {isDaily() ? null : (
                <>
                    <CerebMechanismsSection />
                    <CerebLearningSection />
                    <CerebBenchesSection />
                </>
            )}
        </div>
    );
}

function CurveRow() {
    const [view] = useRoute('/api/progression', 0);
    return <ProgressionCurve view={view?.unreachable ? { ok: false, error: 'passerelle indisponible' } : view} />;
}

function StrategiesRow() {
    const [view] = useRoute('/api/strategies', 0);
    return <Strategies view={view?.unreachable ? { ok: false, error: 'passerelle indisponible' } : view} />;
}

/** The two arms of the progression bench (docs/PROGRESSION.md): the learner against the frozen copy. */
const PROGRESSION_ARMS: [string, string, string][] = [['apprenant', 'apprenant', '#54c99a'], ['gele', 'copie figée', '#7d8698']];

/**
 * Reading of the last epoch, never a verdict: the slots where only one arm is right
 * (exact two-sided McNemar) and the accuracy per task family. Older reports lack
 * both fields and render nothing.
 */
function ProgressionDetail({ epoch }: { epoch: Json | undefined }) {
    const paired = asObj(epoch?.paired);
    const families = Object.entries(asObj(epoch?.by_family));
    const share = (pair: unknown): string => {
        const [right, total] = asArr<number>(pair);
        return total ? `${right}/${total}` : '—';
    };
    if (num(paired.mcnemar_p) === null && !families.length) return null;
    return (
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap', fontSize: 12 }}>
            {num(paired.mcnemar_p) !== null ? (
                <span title="Créneaux où un seul bras a raison (apprenant seul / gelé seul) et p du test de McNemar exact bilatéral : une lecture, la porte d'adoption reste la borne de Wilson">
                    {`${txt(paired.learner_only)} réussies par lui seul, ${txt(paired.frozen_only)} par la copie seule (${pShown(num(paired.mcnemar_p))})`}
                </span>
            ) : null}
            {families.length ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'auto auto auto', columnGap: 12, rowGap: 2 }}>
                    <span style={dim}>famille</span><span style={dim}>apprenant</span><span style={dim}>copie figée</span>
                    {families.filter(([, arms]) => Object.values(asObj(arms)).some((pair) => asArr<number>(pair)[1])).map(([family, arms]) => (
                        <Fragment key={family}>
                            <span>{frText(family)}</span>
                            <span>{share(asObj(arms).apprenant)}</span>
                            <span>{share(asObj(arms).gele)}</span>
                        </Fragment>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

/**
 * Held-out accuracy per epoch for both arms, the 95 % interval as a band. The verdict
 * is the bench's own (last epoch: the learner's lower bound above the frozen rate adopts);
 * a rollback is marked on its epoch, and any contamination is an alarm, never a footnote.
 */
function ProgressionCurve({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok !== true) {
        return <div style={dim}>{txt(view.error) || 'aucun passage de progression'} : le banc de progression écrit son premier rapport après un passage (docs/PROGRESSION.md).</div>;
    }
    const epochs = asArr<Json>(view.epochs);
    const width = 520, height = 150, padX = 28, padY = 12;
    const x = (index: number) => padX + (epochs.length > 1 ? (index / (epochs.length - 1)) * (width - 2 * padX) : (width - 2 * padX) / 2);
    const y = (rate: number) => padY + (1 - Math.max(0, Math.min(1, rate))) * (height - 2 * padY);
    const contaminated = epochs.filter((epoch) => (num(epoch.contamination) ?? 0) > 0);
    const last = epochs.at(-1);
    const verdict = txt(view.verdict);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {verdict ? (
                    <span title={isDaily()
                        ? "Lecture de ce seul passage (dernière époque). La décision revient au juge de progression, qui cumule les passages."
                        : "Lecture de ce seul passage (dernière époque). La décision revient au juge de progression, qui cumule les passages : section Mécanismes ci-dessous."}>
                        <Pill tone={PROGRESSION_VERDICT[verdict] ?? 'plain'} badge>{`ce passage : ${verdictText(verdict)}`}</Pill>
                    </span>
                ) : null}
                {contaminated.length ? <Pill tone="danger" dot>{`contamination : époque ${contaminated.map((epoch) => txt(epoch.epoch)).join(', ')}`}</Pill> : null}
                {PROGRESSION_ARMS.map(([key, label, tone]) => {
                    const arm = asObj(asObj(last?.arms)[key]);
                    return <span key={key} style={{ ...dim, fontSize: 12 }}><span style={{ color: tone }}>●</span> {label} {num(arm.rate) !== null ? `${Math.round((num(arm.rate) ?? 0) * 100)} % (${txt(arm.eval_correct)}/${txt(arm.eval_n)})` : '—'}</span>;
                })}
                <span style={{ flex: 1 }} />
                <span style={{ ...dim, fontSize: 12 }}>{txt(view.protocol)} · graine {txt(view.seed)} · ×{txt(view.repeat)} · {asArr<string>(view.families).map(frText).join(', ')}</span>
            </div>
            {epochs.length ? (
                <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="justesse d'évaluation par époque, apprenant et gelé" style={{ width: '100%', maxWidth: width, height: 'auto' }}>
                    {[0, 0.5, 1].map((tick) => (
                        <g key={tick}>
                            <line x1={padX} x2={width - padX} y1={y(tick)} y2={y(tick)} stroke="rgba(127,127,127,0.18)" />
                            <text x={4} y={y(tick) + 3} fontSize={9} fill="currentColor" opacity={0.5}>{`${tick * 100}%`}</text>
                        </g>
                    ))}
                    {epochs.map((epoch, index) => epoch.rollback ? (
                        <line key={`rb${index}`} x1={x(index)} x2={x(index)} y1={padY} y2={height - padY} stroke="#e8a94c" strokeDasharray="3 3"><title>{`retour arrière à l'époque ${txt(epoch.epoch)}`}</title></line>
                    ) : null)}
                    {PROGRESSION_ARMS.map(([key, label, tone]) => {
                        const points = epochs.map((epoch, index) => ({ index, arm: asObj(asObj(epoch.arms)[key]) })).filter((point) => num(point.arm.rate) !== null);
                        const band = points.filter((point) => asArr<number>(point.arm.ci95).length === 2);
                        const upper = band.map((point) => `${x(point.index)},${y(Number(asArr<number>(point.arm.ci95)[1]))}`);
                        const lower = band.map((point) => `${x(point.index)},${y(Number(asArr<number>(point.arm.ci95)[0]))}`).reverse();
                        return (
                            <g key={key}>
                                {band.length > 1 ? <polygon points={[...upper, ...lower].join(' ')} fill={tone} opacity={0.14} /> : null}
                                <polyline points={points.map((point) => `${x(point.index)},${y(num(point.arm.rate) ?? 0)}`).join(' ')} fill="none" stroke={tone} strokeWidth={2} />
                                {points.map((point) => (
                                    <circle key={point.index} cx={x(point.index)} cy={y(num(point.arm.rate) ?? 0)} r={3} fill={tone}>
                                        <title>{`${label}, époque ${txt(asObj(epochs[point.index]).epoch)} : ${Math.round((num(point.arm.rate) ?? 0) * 100)} % sur ${txt(point.arm.eval_n)}, IC95 ${asArr<number>(point.arm.ci95).map((v) => `${Math.round(v * 100)} %`).join('-') || '—'}, ${txt(point.arm.seconds_p50)} s et ${txt(point.arm.tokens_p50)} jetons médians, ${txt(point.arm.errors)} erreurs`}</title>
                                    </circle>
                                ))}
                            </g>
                        );
                    })}
                    {epochs.map((epoch, index) => <text key={`e${index}`} x={x(index)} y={height - 1} fontSize={9} textAnchor="middle" fill="currentColor" opacity={0.5}>{txt(epoch.epoch)}</text>)}
                </svg>
            ) : <div style={dim}>rapport sans époque</div>}
            <ProgressionDetail epoch={last} />
            <div style={{ ...dim, fontSize: 12 }}>rapport {txt(view.report)} · justesse sur une moitié jamais vue ; adopter = borne basse de l'apprenant au-dessus du gelé à la dernière époque</div>
        </div>
    );
}

/**
 * The five questions as one line each: the answer, its verdict against the last
 * comparable cell and the instruments behind it. The trend, the instruments and
 * the grid live in the Bancs et évaluation section below (administration door); this
 * strip only answers "does it improve?".
 */
function EvalVerdicts({ reload = 0 }: { reload?: number }) {
    const [evaluation, setEvaluation] = useState<Json | null>(null);
    useEffect(() => {
        const read = () => { void getJson('/api/eval').then(setEvaluation).catch(() => setEvaluation({ ok: false })); };
        read();
        const timer = window.setInterval(read, 60000);
        return () => { window.clearInterval(timer); };
    }, [reload]);
    if (!evaluation) return <div style={dim}>chargement…</div>;
    if (evaluation.ok === false || evaluation.empty) {
        return <div style={dim}>aucune évaluation complète encore : python -m launchers.bench.eval_runner run --family all</div>;
    }
    const cell = asObj(evaluation.cell);
    const verdicts = asObj(asObj(evaluation.progress).verdicts);
    const answers = asArr<Json>(evaluation.questions);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {answers.map((answer) => {
                const key = txt(answer.key);
                const verdictKey = txt(asObj(verdicts[key]).verdict) || 'non mesure';
                const thin = num(answer.value) !== null ? thinInstruments(answer) : [];
                return (
                    <div key={key} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12 }}>
                        <span style={{ flex: 1 }}>{QUESTION_TEXT[key] ?? txt(answer.question)}</span>
                        {thin.length ? (
                            <span style={{ fontSize: 12, color: 'var(--st-warn-text)' }} title={`moyenne non pondérée : ${thin.length} instrument(s) sur moins de ${THIN_N} items pèsent autant qu'un banc complet`}>indicatif</span>
                        ) : null}
                        <span style={mono}>{questionHeadline(answer)}</span>
                        <span style={{ fontSize: 12 }}><Pill tone={verdictPill(verdictKey)} badge>{VERDICT_TEXT[verdictKey] ?? verdictKey}</Pill></span>
                        <span style={{ ...dim, width: 56, textAlign: 'right' }}>{txt(answer.measured)}/{txt(answer.planned)}</span>
                    </div>
                );
            })}
            <div style={{ ...dim, fontSize: 12 }} title={txt(evaluation.verdict)}>
                Cereb {txt(cell.cereb_version) || '?'}, mesuré le {measuredAt(evaluation.when)}
                {' · '}{evaluation.publishable === true ? 'publiable' : 'non publiable (campagne incomplète ou arbre modifié)'}
                {isDaily() ? '' : ' · instruments et grille : section Bancs et évaluation ci-dessous'}
            </div>
        </div>
    );
}

/** The strategies the table shows. */
const SHOWN = 30;

/** The strategy bank (`/api/strategies`): what Cereb learned to do, never an answer. */
function Strategies({ view }: { view: Json | null }) {
    if (!view) return <div style={dim}>chargement…</div>;
    if (view.ok === false) {
        return <div style={dim}>banque éteinte : {txt(view.error) || 'CEREB_GATEWAY_LESSONS non activé'} : le juge de progression l'allume en cas d'adoption ; une stratégie ne contient jamais de réponse.</div>;
    }
    const entries = asArr<Json>(view.entries);
    if (!entries.length) return <div style={dim}>aucune stratégie enregistrée pour le moment.</div>;
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ ...dim, fontSize: 12 }}>{entries.length > SHOWN ? `les ${SHOWN} plus utiles sur ${entries.length}` : entries.length > 1 ? `${entries.length} stratégies, les plus utiles d'abord` : 'une stratégie'}</div>
            <table className="st-table">
                <thead><tr><th>utilité</th><th>texte</th><th>source</th><th className="num">usages</th><th>état</th></tr></thead>
                <tbody>
                    {entries.slice(0, SHOWN).map((entry, index) => (
                        <tr key={index} title={`aide ${txt(entry.helped)} · nui ${txt(entry.harmed)} · support ${txt(entry.support)}${asArr<string>(entry.tags).length ? ` · tags ${asArr<string>(entry.tags).join(', ')}` : ''}`}>
                            <td style={mono}>{fixed(num(entry.utility), 2)}</td>
                            <td title={txt(entry.text)}>{truncate(txt(entry.text), 160)}</td>
                            <td style={mono}>{txt(entry.source)} · {txt(entry.scope)}</td>
                            <td className="num" style={mono}>{txt(entry.uses)}</td>
                            <td>{entry.retired === true ? <Pill tone="warn" badge>retirée</Pill> : entry.validated === true ? <Pill tone="ok" badge>validée</Pill> : <Pill tone="plain" badge>en service</Pill>}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
