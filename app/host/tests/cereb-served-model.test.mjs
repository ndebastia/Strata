// Cereb (patch 0010): the Models page shows the model that answers, not the last one installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { servedSize } from '../src/lib/cereb-served.ts';

const families = [
  { family: 'qwen4-35b-a3b', title: 'Qwen4-35B-A3B', sizes: [{ id: 'qwen4-35b-a3b-ud-iq3_xxs', model: 'UD-IQ3_XXS' }] },
  { family: 'qwen3.8', title: 'Qwen3.8-Flash-Next', sizes: [{ id: 'iq2_xs', model: 'IQ2_XS' }] },
  { family: 'nemochonk', title: 'NemoChonk', sizes: [{ id: 'nemochonk-ultra', model: 'Ultra' }, { id: 'nemochonk-compact', model: 'Compact' }] },
];
const installed = [{ model: 'iq2_xs', model_name: 'qwen3.8-flash-next-iq2_xs' }];

test('an engine started outside the page is found by the name it answers with', () => {
  assert.deepEqual(servedSize({ model: 'nemochonk-compact' }, families, installed), { family: 'nemochonk', id: 'nemochonk-compact', label: 'NemoChonk Compact' });
});

test('a model whose served name is not its catalogue name is found through its own settings', () => {
  assert.equal(servedSize({ model: 'qwen3.8-flash-next-iq2_xs' }, families, installed)?.id, 'iq2_xs');
});

test('nothing is chosen when no engine answers or its model is in no list', () => {
  assert.equal(servedSize(null, families, installed), null);
  assert.equal(servedSize({ model: null }, families, installed), null);
  assert.equal(servedSize({ model: 'gpt-5' }, families, installed), null);
});

test('the page follows the served model when it changes, before a link or a choice of the person', () => {
  const page = readFileSync(new URL('../src/components/NativeModels.tsx', import.meta.url), 'utf8');
  const follow = page.indexOf('setFollowed(served.id)'), link = page.indexOf('openedFor.current = wanted.id');
  assert.ok(follow > 0 && follow < link);
  assert.match(page, /native\.instances\.find\(i => i\.id === native\.defaultId\) \?\? \(served \? \{ model: served\.id \} : undefined\)/);
});
