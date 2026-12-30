/**
 * Small host-owned schedules. No catch-up bursts. A task runs as the agent (a Harness session of its own) under the mode it was
 * given when it was created: `plan` (looks, changes nothing), `manual` (asks first: nobody is there to answer, so it stops at the
 * first thing that needs a yes and says what that was) or `bypass` (full access). The default is `plan`.
 */
import { randomUUID } from 'node:crypto';
import { lastLine } from './task-report.mjs';
import { awakeTimeout } from './util.mjs';
const frequencies = ['hourly', 'daily', 'weekdays', 'weekly', 'once'];
export const TASK_MODES = ['plan', 'manual', 'bypass', 'cereb'];
/** The time one run has in all. strata-hold.mjs offers a task no longer wait than fits into it. */
export const TASK_LIMIT_MS = 15 * 60_000;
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
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!title || title.length > 120) throw new Error('Use a task name of 1–120 characters.');
  if (!prompt || prompt.length > 12000) throw new Error('Use instructions of 1–12,000 characters.');
  if (!frequencies.includes(input.frequency)) throw new Error('Choose a supported schedule.');
  const at = input.at ?? (input.frequency === 'once' ? '00:00' : '');
  if (typeof at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error('Choose a valid time.');
  const weekday = typeof input.weekday === 'string' && /^[0-6]$/.test(input.weekday) ? Number(input.weekday) : input.weekday ?? 1;
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error('Choose a weekday.');
  // Cereb (patch 0144): 'local' is this computer's own zone, for a caller that knows the hour on the wall and not its name.
  const timeZone = input.timeZone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : input.timeZone ?? 'UTC';
  if (typeof timeZone !== 'string') throw new Error('Choose a valid time zone.');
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
  return { title, prompt, frequency: input.frequency, at, weekday, timeZone, mode, owner, goalId, folder, day, enabled: input.enabled === true, timeoutMs: normalizeTimeout(input.timeoutMs) };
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
  const parts = time => Object.fromEntries(format.formatToParts(time).map(v => [v.type, v.value]));
  const date = p => `${p.year}-${p.month}-${p.day}`;
  const clock = p => `${p.hour}:${p.minute}`;
  const previous = parts(after);
  // If the host restarts during a repeated hour, today's first scheduled
  // attempt may be in the past even though the wall clock says otherwise.
  const last = Date.parse(task.lastRunAt);
  const earlier = last <= after ? parts(last) : null;
  const pastToday = clock(previous) >= task.at || (earlier && date(earlier) === date(previous) && clock(earlier) >= task.at);
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  // Search real minutes, so DST gaps are skipped and offsets remain correct.
  // A weekly time in a spring-forward gap may be nearly two weeks away.
  const start = Math.floor(after / 60000) * 60000 + 60000;
  const minute = task.frequency === 'hourly' ? '00' : task.at.slice(3);
  for (let time = start; time < start + 15 * 86400000; time += 60000) {
    const p = parts(time);
    if (p.minute !== minute) continue;
    const past = pastToday && date(p) === date(previous);
    const day = task.frequency === 'weekly' ? p.weekday === days[task.weekday]
      : task.frequency !== 'weekdays' || !['Sat','Sun'].includes(p.weekday);
    if (task.frequency === 'hourly' || (!past && day && clock(p) === task.at)) return new Date(time).toISOString();
    // Skip the intervening minutes unless a fractional-hour transition
    // changes where the next candidate falls (e.g. Australia/Lord_Howe).
    if (parts(time + 3600000).minute === minute) time += 59 * 60000;
  }
  throw new Error('Could not calculate the next run.');
}
function emptyResult() {
  return {
    resultRunAt: null, finishedAt: null, output: '', demo: false, error: null, attention: null,
    lastLine: null, files: [], modelLabel: null, lastMode: null, ackedAt: null, stoppedCommands: [],
  };
}

function recordEvidence(task, result) {
  if (!result) return;
  task.resultRunAt = task.lastRunAt;
  task.files = Array.isArray(result.files) ? result.files.slice(0, 30) : [];
  task.stoppedCommands = Array.isArray(result.stoppedCommands) ? result.stoppedCommands.slice(0, 10).map(String) : [];
  // Only keep the runner's display name, never a path, URL or the current sidebar model.
  const model = typeof result.modelLabel === 'string' ? result.modelLabel.trim() : '';
  task.modelLabel = model && !/[\\/\r\n]/.test(model) ? model.slice(0, 160) : null;
  if (TASK_MODES.includes(result.mode)) task.lastMode = result.mode;
}

/** What the pages are told when a run has ended. */
const notice = ({ id, title, status, attention, error, stoppedCommands }) => ({ id, title, status, attention, error, stoppedCommands });

export function createTaskService({ read, write, run, notify = () => {}, now = Date.now, timeoutMs = TASK_LIMIT_MS, yieldTo = () => null }) {
  let records = read().map(t => ({
    ...t,
    // A restart gives us no finish time. A legacy running record may still
    // contain the preceding attempt's answer.
    ...(t.status === 'running' ? { ...emptyResult(), status: 'interrupted', lastMode: t.lastMode ?? null } : {}),
    nextRunAt: t.enabled && !t.archived ? nextRun(t, now()) : null,
  }));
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
    // Keep the creation receipt on the task itself so a lost response can be
    // retried after a host restart. A replay must never edit a newer schedule.
    const requestId = old ? undefined : input.createRequestId;
    if (requestId !== undefined) {
      if (typeof requestId !== 'string' || !/^[0-9a-f]{32}$/.test(requestId)) throw new Error('Invalid task request ID.');
      const saved = records.find(t => t.createRequestId === requestId);
      if (saved) {
        if (saved.archived !== (input.archived ?? false) || Object.keys(fields).some(key => saved[key] !== fields[key])) {
          throw Object.assign(new Error('This task changed. Check the latest details and try again.'), { code: 'task-changed' });
        }
        return saved;
      }
    }
    const task = { ...old, ...fields, id: old?.id ?? randomUUID(), createdAt: old?.createdAt ?? new Date(now()).toISOString(), status: old?.status ?? 'idle', archived: input.archived ?? old?.archived ?? false };
    if (requestId) task.createRequestId = requestId;
    // A user may still be reviewing an older prompt and permission in another window.
    task.version = (old?.version ?? 0) + 1;
    // "I have seen this": the board hides a finished or failed run the person dismissed. It is only a mark; the result stays in the task.
    if ('ackedAt' in input) task.ackedAt = input.ackedAt ? String(input.ackedAt) : null;
    task.nextRunAt = task.enabled && !task.archived ? nextRun(task, now()) : null;
    const next = old ? records.map(t => t.id === id ? task : t) : [...records, task];
    write(next);
    records = next;
    return task;
  }
  async function execute(id) {
    const t = find(id); if (t.status === 'running') return;
    if (t.archived) throw new Error('Restore this task first.');
    const started = now();
    Object.assign(t, emptyResult(), { deferredAt: null, deferReason: null,
      status: 'running', lastRunAt: new Date(started).toISOString(), lastMode: t.mode ?? 'plan',
      nextRunAt: t.enabled ? nextRun(t, started) : null,
    });
    const controller = new AbortController();
    controllers.set(id, controller);
    save();
    const endTimeout = awakeTimeout(() => controller.abort('timeout'), Number(t.timeoutMs) > 0 ? Number(t.timeoutMs) : timeoutMs);   // a task may carry its own limit
    try {
      const result = await run(t, controller.signal);
      recordEvidence(t, result);
      controller.signal.throwIfAborted();
      t.output = result.text.slice(0, 100000);
      t.demo = !!result.demo;
      t.attention = result.attention ?? null;
      t.lastLine = lastLine(t.output);
      t.status = 'done';
    } catch (e) {
      recordEvidence(t, e?.taskEvidence);
      const kept = String(e?.taskEvidence?.text ?? '').trim();
      if (kept) { t.output = kept.slice(0, 100000); t.lastLine = lastLine(t.output); }
      const why = preempted.get(id);
      if (why) {   // Cereb (patch 0029): it gave way to the person, and runs again later
        t.status = 'deferred'; t.deferredAt = new Date(now()).toISOString(); t.deferReason = why; t.error = null;
      } else if (controller.signal.reason === 'timeout') {
        t.status = 'error';
        t.error = 'The task reached its time limit.';
      } else if (controller.signal.reason === 'closed') {
        t.status = 'interrupted';
        t.error = 'Strata closed before the run finished.';
      } else if (controller.signal.aborted) {
        t.status = 'cancelled';
        t.error = 'Run stopped.';
      } else {
        t.status = e?.code === 'INTERRUPTED' ? 'interrupted' : 'error';
        t.error = String(e?.message ?? e);
      }
    } finally {
      preempted.delete(id);
      if (t.frequency === 'once') t.nextRunAt = t.enabled && !t.archived ? nextRun(t, now()) : null;
      t.finishedAt = new Date(now()).toISOString();
      endTimeout();
      controllers.delete(id);
      save();
      try { notify(notice(t)); } catch { /* a notification is a courtesy */ }
    }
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
  /** One scheduled run at a time: tasks that are due together share one engine and would run each other into their time limit. */
  function tick() {
    const reason = waiting();
    let changed = false;
    if (reason) for (const t of records) if (t.owner === 'cereb' && t.status === 'running' && controllers.has(t.id) && !preempted.has(t.id)) { preempted.set(t.id, reason); controllers.get(t.id).abort(); }
    const due = [];
    for (const t of records) {
      if (!t.enabled || t.archived || t.status === 'running' || !t.nextRunAt || Date.parse(t.nextRunAt) > now()) continue;
      if (!reason || t.owner !== 'cereb') { due.push(t); continue; }
      if (t.status !== 'deferred' || t.deferReason !== reason) { t.status = 'deferred'; t.deferredAt = new Date(now()).toISOString(); t.deferReason = reason; changed = true; }
    }
    if (changed) save();
    if (controllers.size) return;
    due.sort((a, b) => Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt));
    if (due[0]) void execute(due[0].id);
  }
  return { list, put, remove, execute, tick, waiting, stop: id => controllers.get(id)?.abort(), close: () => controllers.forEach(c => c.abort('closed')) };
}
