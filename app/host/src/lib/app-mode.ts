import { useEffect, useState } from 'react';
import { api } from './client';
import { isRemote } from './cereb-remote';

/** Which window shows the page: the app window ('window'), a browser tab ('browser'), or neither (a host nobody started: null). */
export interface AppMode {
  mode: 'window' | 'browser' | null;
  reason: string | null;
  canQuit: boolean;
  appUpdate: 'available' | 'unavailable';
  platform?: string;
  customChrome?: boolean;
}

declare global {
  interface Window { __strataWindow?: boolean }
}

/** The app window says so itself (patch 0077): a host it did not start serves browser tabs too and answers null for all of them. */
export function inThisWindow(mode: AppMode, isWindow = typeof window !== 'undefined' && window.__strataWindow === true): AppMode {
  return isWindow && mode.mode === null ? { ...mode, mode: 'window' } : mode;
}

const NONE: AppMode = { mode: null, reason: null, canQuit: false, appUpdate: 'unavailable', customChrome: false };
let loading: Promise<AppMode> | null = null;
let known: AppMode | null = null;
/** The answer if it has already arrived (a click handler that must act at once uses it), otherwise null. */
export const appModeKnown = (): AppMode | null => known;

/** Asked once per page load; an older host without the route (404) or a failed call means "not the app": nothing extra is shown. */
export function loadAppMode(): Promise<AppMode> {
  // Cereb patch 0163: from afar the page is never the app, and the door keeps this route closed.
  loading ??= (isRemote() ? Promise.resolve(NONE) : api.get<AppMode>('/api/app/mode').catch(() => NONE)).then(m => (known = inThisWindow(m)));
  return loading;
}

export function useAppMode(): AppMode {
  const [mode, setMode] = useState<AppMode>(NONE);
  useEffect(() => { let live = true; void loadAppMode().then(m => { if (live) setMode(m); }); return () => { live = false; }; }, []);
  return mode;
}
