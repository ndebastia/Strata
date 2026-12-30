/** Small pieces of the shell that Strata no longer ships and Cereb's screens are drawn with: the pill, the measure and its line. */
import { useState, type ReactNode } from 'react';
import { tr } from '../lib/i18n';
import { cx } from '../lib/format';
import { Icon, type IconName } from './ui';

export function Pill({ children, tone = 'plain', dot, badge, className, }: {
    children: ReactNode;
    tone?: 'plain' | 'accent' | 'ok' | 'info' | 'warn' | 'danger';
    dot?: boolean;
    /** `badge` renders the 24px badge treatment instead of the 30px status pill. */
    badge?: boolean;
    className?: string;
}) {
    const toneClass = {
        plain: undefined,
        accent: badge ? 'st-badge--generating' : 'st-pill--accent',
        ok: badge ? 'st-badge--ok' : 'st-pill--ok',
        info: badge ? 'st-badge--reading' : 'st-pill--info',
        warn: badge ? 'st-badge--queued' : 'st-pill--warn',
        danger: badge ? 'st-badge--error' : 'st-pill--danger',
    }[tone];
    return (<span className={cx(badge ? 'st-badge' : 'st-pill', toneClass, className)}>
      {tr(dot && !badge ? <span className="st-pill__dot"/> : null)}
      {tr(children)}
    </span>);
}

export function Metric({ label, value, unit, sub, icon, spark, compact, children, }: {
    label: string;
    value: ReactNode;
    unit?: string;
    sub?: ReactNode;
    icon?: IconName;
    spark?: ReactNode;
    /** Text values read better a step down from the kit's 32px stat size. */
    compact?: boolean;
    children?: ReactNode;
}) {
    return (<section className="st-card">
      <div className="st-metric">
        <div className="st-metric__label">
          {tr(icon ? <Icon name={icon} size={18}/> : null)}
          {tr(label)}
        </div>
        <div className={cx('st-metric__value', compact && 'st-metric__value--text')}>
          {tr(value)}
          {tr(unit ? <span className="st-metric__unit">{tr(unit)}</span> : null)}
        </div>
        {tr(sub ? <div className="spec__sub">{tr(sub)}</div> : null)}
        {tr(children)}
        {tr(spark ? <div className="st-metric__spark">{tr(spark)}</div> : null)}
      </div>
    </section>);
}

export function MetricGrid({ children, min = 200 }: {
    children: ReactNode;
    min?: number;
}) {
    return (<div className="metricgrid" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>
      {tr(children)}
    </div>);
}

export function Spark({ data, height = 28, tone = 'var(--st-accent)', domain, axisLabel, unit, timestamps, reference = false, }: {
    data: number[];
    height?: number;
    tone?: string;
    /**
     * A shared vertical range, in the series' own units.
     *
     * Scaling each sparkline to its own min and max makes a flat 2 tok/s series
     * and a spiky 200 tok/s one draw the identical picture, which is the opposite
     * of what putting them side by side is for. Passing one domain for a group
     * makes their shapes comparable.
     */
    domain?: [
        number,
        number
    ];
    /** Spoken and hover description of the span, e.g. "last 60 seconds". */
    axisLabel?: string;
    /**
     * Names the value on hover, e.g. "tok/s". Without it the readout still
     * appears — a bare figure is more useful than nothing — but a number with no
     * unit on a chart that could be measuring anything is only half an answer.
     */
    unit?: string;
    /** Actual sample times; index spacing is used only for untimed miniatures. */
    timestamps?: number[];
    /** Match the live GitHub interface's 100×32 geometry and line weight. */
    reference?: boolean;
}) {
    const [hover, setHover] = useState<number | null>(null);
    const series = data.length > 1 ? data : [0, 0];
    const max = domain ? domain[1] : Math.max(...series);
    const min = domain ? domain[0] : Math.min(...series);
    const span = max - min || 1;
    const points = series.map((v, i) => {
        const timed = timestamps?.length === series.length && timestamps.at(-1)! > timestamps[0];
        const x = timed ? ((timestamps[i] - timestamps[0]) / (timestamps.at(-1)! - timestamps[0])) * 100 : (i / (series.length - 1)) * 100;
        const y = reference ? 30 - ((v - min) / span) * 26 : 25 - ((v - min) / span) * 22;
        return [x, y] as const;
    });
    const flat = max - min < 0.05;
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(reference ? 2 : 1)} ${(reference ? p[1] : flat ? 26 : p[1]).toFixed(reference ? 2 : 1)}`).join('');
    const bottom = reference ? 32 : 28;
    const area = `${line}L100 ${bottom}L0 ${bottom}Z`;
    /**
     * Which sample the pointer is nearest.
     *
     * The chart is stretched to its container (`preserveAspectRatio="none"`), so
     * the pointer's fraction of the width maps directly to an index — no need to
     * read the rendered geometry back.
     */
    const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (r.width === 0)
            return;
        const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        setHover(points.reduce((best, point, i) => Math.abs(point[0] / 100 - frac) < Math.abs(points[best][0] / 100 - frac) ? i : best, 0));
    };
    const shown = hover !== null ? series[hover] : null;
    const secondsAgo = hover !== null ? timestamps?.[hover] !== undefined ? Math.max(0, Math.round(((timestamps.at(-1) ?? 0) - timestamps[hover]) / 1000)) : series.length - 1 - hover : 0;
    return (<div className="spark" style={{ height }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} tabIndex={0} role="group" aria-label={tr("{0}. Use arrow keys to inspect samples.", [axisLabel ?? 'Chart'])} onFocus={() => setHover(series.length - 1)} onBlur={() => setHover(null)} onKeyDown={e => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key))
                return;
            e.preventDefault();
            setHover(current => e.key === 'Home' ? 0 : e.key === 'End' ? series.length - 1 : Math.max(0, Math.min(series.length - 1, (current ?? series.length - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
        }}>
      <svg viewBox={`0 0 100 ${bottom}`} preserveAspectRatio="none" style={{ width: '100%', height, color: tone }} role="img" aria-label={tr(axisLabel ?? `${series.length} samples`)}>
        {tr(flat && !reference ? null : <path d={area} fill="currentColor" opacity="0.12"/>)}
        <path d={line} fill="none" stroke="currentColor" strokeWidth={reference ? 1.6 : 1.5} strokeLinecap="round" strokeLinejoin="round" opacity={flat && !reference ? 0.35 : 1} vectorEffect="non-scaling-stroke"/>
        {tr(hover !== null && !flat ? (
        /* The marker uses the same 100×28 space as the line, so it lands on
           the sample rather than near it. */
        <line x1={points[hover][0]} x2={points[hover][0]} y1={2} y2={bottom} stroke="currentColor" strokeWidth={1} opacity={0.45} vectorEffect="non-scaling-stroke"/>) : null)}
      </svg>
      {tr(shown !== null ? (<span className="spark__readout num" role="status">
          {tr(Math.round(shown * 10) / 10)}
          {tr(unit ? ` ${unit}` : '')}
          <span className="spark__ago"> · {tr(secondsAgo === 0 ? 'now' : `${secondsAgo}s ago`)}</span>
        </span>) : null)}
    </div>);
}
