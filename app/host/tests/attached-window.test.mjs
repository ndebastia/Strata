/* Cereb patch 0080: a window that shows a host it did not start leaves it the address of its bridge (notifications, title). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createShellNotifier } from '../server/shell-prefs.mjs';

const folder = mkdtempSync(join(tmpdir(), 'cereb-bridge-'));
const file = join(folder, 'window-bridge.json');
test.after(() => rmSync(folder, { recursive: true, force: true }));
const leave = said => writeFileSync(file, JSON.stringify({ pid: process.pid, url: 'http://127.0.0.1:5555', token: 'secret', ...said }));

test('the host reaches the window that is open now', async () => {
  const env = { STRATA_SHELL_BRIDGE_FILE: file };
  assert.equal(createShellNotifier({ env }), null, 'no window yet');
  leave();
  const seen = [];
  const shell = createShellNotifier({ env, fetcher: async (url, init) => { seen.push([url, init.headers.authorization]); return { ok: true, json: async () => ({ shown: true }) }; } });
  assert.deepEqual(await shell.notify({ title: 'a', body: '' }), { shown: true });
  assert.deepEqual(seen, [['http://127.0.0.1:5555/shell/notify?title=a&body=', 'Bearer secret']]);
});

test('a window that is gone, a foreign address and a host that was not told are no window', () => {
  leave();
  assert.equal(createShellNotifier({ env: {} }), null, "another person's host never looks");
  leave({ url: 'http://example.com:1' });
  assert.equal(createShellNotifier({ env: { STRATA_SHELL_BRIDGE_FILE: file } }), null);
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  leave({ pid: gone });
  assert.equal(createShellNotifier({ env: { STRATA_SHELL_BRIDGE_FILE: file } }), null, 'a crashed window leaves its file behind');
  writeFileSync(file, '{');
  assert.equal(createShellNotifier({ env: { STRATA_SHELL_BRIDGE_FILE: file } }), null);
});
