// Cereb patch 0116. A copy of a chat (Ask again, Edit, Branch from here) goes on from the Harness session of the chat it came from.
//
// The copy used to open an empty session that was told the last twelve messages, 1 500 characters each: what the tools had read was gone,
// and a book read in 23 parts could not be asked about after "Ask again" (2026-12-28). The Harness forks a session at an exact event, so all
// that is kept here is where each turn began.
import { resolve } from 'node:path';

const TURNS_KEPT = 200;

/** The event just before this turn's message entered the session, or null when `event` is not that message. */
export function boundaryOf(event, requestId) {
  const ours = event?.type === 'agent/inbox/spliced' && Array.isArray(event.data?.inserted) && event.data.inserted.some(m => m?.source?.rpcId === requestId);
  return ours && Number.isInteger(event.seq) && event.seq > 0 ? event.seq - 1 : null;
}

/** The session's record with the place where a turn began; the oldest ones leave first. */
export function withBoundary(known, requestId, seq) {
  return { ...known, before: Object.fromEntries([...Object.entries(known.before ?? {}).filter(([id]) => id !== requestId), [requestId, seq]].slice(-TURNS_KEPT)) };
}

/** A copy's origin as a page sends it, or null. */
export function readOrigin(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.chatId !== 'string' || !raw.chatId) return null;
  return { chatId: raw.chatId, before: typeof raw.before === 'string' && raw.before ? raw.before : null };
}

/**
 * What to ask the Harness for a copy: the session to fork, the last event to keep (absent: up to its last finished turn) and the turns the copy
 * inherits. Null when the original's session cannot be cut there: another folder (a session never changes folder), or a turn older than this patch.
 */
export function forkPlan(source, origin, cwd) {
  if (!source?.sessionId || !source.cwd || !cwd || resolve(source.cwd) !== resolve(cwd)) return null;
  const turns = Object.entries(source.before ?? {});
  if (!origin.before) return { request: { sessionId: source.sessionId }, before: Object.fromEntries(turns) };
  const atSeq = source.before?.[origin.before];
  if (!Number.isInteger(atSeq)) return null;
  return { request: { sessionId: source.sessionId, atSeq }, before: Object.fromEntries(turns.filter(([, seq]) => seq < atSeq)) };
}
