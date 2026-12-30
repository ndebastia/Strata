/**
 * Small host-owned schedules. No catch-up bursts. A task runs as the agent (a Harness session of its own) under the mode it was
 * given when it was created: `plan` (looks, changes nothing), `manual` (asks first: nobody is there to answer, so it stops at the
 * first thing that needs a yes and says what that was) or `bypass` (full access). The default is `plan`.
 */
import { randomUUID } from 'node:crypto';
import { lastLine } from './task-report.mjs';
const frequencies = ['hourly', 'daily', 'weekdays', 'weekly', 'once'];
export const TASK_MODES = ['plan', 'manual', 'bypass', 'cereb'];
// Cereb (patch 0029): who a task belongs to. A cereb task runs in the `cereb` mode and yields to the person (createTaskService `yieldTo`).
export const TASK_OWNERS = ['person', 'cereb'];
const FINISHED = ['done', 'error', 'cancelled'];

// A task may carry its own wall-clock limit for one run (`timeoutMs`); null or absent means the service default applies.
const MAX_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000; // a practical ceiling for scheduled runs
function normalizeTimeout(input) {
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return null; // not set, zero or garbage -> the service default
  return Math.min(Math.round(n), MAX_TIMEOUT_MS);
}
export function validateTask(input) {
  const title = String(input.title ?? '').trim(), prompt = String(input.prompt ?? '').trim();
  if (!title || title.length > 120) throw new Error('Use a task name of 1–120 characters.');
  if (!prompt || prompt.length > 12000) throw new Error('Use instructions of 1–12,000 characters.');
  if (!frequencies.includes(input.frequency)) throw new Error('Choose a supported schedule.');
  const at = input.at ?? (input.frequency === 'once' ? '00:00' : '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error('Choose a valid time.');
  const weekday = Number(input.weekday ?? 1);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error('Choose a weekday.');
  // Cereb (patch 0144): 'local' is this computer's own zone, for a caller that knows the hour on the wall and not its name.
  const timeZone = input.timeZone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : String(input.timeZone ?? 'UTC');
  new Intl.DateTimeFormat('en', { timeZone }).format();
  const owner = input.owner ?? 'person';
  if (!TASK_OWNERS.includes(owner)) throw new Error('Choose who this task belongs to.');
  const mode = owner === 'cereb' ? 'cereb' : input.mode ?? 'plan';
  if (!TASK_MODES.includes(mode)) throw new Error('Choose what this task may do.');
  const goalId = input.goalId ? String(input.goalId).slice(0, 120) : null;
  const folder = input.folder ? String(input.folder).slice(0, 1000) : null;
  // Cereb (patch 0144): the day a one-shot task waits for (YYYY-MM-DD, in its time zone); without one it is due at once.
  const day = input.frequency === 'once' && input.day ? String(input.day) : null;
  if (day && !(/^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T12:00:00Z`).toISOString().startsWith(day))) throw new Error('Choose a valid day.');
  return { title, prompt, frequency: input.frequency, at, weekday, timeZone, mode, owner, goalId, folder, day, enabled: input.enabled !== false, timeoutMs: normalizeTimeout(input.timeoutMs) };
}
/** The moment a wall clock shows `at` on `day` in a time zone; an hour the clock skips is the first one after it. */
function onDay(day, at, timeZone) {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const shown = time => { const p = Object.fromEntries(format.formatToParts(time).map(v => [v.type, v.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const wanted = `${day}T${at}`, near = Date.parse(`${wanted}:00Z`);
  // Offsets lie between -12 and +14 hours: the first minute that shows the wanted time, or passes it.
  let low = near - 14 * 3600_000, high = near + 12 * 3600_000;
  while (high - low > 60_000) { const middle = low + Math.floor((high - low) / 120_000) * 60_000; if (shown(middle) >= wanted) high = middle; else low = middle; }
  return shown(low) >= wanted ? low : high;
}
export function nextRun(task, after = Date.now()) {
  // A one-shot task is due until it has run once (a preempted run is `deferred`, so it stays due).
  if (task.frequency === 'once') return FINISHED.includes(task.status) ? null : new Date(task.day ? Math.max(after, onDay(task.day, task.at, task.timeZone)) : after).toISOString();
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: task.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const previous = Object.fromEntries(format.formatToParts(after).map(v => [v.type, v.value]));
  const previousDate = `${previous.year}-${previous.month}-${previous.day}`;
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  // Search real minutes, so DST gaps are skipped and offsets remain correct.
  const start = Math.floor(after / 60000) * 60000 + 60000;
  for (let n = 0; n < 8 * 24 * 60; n++) {
    const time = start + n * 60000;
    const p = Object.fromEntries(format.formatToParts(time).map(v => [v.type, v.value]));
    const clock = `${p.hour}:${p.minute}`;
    // A daily run is once per calendar day, even when the clock repeats an hour.
    if (task.frequency !== 'hourly' && `${p.year}-${p.month}-${p.day}` === previousDate && `${previous.hour}:${previous.minute}` >= task.at) continue;
    if (task.frequency === 'hourly' ? p.minute !== '00' : clock !== task.at) continue;
    if (task.frequency === 'weekdays' && ['Sat','Sun'].includes(p.weekday)) continue;
    if (task.frequency === 'weekly' && p.weekday !== days[task.weekday]) continue;
    return new Date(time).toISOString();
  }
  throw new Error('Could not calculate the next run.');
}
export function createTaskService({ read, write, run, notify = () => {}, now = Date.now, timeoutMs = 15 * 60_000, yieldTo = () => null }) {
  let records = read().map(t => ({ ...t, status: t.status === 'running' ? 'interrupted' : t.status, nextRunAt: t.enabled && !t.archived ? nextRun(t, now()) : null }));
  const controllers = new Map();
  /** Cereb runs stopped because the person came back: id -> why. */
  const preempted = new Map();
  const save = () => write(records);
  if (records.length) save();
  const list = () => records;
  function find(id) { const t = records.find(t => t.id === id); if (!t) throw new Error('Task not found.'); return t; }
  function put(input, id) {
    const old = id ? find(id) : null;
    if (old?.status === 'running') throw new Error('Stop the current run before editing.');
    const fields = validateTask({ ...old, ...input });
    const task = { ...old, ...fields, id: old?.id ?? randomUUID(), createdAt: old?.createdAt ?? new Date(now()).toISOString(), status: old?.status ?? 'idle', archived: input.archived ?? old?.archived ?? false };
    // "I have seen this": the board hides a finished or failed run the person dismissed. It is only a mark; the result stays in the task.
    if ('ackedAt' in input) task.ackedAt = input.ackedAt ? String(input.ackedAt) : null;
    task.nextRunAt = task.enabled && !task.archived ? nextRun(task, now()) : null;
    records = old ? records.map(t => t.id === id ? task : t) : [...records, task]; save(); return task;
  }
  async function execute(id) {
    const t = find(id); if (t.status === 'running') return;
    if (t.archived) throw new Error('Restore this task first.');
    const controller = new AbortController(); controllers.set(id, controller);
    // A new run replaces the last one's problem (error and the note that something needed a yes) and its dismissal, so the board only ever shows the newest.
    t.status = 'running'; t.lastRunAt = new Date(now()).toISOString(); t.error = null; t.attention = null; t.ackedAt = null; t.lastLine = null; t.finishedAt = null; t.files = []; t.deferredAt = null; t.deferReason = null;
    t.nextRunAt = t.enabled ? nextRun(t, now()) : null; save();
    // A task may carry its own limit (t.timeoutMs); without one the service default applies.
    const runLimit = Number(t.timeoutMs) > 0 ? Number(t.timeoutMs) : timeoutMs;
    const timeout = setTimeout(() => controller.abort(), runLimit); timeout.unref?.();
    try { const result = await run(t, controller.signal); t.output = result.text.slice(0, 100000); t.demo = result.demo; t.attention = result.attention ?? null; t.lastLine = lastLine(result.text); t.files = Array.isArray(result.files) ? result.files.slice(0, 30) : []; t.status = 'done'; }
    catch (e) {
      const why = preempted.get(id);
      if (why) { t.status = 'deferred'; t.deferredAt = new Date(now()).toISOString(); t.deferReason = why; t.error = null; }
      else { t.status = controller.signal.aborted ? 'cancelled' : 'error'; t.error = controller.signal.aborted ? 'Run stopped.' : String(e.message ?? e); }
    }
    finally { preempted.delete(id); if (t.frequency === 'once') t.nextRunAt = t.enabled && !t.archived ? nextRun(t, now()) : null; t.finishedAt = new Date(now()).toISOString(); clearTimeout(timeout); controllers.delete(id); save(); try { notify(t); } catch { /* a notification is a courtesy */ } }
  }
  function remove(id) {
    const old = find(id);
    if (old.status === 'running') throw new Error('Stop the current run before editing.');
    records = records.filter(t => t.id !== id);
    save();
    return { removed: id };
  }
  /** Why a cereb task must wait now, or null: the person comes first (a task of theirs running here, the host's `yieldTo` for the rest). */
  function waiting() {
    if (records.some(t => t.status === 'running' && (t.owner ?? 'person') === 'person')) return 'person-task';
    try { return yieldTo() ?? null; } catch { return null; }
  }
  function tick() {
    const reason = waiting();
    let changed = false;
    for (const t of records) {
      if (reason && t.owner === 'cereb' && t.status === 'running' && controllers.has(t.id) && !preempted.has(t.id)) { preempted.set(t.id, reason); controllers.get(t.id).abort(); continue; }
      if (!t.enabled || t.archived || t.status === 'running' || !t.nextRunAt || Date.parse(t.nextRunAt) > now()) continue;
      if (reason && t.owner === 'cereb') {
        if (t.status !== 'deferred' || t.deferReason !== reason) { t.status = 'deferred'; t.deferredAt = new Date(now()).toISOString(); t.deferReason = reason; changed = true; }
        continue;
      }
      void execute(t.id);
    }
    if (changed) save();
  }
  return { list, put, remove, execute, tick, waiting, stop: id => controllers.get(id)?.abort(), close: () => controllers.forEach(c => c.abort()) };
}
