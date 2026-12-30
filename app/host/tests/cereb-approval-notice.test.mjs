/* Cereb patch 0083: an approval answered from the notification, only when the notification shows all that would run. */
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createShellNotifier } from '../server/shell-prefs.mjs';

// Beside the sources, so that the page's own packages are found.
const folder = mkdtempSync(resolve('node_modules', '.cereb-test-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

/** A page module with its imports, as the build sees it. */
async function page(name) {
  const bundle = await build({ entryPoints: [fileURLToPath(new URL(`../src/lib/${name}.ts`, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', external: ['react', 'react/jsx-runtime'], define: { 'import.meta.env': '{}' } });
  const file = join(folder, `${name}.mjs`);
  writeFileSync(file, bundle.outputFiles[0].text);
  return import(pathToFileURL(file));
}
const { callNotice } = await page('attention');

const call = (command, more = {}) => ({ id: 'call_1', name: 'shell', state: 'proposed', scope: 'shell', approvalKey: 'k1', preview: command, args: { command }, ...more });

test('a short command is shown whole and can be allowed', () => {
  const notice = callNotice('s_1', 'shell', [call('git status')]);
  assert.equal(notice.body, 'git status');
  assert.deepEqual(notice.approval, { sessionId: 's_1', toolId: 'call_1', approvalKey: 'k1', whole: true });
  assert.equal(callNotice('s_1', 'shell', [call('git status', { approvalKey: undefined })]).approval, undefined, 'the host answers only the request the person saw');
});

test('what is cut, hidden or not a command can only be opened or refused', () => {
  for (const one of [call('x'.repeat(161)), call('echo ok\nrm -r .'), call('echo \u202egnp.exe'), call('git status', { preview: 'git …' }),
    call('a.txt', { scope: 'write', args: { file_path: 'a.txt', content: 'tout' } })])
    assert.equal(callNotice('s_1', 'shell', [one]).approval.whole, false, JSON.stringify(one.preview).slice(0, 40));
  assert.equal(callNotice('s_1', 'shell', [call('git status', { state: 'done' })]).approval, undefined, 'nothing waits');
});

test('the window is told which call waits, and an id it could not carry is left out', async () => {
  const seen = [];
  const shell = createShellNotifier({ env: { STRATA_SHELL_BRIDGE: 'http://127.0.0.1:5555', STRATA_SHELL_TOKEN: 't' }, fetcher: async url => { seen.push(url); return { ok: true, json: async () => ({ shown: true }) }; } });
  await shell.notify({ title: 'a', body: 'b', approval: { sessionId: 's_1', toolId: 'call_1', approvalKey: 'k1', whole: true } });
  await shell.notify({ title: 'a', body: 'b', approval: { sessionId: 's_1&whole=1', toolId: 'call_1' } });
  assert.match(seen[0], /&chat=s_1&call=call_1&key=k1&whole=1$/);
  assert.match(seen[1], /body=b$/);
});
