import { tr } from '../lib/i18n';
/** The approved three-bar mark and outlined wordmark, sized as artwork. */
import { useEffect, useState, type CSSProperties } from 'react';
import { useMedia } from '../lib/responsive';
import { useStore } from '../lib/store';
export function Brand({ variant, height, decorative = false, className = '', }: {
    variant: 'mark' | 'lockup';
    height: number;
    decorative?: boolean;
    className?: string;
}) {
    const preference = useStore(s => s.theme);
    const systemDark = useMedia('(prefers-color-scheme: dark)');
    const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
    const src = `/brand/strata-${variant}-${theme}.svg`;
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [src]);
    // Cereb patch 0055: the lockup reads "cereb" in the wordmark's face, beside Strata's mark.
    if (variant === 'lockup') {
        const ink = theme === 'dark' ? '#eef1f3' : '#221e1f', accent = theme === 'dark' ? '#34d399' : '#10b981';
        return <span className={`brand brand--lockup brand--cereb ${className}`} style={{ height, gap: height / 4 }} role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : 'Cereb'} aria-hidden={decorative || undefined}>
      <svg width={height} height={height} viewBox="0 0 48 48" aria-hidden="true"><rect x="11" y="9" width="26" height="7" rx="3.5" fill={ink}/><rect x="5" y="20.5" width="38" height="7" rx="3.5" fill={accent}/><rect x="11" y="32" width="26" height="7" rx="3.5" fill={ink}/></svg>
      <span className="brand__word" style={{ color: ink, fontFamily: '"GT Walsheim Pro", sans-serif', fontWeight: 700, fontSize: height * 44 / 48, lineHeight: 1 }}>cereb</span>
    </span>;
    }
    const width = variant === 'mark' ? height : height * 182 / 48;
    const style = { width, height } satisfies CSSProperties;
    return <span className={`brand brand--${variant} ${className}`} style={style} role={decorative ? undefined : 'img'} aria-label={tr(decorative ? undefined : 'Strata')} aria-hidden={decorative || undefined}>
    {tr(!failed ? <img className="brand__img" src={src} width={width} height={height} alt={tr("")} onError={() => setFailed(true)}/> : null)}
    <span className="brand__fallback" aria-hidden="true">{tr(variant === 'mark' ? 'S' : 'Strata')}</span>
  </span>;
}
