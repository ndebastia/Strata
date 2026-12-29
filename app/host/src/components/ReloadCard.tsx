import { useEffect, useState } from 'react';
import { tr } from '../lib/i18n';
import { pageWasReplaced } from '../lib/page-version';
import { useStore } from '../lib/store';
import { Icon } from './ui';

/** The build this page runs: its entry script, whose name changes with its content. */
const entry = () => document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? '';

/**
 * Cereb: a page left open keeps the build it was loaded with, and said nothing of it: three versions later its title
 * still named the first (2026-12-29). Asked when the host answers again and when the person comes back to the page.
 */
export function ReloadCard({ collapsed }: { collapsed: boolean }) {
  const live = useStore((s) => s.connection) === 'live';
  const [replaced, setReplaced] = useState(false);
  useEffect(() => {
    if (!live || replaced) return undefined;
    const ask = () => {
      if (document.hidden) return;
      void fetch('/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((html) => {
        if (pageWasReplaced(entry(), html)) setReplaced(true);
      }).catch(() => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, [live, replaced]);
  if (!replaced) return null;
  const label = tr('New version: reload');
  return (
    <button type="button" className={collapsed ? 'navitem nav-update-btn nav-update-btn--rail' : 'navitem nav-update-btn'}
      title={label} aria-label={collapsed ? label : undefined} onClick={() => window.location.reload()}>
      <span className="nav-update-btn__icon" aria-hidden="true"><Icon name="refresh" size={collapsed ? 17 : 14} className="nav-update-btn__glyph"/></span>
      {collapsed ? null : <span className="nav-update-btn__label">{label}</span>}
    </button>
  );
}
