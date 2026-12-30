// Cereb (patch 0052): the engine key never leaves the host, in /api/engine, the 'engine' event or /api/engine/status.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { withoutKey } from '../server/supervisor.mjs';

const server = (name) => readFileSync(resolve(import.meta.dirname, '..', 'server', name), 'utf8');

test('the value after --api-key is masked, in both spellings, and nothing else moves', () => {
  const args = ['--port', '8080', '--api-key', 's3cret-value', '-m', 'model.gguf', '--api-key=other-secret'];
  assert.deepEqual(withoutKey(args), ['--port', '8080', '--api-key', '***', '-m', 'model.gguf', '--api-key=***']);
  assert.deepEqual(args[3], 's3cret-value', 'the arguments the engine runs with are not changed');
  assert.deepEqual(withoutKey(['--port', '8080']), ['--port', '8080']);
  assert.deepEqual(withoutKey(['--api-key']), ['--api-key']);
  assert.deepEqual(withoutKey(undefined), []);
});

test('every way the engine command leaves the host goes through the mask', () => {
  // engine.config() feeds GET /api/engine and every 'engine' event; supervisor.status() feeds /api/engine/status, /api/health, /api/engine/logs.
  const engine = server('engine.mjs');
  assert.match(engine, /command: v \? \[sup\.binary\?\.path \?\? 'llama-server', \.\.\.supervisor\.withoutKey\(previewArgs\)\]\.join\(' '\) : '',/);
  assert.match(engine, /args: supervisor\.withoutKey\(previewArgs\),/);
  // "dirty" compares like with like: the running arguments as status() shows them (masked) against the preview, masked too.
  assert.match(engine, /JSON\.stringify\(loadArgs\(supervisor\.withoutKey\(previewArgs\)\)\) !== JSON\.stringify\(loadArgs\(sup\.args\)\)/);
  const supervisor = server('supervisor.mjs');
  // status().command is state.command, which nothing writes in this version: the arguments are what carries the key.
  assert.match(supervisor, /    args: withoutKey\(state\.args\),\n/);
});

async function freePort() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }

test('a host with a key set shows it in none of /api/engine, the engine event, /api/engine/status, /api/health', { timeout: 60_000 }, async t => {
  const key = `sk-fake-${process.pid}-0052-never-shown`;
  const home = await mkdtemp(join(tmpdir(), 'strata-engine-key-'));
  mkdirSync(join(home, 'data'), { recursive: true });
  // A throwaway home in design mode: a model "installed" as a state entry and chosen, so engine.config() builds the engine's arguments, and a fake key.
  const model = 'qwen38-q2_k';
  writeFileSync(join(home, 'data', 'state.json'), JSON.stringify({
    modelsDir: join(home, 'models'), current: model, installed: { [model]: { simulated: true } },
    serving: { otherDevices: false, apiKey: key, pauseServing: false },
  }));
  const port = await freePort();
  const env = {
    ...process.env, STRATA_HOME: home, STRATA_MODELS_DIR: join(home, 'models'), STRATA_PORT: String(port),
    STRATA_SHARE_PORT: String(await freePort()), STRATA_TUNNEL_PORT: String(await freePort()),
    STRATA_SETTINGS_FILE: join(home, 'app-settings.json'), STRATA_COMPONENTS_DIR: join(home, 'components'),
    LOCALAPPDATA: join(home, 'Local'), APPDATA: join(home, 'Roaming'), XDG_DATA_HOME: join(home, 'xdg-data'),
    XDG_STATE_HOME: join(home, 'xdg-state'), XDG_CONFIG_HOME: join(home, 'xdg-config'),
  };
  const host = spawn(process.execPath, ['server/index.mjs'], { cwd: resolve(import.meta.dirname, '..'), stdio: 'ignore', env });
  const exit = new Promise(r => host.once('exit', r));
  const events = new AbortController();
  t.after(async () => { events.abort(); host.kill('SIGKILL'); await exit; await rm(home, { recursive: true, force: true }).catch(() => {}); });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 150 && !up; i++) { try { up = (await fetch(`${base}/api/health`)).ok; } catch { await new Promise(r => setTimeout(r, 100)); } }
  assert.ok(up, 'host started');

  const engine = await (await fetch(`${base}/api/engine`)).text();
  const args = JSON.parse(engine).engine.args;
  assert.equal(args[args.indexOf('--api-key') + 1], '***', 'the key reached the arguments and was masked there');
  assert.ok(!engine.includes(key), 'GET /api/engine');

  const stream = await fetch(`${base}/api/events`, { signal: events.signal });
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  let seen = '';
  const frame = (async () => {
    while (!/event: engine\ndata: [^\n]*\n\n/.test(seen)) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += decoder.decode(value, { stream: true });
    }
    return /event: engine\ndata: ([^\n]*)\n\n/.exec(seen)?.[1];
  })();
  assert.equal((await fetch(`${base}/api/engine`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 200);
  const sent = await frame;
  assert.ok(sent, 'an engine event was sent');
  assert.ok(sent.includes('***') && !sent.includes(key), "the 'engine' event");

  for (const path of ['/api/engine/status', '/api/health']) assert.ok(!(await (await fetch(`${base}${path}`)).text()).includes(key), path);
});
