import type { ChatMessage } from './types';

type Served = NonNullable<ChatMessage['cerebSettings']>;

const LEVELS: Record<string, string> = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High' };
const SETTERS: Record<Served['temperatureBy'], string | null> = { cereb: 'chosen by Cereb', appelant: 'asked by the app', moteur: null };

/**
 * Cereb patch 0157: the rows of "Response settings" for a reply served by Cereb's gateway, each value as the engine received it
 * and who set it. Words are catalog keys and the temperature stays a number: the dialog translates and formats.
 */
export function servedRows(served: Served): { label: string; value: string | number; note: string | null }[] {
  return [
    { label: 'Reasoning level', value: LEVELS[served.effort] ?? 'Engine default', note: served.short ? 'cut short by Cereb' : null },
    { label: 'Temperature', value: served.temperature ?? 'Engine default', note: served.temperature === null ? null : SETTERS[served.temperatureBy] },
  ];
}

/** The settings of the latest reply of a chat that carries some: a reply still streaming has none yet. */
export function lastServed(messages: Pick<ChatMessage, 'cerebSettings'>[] | undefined): Served | null {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i--) {
    const served = messages![i].cerebSettings;
    if (served) return served;
  }
  return null;
}
