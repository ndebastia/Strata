/**
 * Cereb (patch 0081): the stack as a manual service, commanded from the desktop window and the administration page (:8791) only.
 * The host answers 404 where it commands nothing; the page then draws nothing.
 */
import { useCallback, useEffect, useState } from 'react';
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

export function useService(): { state: ServiceState | null; now: number; reload: () => void } {
  const [state, setState] = useState<ServiceState | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [absent, setAbsent] = useState(() => isDaily());
  const [turn, setTurn] = useState(0);
  const every = pollMs(state);
  useEffect(() => {
    if (absent) return undefined;
    let alive = true;
    const read = async () => {
      if (document.visibilityState === 'hidden') return;
      try { const said = await api.get<ServiceState>('/api/service'); if (alive) { setState(said); setNow(Date.now() / 1000); } }
      catch (failure) { if (alive && (failure as { status?: number }).status === 404) setAbsent(true); }
    };
    void read();
    const timer = window.setInterval(() => { void read(); }, every);
    return () => { alive = false; window.clearInterval(timer); };
  }, [absent, every, turn]);
  const reload = useCallback(() => setTurn(n => n + 1), []);
  return { state: absent ? null : state, now, reload };
}

export const command = (verb: Verb, force = false): Promise<Answer> => api.post<Answer>('/api/service', { verb, force });
