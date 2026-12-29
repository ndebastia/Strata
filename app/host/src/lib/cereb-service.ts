/**
 * Cereb (patch 0081): the stack as a manual service, commanded from the desktop window and the administration page (:8791) only.
 * The host answers 404 where it commands nothing; the page then draws nothing.
 */
import { useEffect, useState } from 'react';
import { api } from './client';
import { isDaily } from './cereb-remote';

export type Phase = 'marche' | 'demarrage' | 'arret' | 'veille' | 'partiel';
export type PartState = 'marche' | 'charge' | 'absent' | 'arrete';
export type Verb = 'demarrer' | 'veille' | 'redemarrer' | 'arreter';
export interface ServiceState { phase: Phase; parts: { name: string; label: string; state: PartState }[]; bench: string; since: number | null; autostart: boolean }
export interface Answer { ok: boolean; error?: string; bench?: string }

/** A cold start, measured on 2026-12-27: the page, the gateway and the memory in about 10 s, the engine's model in about 45 s. */
export const COLD_START_S = 45;
export const PHASE_TEXT: Record<Phase, string> = {
  marche: 'Cereb est en marche', demarrage: 'Cereb démarre', arret: 'Cereb s’arrête', veille: 'Cereb est arrêté', partiel: 'Cereb est incomplet',
};
export const PART_TEXT: Record<PartState, string> = { marche: 'en marche', charge: 'charge son modèle', absent: 'absent', arrete: 'arrêté' };
export const PART_LABEL: Record<string, string> = { moteur: 'Moteur', passerelle: 'Passerelle', memoire: 'Mémoire', travailleur: 'Travailleur' };

/** The line above the conversation: what is late and for how long, or that Cereb waits to be started. Nothing while all is well. */
export function serviceLine(state: ServiceState | null, nowS: number): string {
  if (!state || state.phase === 'marche') return '';
  const late = state.parts.filter(part => part.state !== 'marche').map(part => `${PART_LABEL[part.name] ?? part.label} ${PART_TEXT[part.state]}`).join(' · ');
  if (state.phase === 'demarrage') {
    const spent = state.since ? Math.max(0, Math.round(nowS - state.since)) : null;
    return `Cereb démarre${spent === null ? '' : ` depuis ${spent} s (environ ${COLD_START_S} s en tout)`} : ${late}`;
  }
  if (state.phase === 'veille') return 'Cereb est arrêté : la carte graphique et la mémoire sont libres.';
  return `${PHASE_TEXT[state.phase]} : ${late}`;
}

/** The commands offered in a phase, the first one being the expected next step. */
export function offered(phase: Phase): Verb[] {
  if (phase === 'veille') return ['demarrer', 'arreter'];
  if (phase === 'partiel') return ['demarrer', 'redemarrer', 'veille', 'arreter'];
  return ['veille', 'redemarrer', 'arreter'];
}

/** Read often while something changes, seldom otherwise. */
export const pollMs = (state: ServiceState | null): number => (state && ['demarrage', 'arret'].includes(state.phase) ? 2000 : 10000);

/**
 * One reading for the whole page. The line across the top and the card each read on their own clock: for some
 * seconds one said "arrêté" and offered to start what the other showed starting (2026-12-27).
 */
const drawn = new Set<() => void>();
let shared: ServiceState | null = null;
let readAt = 0;
let turn = 0;
let timer: number | undefined;
let nobody = false;

async function read(): Promise<void> {
  const mine = ++turn;
  window.clearTimeout(timer);
  if (document.visibilityState !== 'hidden') {
    try { const said = await api.get<ServiceState>('/api/service'); if (mine === turn) shared = said; }
    catch (failure) { if ((failure as { status?: number }).status === 404) { nobody = true; shared = null; } }
    // An older answer, overtaken by the reading a command asked for, draws nothing and plans nothing.
    if (mine !== turn) return;
    readAt = Date.now() / 1000;
    drawn.forEach(draw => draw());
  }
  if (drawn.size && !nobody) timer = window.setTimeout(() => { void read(); }, pollMs(shared));
}

const reload = (): void => { void read(); };
// A page left hidden kept its last words, a bench long over among them, until the next reading (patch 0133).
const seenAgain = (): void => { if (document.visibilityState !== 'hidden') reload(); };

export function useService(): { state: ServiceState | null; now: number; reload: () => void } {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (nobody || isDaily()) return undefined;
    const draw = () => redraw(n => n + 1);
    drawn.add(draw);
    if (drawn.size === 1) { void read(); document.addEventListener('visibilitychange', seenAgain); }
    return () => {
      drawn.delete(draw);
      if (!drawn.size) { window.clearTimeout(timer); document.removeEventListener('visibilitychange', seenAgain); }
    };
  }, []);
  return { state: shared, now: readAt, reload };
}

export const command = (verb: Verb, force = false): Promise<Answer> => api.post<Answer>('/api/service', { verb, force });
