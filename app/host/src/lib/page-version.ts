/** Whether the page served now runs another build than the open one; false when either side cannot be read (a sign-in page, a dev server). */
export function pageWasReplaced(own: string, html: string): boolean {
  const served = /<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"|<script[^>]*\bsrc="([^"]+)"[^>]*\btype="module"/.exec(html);
  const src = served?.[1] ?? served?.[2] ?? '';
  return own.includes('/assets/') && src.includes('/assets/') && src !== own;
}

/** The build this page runs: its entry script, whose name changes with its content. */
export const entry = () => document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? '';

/** Whether another build is served than the one this page runs; false when the host does not answer. */
export const replaced = () => fetch('/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''))
  .then((html) => pageWasReplaced(entry(), html)).catch(() => false);

/**
 * An open page loads its screens one at a time: after another build, the piece it asks for is gone and the screen failed
 * (2026-12-29). The new page is loaded instead; a piece missing for any other reason stays an error.
 */
export function reloadWhenReplaced(): void {
  window.addEventListener('vite:preloadError', () => {
    void replaced().then((gone) => { if (gone) window.location.reload(); });
  });
}
