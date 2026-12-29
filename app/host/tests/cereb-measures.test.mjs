import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import { modelRoles } from '../src/lib/node-models.ts';

const source = await readFile(new URL('../src/lib/i18n.ts', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('const SIZES'), source.indexOf('/** English copy, renamed only'));
const { code } = await transform(body, { loader: 'ts', format: 'esm' });
const { frenchMeasures } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('cereb: French interface copy writes its measures in French', () => {
  assert.equal(frenchMeasures('Dernier : 73 tokens à 335.3 tok/s', true), 'Dernier : 73 jetons à 335,3 jetons/s');
  assert.equal(frenchMeasures('15.1 / 16 GB', true), '15.1 / 16 Go');
  assert.equal(frenchMeasures('7.5 GB', true), '7,5 Go');
  assert.equal(frenchMeasures('Tok/s', true), 'Jetons/s');
  assert.equal(frenchMeasures('RAM à conserver libre (GiB)', true), 'RAM à conserver libre (Gio)');
});

test('cereb: text the catalogue does not know keeps its words, only its figures change', () => {
  assert.equal(frenchMeasures('AMD Ryzen 7 · 8 cores · 16 threads', false), 'AMD Ryzen 7 · 8 cœurs · 16 threads');
  assert.equal(frenchMeasures('Qwen 3.5 · tokens', false), 'Qwen 3.5 · tokens');
  assert.equal(frenchMeasures('0.10.1', true), '0.10.1');
});

test('cereb: a node says which of its models are ready, at work or put away', () => {
  assert.equal(modelRoles({ llm: [{ is_processing: false }, { is_processing: true }], judge: null, ear: [{ is_processing: false }] }),
    'relecteur au travail · juge au repos · oreille prêt');
});
