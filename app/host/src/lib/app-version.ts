/**
 * The version the person sees as "Strata". It is the DESKTOP APP's version (0.2.3), not that of Strata Control, the tools the app runs
 * (0.1.45, the version of the Terminal). Showing Control's number as "Strata" made a tester report "Strata 0.1.45" for the 0.2.3 app.
 * Without a real app version (a source checkout reports 'dev') the other number is the best there is.
 */
export function appVersionLabel(app: string | null | undefined, control?: string | null): string | undefined {
  const real = (v: string | null | undefined) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'dev' ? v.trim() : undefined);
  // Cereb patch 0039: no answer from the app yet is not a source checkout; Control's number would show as the app's.
  if (typeof app !== 'string') return undefined;
  return real(app) ?? real(control) ?? (app.trim() ? app.trim() : undefined);
}

/** Display release badge with a leading `v` for numeric versions (e.g. `0.2.20` -> `v0.2.20`), leaving `dev` unchanged (#6602). */
export function releaseVersionBadge(version: string | null | undefined): string | undefined {
  const v = typeof version === 'string' ? version.trim() : '';
  if (!v) return undefined;
  return /^\d/.test(v) ? `v${v}` : v;
}

/** Build the window / tab title showing Strata's app and engine versions without cluttering the sidebar. */
export function formatWindowTitle(appVersion: string | null | undefined, engineVersion?: string | null): string {
  const app = releaseVersionBadge(appVersion);
  const engine = typeof engineVersion === 'string' && engineVersion.trim() && engineVersion.trim().toLowerCase() !== 'not installed' ? engineVersion.trim() : '';
  if (!app && !engine) return 'Cereb';
  return [app ? `Cereb ${app}` : 'Cereb', engine ? `Engine ${engine}` : ''].filter(Boolean).join(' · ');
}

/** Cereb (patch 0091): the engine a window names is the one that answers. A host that looks for it (`serving` present, null
until it answers) never lends the version of the engine it only has installed. */
export function namedEngine(serving: { engine?: string | null } | null | undefined, installed: string | undefined): string | undefined {
  return serving === undefined ? installed : serving?.engine ?? undefined;
}
