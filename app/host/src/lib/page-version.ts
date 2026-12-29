/** Whether the page served now runs another build than the open one; false when either side cannot be read (a sign-in page, a dev server). */
export function pageWasReplaced(own: string, html: string): boolean {
  const served = /<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"|<script[^>]*\bsrc="([^"]+)"[^>]*\btype="module"/.exec(html);
  const src = served?.[1] ?? served?.[2] ?? '';
  return own.includes('/assets/') && src.includes('/assets/') && src !== own;
}
