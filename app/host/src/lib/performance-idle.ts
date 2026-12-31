const TELLS_WHY = new Set(['Model unavailable', 'Server unavailable', 'Checking connection…']);

/**
 * Cereb patch 0157: the one sentence the Performance panel writes under its state before a chat has a reply. The state is already
 * the heading: an API model that is merely chosen was said twice and nothing else, so the panel looked empty.
 */
export function idleNote(status: string, { remote, ready, residency }: { remote: boolean; ready: boolean; residency: boolean }): string | null {
  if (residency) return status;
  if (ready) return 'Speed and timing will appear with the first reply.';
  if (!remote) return 'Load a model to start chatting.';
  return TELLS_WHY.has(status) ? null : 'Speed and timing will appear with the first reply.';
}
