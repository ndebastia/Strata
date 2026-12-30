/* Cereb patch 0081: the stack as a manual service, for the operator's own host alone. */
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createCerebService } from '../server/cereb-service.mjs';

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
const { offered, pollMs, serviceLine } = await page('cereb-service');

const env = { CEREB_SERVICE: '1', CEREB_ROOT: 'C:/cereb' };
function program(said, seen = []) {
  return { seen, run: (file, argv, options) => {
    seen.push([file, argv, options.cwd]);
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} });
    setImmediate(() => { child.stdout.emit('data', said); child.emit('exit', 0); });
    return child;
  } };
}

test('a host that was not started as the operator\'s commands nothing', () => {
  assert.equal(createCerebService({ env: { CEREB_ROOT: 'C:/cereb' } }), null);
  assert.equal(createCerebService({ env: { CEREB_SERVICE: '1' } }), null);
});

test('the verbs are a closed list and pass as separate words', async () => {
  const { seen, run } = program('{"ok":true}');
  const service = createCerebService({ env, run });
  await assert.rejects(service.act('arreter; calc'));
  await assert.rejects(service.journal('../secret'));
  assert.equal(seen.length, 0);
  assert.deepEqual(await service.act('veille', true), { ok: true });
  assert.deepEqual(seen[0][1], ['-m', 'launchers.service', 'veille', '--force', '--json']);
  assert.equal(seen[0][2], 'C:/cereb');
});

test('pages asking together share one reading, and a command makes the next one new', async () => {
  const { seen, run } = program('{"phase":"marche"}');
  const service = createCerebService({ env, run, now: () => 5000 });
  await Promise.all([service.state(), service.state()]);
  assert.equal(seen.length, 1);
  await service.act('redemarrer');
  await service.state();
  assert.equal(seen.length, 3);
});

test('a program that says nothing readable is an error a person can read', async () => {
  await assert.rejects(createCerebService({ env, run: program('Traceback: x').run }).state(), /Traceback/);
});

const parts = states => ['moteur', 'passerelle', 'memoire', 'travailleur'].map((name, i) => ({ name, label: name, state: states[i] }));
test('the line says what is late while Cereb starts, and nothing while all is well', () => {
  const base = { bench: '', autostart: false };
  assert.equal(serviceLine({ ...base, phase: 'marche', since: null, parts: parts(['marche', 'marche', 'marche', 'marche']) }, 100), '');
  const line = serviceLine({ ...base, phase: 'demarrage', since: 80, parts: parts(['charge', 'marche', 'absent', 'marche']) }, 100);
  assert.match(line, /depuis 20 s \(environ 45 s en tout\) : Moteur charge son modèle · Mémoire absent$/);
  assert.match(serviceLine({ ...base, phase: 'veille', since: null, parts: parts(['arrete', 'arrete', 'arrete', 'arrete']) }, 100), /est arrêté/);
  assert.equal(serviceLine(null, 100), '');
  assert.deepEqual([offered('veille')[0], offered('marche')[0], offered('partiel')[0]], ['demarrer', 'veille', 'demarrer']);
  assert.deepEqual([pollMs(null), pollMs({ phase: 'demarrage' })], [10000, 2000]);
});

test('green, amber and red each have their colour in both themes, dots included', () => {
  const css = readFileSync(new URL('../src/styles/cereb-status.css', import.meta.url), 'utf8');
  const pill = readFileSync(new URL('../src/components/cereb-ui.tsx', import.meta.url), 'utf8');
  assert.equal(css.match(/--st-ok:/g).length, 2);
  for (const tone of ['ok', 'warn', 'danger']) {
    assert.match(css, new RegExp(`html \\.st-pill--${tone} \\.st-pill__dot`));
    assert.match(pill, new RegExp(`'st-pill--${tone}'`));
  }
  assert.ok(!/^\.(st-|connbar|focusbar|subagent|api-|gpuroles|enginechip|agent-)/m.test(css), 'without html in front, the glass theme loaded after turns green into ink');
});
