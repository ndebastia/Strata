// Cereb (patch 0029): Cereb's own tasks. A one-shot task, preemption by the person, and the write rule of the `cereb` mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTaskService, validateTask, nextRun } from '../server/tasks.mjs';
import { cerebDecision, cerebProjects, insideFolders } from '../server/agent/plugins/strata-gate.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
const service = ({ reason = () => null, run = async () => ({ text: 'ok' }) } = {}) =>
  createTaskService({ read: () => [], write: () => {}, run, yieldTo: () => reason() });
/** A run that lasts until `finish()` and fails when it is stopped, like the agent's. */
function heldRun() {
  const held = { runs: 0, finish: () => {} };
  held.run = (task, signal) => {
    held.runs += 1;
    return new Promise((resolve, reject) => {
      held.finish = () => resolve({ text: 'fait' });
      signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true });
    });
  };
  return held;
}

test('a one-shot task needs no time; a task is the person\'s unless said otherwise; a cereb task runs in the cereb mode', () => {
  const mine = validateTask({ title: 'x', prompt: 'y', frequency: 'once' });
  assert.deepEqual([mine.at, mine.owner, mine.mode, mine.goalId, mine.folder], ['00:00', 'person', 'plan', null, null]);
  const cereb = validateTask({ title: 'x', prompt: 'y', frequency: 'once', owner: 'cereb', mode: 'bypass', goalId: 'g1', folder: 'C:\\p' });
  assert.deepEqual([cereb.mode, cereb.goalId, cereb.folder], ['cereb', 'g1', 'C:\\p'], 'a cereb task never gets another mode');
  assert.throws(() => validateTask({ title: 'x', prompt: 'y', frequency: 'once', owner: 'robot' }), /belongs/);
  assert.throws(() => validateTask({ title: 'x', prompt: 'y', frequency: 'daily' }), /valid time/, 'a schedule still needs its time');
});

test('a one-shot task is due until it has run, then never again', async () => {
  let runs = 0;
  const tasks = service({ run: async () => { runs += 1; return { text: 'ok' }; } });
  const task = tasks.put({ title: 'x', prompt: 'y', frequency: 'once', enabled: true });
  assert.ok(task.nextRunAt, 'due at once');
  tasks.tick(); await settle();
  assert.equal(tasks.list()[0].status, 'done');
  assert.equal(tasks.list()[0].nextRunAt, null);
  tasks.tick(); await settle();
  assert.equal(runs, 1);
});

test('a cereb task waits while the person is there, and a running one goes back to deferred, still due', async () => {
  let reason = 'person-chat';
  const held = heldRun();
  const tasks = service({ reason: () => reason, run: held.run });
  tasks.put({ title: 'x', prompt: 'y', frequency: 'once', owner: 'cereb', enabled: true });
  tasks.tick();
  assert.deepEqual([tasks.list()[0].status, tasks.list()[0].deferReason, held.runs], ['deferred', 'person-chat', 0]);

  reason = null;
  tasks.tick(); await settle();
  assert.deepEqual([tasks.list()[0].status, held.runs], ['running', 1]);

  reason = 'person-recent';
  tasks.tick(); await settle();
  const back = tasks.list()[0];
  assert.deepEqual([back.status, back.deferReason, back.error], ['deferred', 'person-recent', null], 'preempted, not cancelled');
  assert.ok(back.nextRunAt, 'a preempted one-shot task stays due');

  reason = null;
  tasks.tick(); await settle();
  held.finish(); await settle();
  assert.deepEqual([tasks.list()[0].status, tasks.list()[0].deferReason, held.runs], ['done', null, 2]);
});

test('a person task never waits for anything, and holds Cereb while it runs', async () => {
  const held = heldRun();
  const busy = service({ reason: () => 'person-chat', run: held.run });
  busy.put({ title: 'mine', prompt: 'y', frequency: 'once', enabled: true });
  busy.tick(); await settle();
  assert.equal(busy.list()[0].status, 'running', 'the person is never preempted');

  const alone = service({ run: heldRun().run });
  alone.put({ title: 'mine', prompt: 'y', frequency: 'once', enabled: true });
  alone.tick(); await settle();
  alone.put({ title: 'cereb', prompt: 'y', frequency: 'once', owner: 'cereb', enabled: true });
  assert.equal(alone.waiting(), 'person-task');
  alone.tick();
  assert.equal(alone.list()[1].status, 'deferred');
});

const FORMS = ['c:/sources/project', 'c:/users/someone/documents/strata/workspace'];
const SANDBOX = { tool: 'mcp__cereb__run_shell' };
const decide = (name, args, cwd = 'C:\\sources\\project') => cerebDecision({ name, arguments: args }, FORMS, cwd, SANDBOX);

test('a path is inside a project folder by its full path or by the session folder, never by a shared prefix', () => {
  assert.ok(insideFolders('C:\\sources\\project\\x.py', FORMS));
  assert.ok(insideFolders('src/x.py', FORMS, 'C:\\sources\\project'));
  assert.ok(!insideFolders('../other/x.py', FORMS, 'C:\\sources\\project'));
  assert.ok(!insideFolders('C:\\sources\\project-old\\x.py', FORMS));
  assert.ok(!insideFolders('x.py', FORMS, 'D:\\elsewhere'));
});

test('the cereb mode writes only inside a project folder; reading, the web and the sandbox node are free', () => {
  assert.equal(decide('write', { file_path: 'C:\\sources\\project\\notes.md' }), null);
  assert.equal(decide('edit', { file_path: 'notes.md' }), null);
  assert.equal(decide('write', { file_path: 'C:\\Windows\\x.txt' }).kind, 'deny');
  assert.equal(decide('edit', { file_path: 'notes.md' }, 'D:\\elsewhere').kind, 'deny');
  assert.equal(decide('read', { file_path: 'C:\\Windows\\win.ini' }), null);
  assert.equal(decide('web_search', { query: 'x' }), null);
  assert.equal(decide('mcp__cereb__run_shell', { command: 'rm -rf /tmp/x' }), null, 'the sandbox node is free');
  assert.equal(decide('mcp__cereb__run_shell', { command: 'make', folder: 'C:\\sources\\project' }), null);
  assert.equal(decide('mcp__cereb__run_shell', { command: 'make', folder: 'C:\\Users\\someone' }).kind, 'deny', 'its files would come back outside');
  assert.equal(decide('pwsh', { command: 'Remove-Item x' }).kind, 'deny');
  assert.equal(decide('mcp__other__save', { target: 'C:\\Windows\\x' }).kind, 'deny');
  assert.equal(decide('mcp__other__save', { target: 'C:\\sources\\project\\x' }), null);
});

test('the project folders come from the host\'s file; no file allows nothing', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'cereb-projects-')), 'projects.json');
  process.env.STRATA_CEREB_PROJECTS = file;
  assert.deepEqual(cerebProjects(), []);
  writeFileSync(file, JSON.stringify({ folders: [{ shown: 'C:\\p', forms: ['c:/p', '/mnt/c/p'] }] }));
  assert.deepEqual(cerebProjects(), ['c:/p', '/mnt/c/p']);
});

test('a one-shot task given a day waits for its hour there, runs once, and a day missed runs when Strata is back', async () => {
  const at = (day, clock, timeZone) => nextRun(validateTask({ title: 'x', prompt: 'y', frequency: 'once', day, at: clock, timeZone }), Date.parse('2026-12-29T23:00:00Z'));
  assert.equal(at('2026-12-30', '09:00', 'America/Toronto'), '2026-12-30T14:00:00.000Z');
  assert.equal(at('2027-07-14', '09:00', 'Europe/Paris'), '2027-07-14T07:00:00.000Z', 'months ahead, on summer time');
  assert.equal(at('2027-03-14', '02:30', 'America/Toronto'), '2027-03-14T07:00:00.000Z', 'an hour the clock skips');
  assert.equal(at('2026-12-01', '09:00', 'UTC'), '2026-12-29T23:00:00.000Z', 'missed: due now');
  assert.equal(validateTask({ title: 'x', prompt: 'y', frequency: 'once', timeZone: 'local' }).timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.throws(() => at('2026-02-30', '09:00', 'UTC'), /valid day/);
  assert.equal(validateTask({ title: 'x', prompt: 'y', frequency: 'daily', day: '2026-12-30', at: '09:00' }).day, null, 'a day is for a one-shot task');
});

test('patch 0150: a Cereb task that moved itself writes where it is, and that place must be a project folder', () => {
  const at = (here, args) => cerebDecision({ name: 'write', arguments: args }, FORMS, 'C:\\sources\\project', SANDBOX, here);
  assert.equal(at('C:\\sources\\project\\src', { file_path: 'x.py' }), null);
  assert.equal(at('D:\\elsewhere', { file_path: 'x.py' }).kind, 'deny');
  assert.equal(at('D:\\elsewhere', { file_path: 'C:\\sources\\project\\x.py' }), null);
  assert.equal(at('C:\\sources\\project', { file_path: '..\\other\\x.py' }).kind, 'deny');
});
