/**
 * Cereb (patch 0030): what Cereb does by itself, as the Tasks page and its badge read it: the loop's agenda and the goals that ask the person.
 * One reading for every reader, every 12 s while one is shown, through the host's same-origin routes.
 */
import { useSyncExternalStore } from 'react';
import { api } from './client';
import { askingGoals, type HeldGoal } from './cereb-goals';
import { isRemote, operatorAfar } from './cereb-remote';

/** A periodic work of the worker (gateway /api/agenda). */
export interface BackgroundJob { action: string; label: string; last_run: number | null; last_when: string; due: boolean; due_in_s: number; blocked_by_window: boolean; window: string }
/** A study, a goal at its next try or a night run (gateway /api/agenda `planned`). `at` in seconds. */
export interface PlannedWork { kind: string; at: number; title: string; detail: string; goal: string; /** The name its Encourage and Discourage answer to; none for a night run. */ answers_to?: string }
interface Agenda { background: BackgroundJob[]; planned: PlannedWork[]; /** False while the gateway has not answered. */ known: boolean; ready: boolean; asking: HeldGoal[] }

let agenda: Agenda = { background: [], planned: [], known: false, ready: false, asking: [] };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Read again now, after an answer for one. A reading that failed keeps the last one: a slow answer emptied the page and called the gateway silent. */
export async function refreshAgenda(): Promise<void> {
  const [work, goals] = await Promise.all([
    api.get<{ rows: BackgroundJob[]; planned?: PlannedWork[] }>('/api/cereb/agenda').catch(() => null),
    api.get<{ goals: HeldGoal[] }>('/api/cereb/goals').catch(() => null),
  ]);
  agenda = {
    background: work?.rows ?? agenda.background, planned: work?.planned ?? agenda.planned,
    known: !!work || agenda.known, ready: true, asking: goals ? askingGoals(goals.goals) : agenda.asking,
  };
  listeners.forEach(tell => tell());
}
const poll = () => { if (document.visibilityState !== 'hidden') void refreshAgenda(); };
function subscribe(tell: () => void) {
  listeners.add(tell);
  if (listeners.size === 1 && !(isRemote() && !operatorAfar())) {   // from afar a relative reads none of it (the filter closes these routes)
    poll();
    timer = setInterval(poll, 12_000);
  }
  return () => { listeners.delete(tell); if (!listeners.size) clearInterval(timer); };
}
export const useAgenda = (): Agenda => useSyncExternalStore(subscribe, () => agenda, () => agenda);
