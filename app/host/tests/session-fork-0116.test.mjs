// Cereb patch 0116: a copy of a chat goes on from the original's Harness session, cut where the turn it leaves out began.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgentBridge } from '../server/agent/agent-bridge.mjs';
import { boundaryOf, forkPlan, readOrigin, withBoundary } from '../server/agent/session-fork.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const inbox = (seq, rpcId) => ({ type: 'agent/inbox/spliced', seq, data: { inserted: [{ source: { kind: 'user', rpcId } }] } });

test('a turn begins where its own message enters the session', () => {
  assert.equal(boundaryOf(inbox(12, 'req-1'), 'req-1'), 11);
  assert.equal(boundaryOf(inbox(12, 'req-0'), 'req-1'), null);
  assert.equal(boundaryOf({ type: 'turn/end', seq: 12 }, 'req-1'), null);
  let known = { sessionId: 's' };
  for (let i = 0; i < 250; i++) known = withBoundary(known, `req-${i}`, i);
  assert.equal(Object.keys(known.before).length, 200);
  assert.equal(known.before['req-249'], 249);
});

test('a session is forked only where it can be cut, and never into another folder', () => {
  const source = { sessionId: 's', cwd: 'C:/ws', before: { a: 7, b: 20, c: 40 } };
  assert.deepEqual(forkPlan(source, { chatId: 'x', before: 'b' }, 'C:/ws'), { request: { sessionId: 's', atSeq: 20 }, before: { a: 7 } });
  assert.deepEqual(forkPlan(source, { chatId: 'x', before: null }, 'C:/ws'), { request: { sessionId: 's' }, before: source.before });
  assert.equal(forkPlan(source, { chatId: 'x', before: 'old' }, 'C:/ws'), null);
  assert.equal(forkPlan(source, { chatId: 'x', before: 'b' }, 'C:/other'), null);
  assert.equal(forkPlan(undefined, { chatId: 'x', before: null }, 'C:/ws'), null);
  assert.equal(readOrigin({ before: 'b' }), null);
  assert.deepEqual(readOrigin({ chatId: 'x', before: 3 }), { chatId: 'x', before: null });
});

test('the copy asks the Harness for a fork and sends the bare message; without one it is told its past', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'strata-fork-')), ws = join(dir, 'ws');
  mkdirSync(ws, { recursive: true });
  const calls = [], follows = [], permissions = new Map();
  let refuse = false;
  const gw = {
    closed: false, close() { gw.closed = true; },
    async rpc(method, args = {}) {
      calls.push({ method, request: args.request });
      if (method === 'session/create') return { sessionId: `new-${calls.length}` };
      if (method === 'session/fork') { if (refuse) throw new Error('fork-unavailable'); return { sessionId: 'copy' }; }
      if (method === 'session/projections') return { values: { permissions: { currentValue: permissions.get(args.request?.sessionId) ?? null } } };
      const mode = method === 'commands/execute' && /^\/permission (\S+)/.exec(args.line ?? '');
      if (mode) { permissions.set(args.agentId, mode[1]); return { result: { kind: 'success' } }; }
      return {};
    },
    openStream(endpoint, args, handlers) {
      if (endpoint === 'session/follow') { follows.push(handlers); queueMicrotask(() => handlers.onItem?.({ type: 'snapshot', cursor: 0, records: [] })); }
      return { close() {} };
    },
  };
  const bridge = createAgentBridge({ dataDir: dir, connections: () => [], env: process.env,
    localInstances: () => [{ id: 'i1', label: 'S', baseUrl: 'http://127.0.0.1:9', modelId: 'm', context: 32768, slots: 2 }],
    startRuntimeImpl: async profile => ({ hp: { running: true, pid: 1, stop: async () => {} }, gw, profile, clientId: 'c', events: { close() {} } }) });
  t.after(async () => { await bridge.close(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ } });
  const history = [{ role: 'user', content: 'Read the book' }, { role: 'assistant', content: 'Read.' }];
  const send = async (chatId, extra) => {
    calls.length = 0;
    void bridge.runTurn({ chatId, message: 'And then?', workspacePath: ws, mode: 'bypass', onFrame() {}, requestId: `req-${chatId}`, ...extra }).catch(() => {});
    for (let i = 0; i < 100 && !calls.some(c => c.method === 'session/prompt'); i++) await sleep(20);
    return calls.find(c => c.method === 'session/prompt').request;
  };

  await send('first', {});
  follows.at(-1).onItem({ type: 'event', event: inbox(8, 'req-first') });
  await sleep(20);
  const saved = readFileSync(join(dir, 'agent', 'sessions.json'), 'utf8');
  assert.match(saved, /req-first/);

  const copied = await send('copy-1', { history, origin: { chatId: 'first', before: 'req-first' } });
  assert.deepEqual(calls.find(c => c.method === 'session/fork').request, { sessionId: bridge.sessionOf('first'), atSeq: 7 });
  assert.equal(copied.sessionId, 'copy');
  assert.equal(copied.content[0].text, 'And then?');

  refuse = true;
  const told = await send('copy-2', { history, origin: { chatId: 'first', before: 'req-first' } });
  assert.match(told.content[0].text, /Read the book[\s\S]*And then\?/);
});
