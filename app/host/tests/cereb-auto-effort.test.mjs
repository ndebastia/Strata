// Cereb (patch 0058): the reasoning effort is Auto on Cereb's gateway by default, and always Auto from afar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CEREB_AUTO, cerebEffort, onCerebGateway } from '../src/lib/cereb-effort.ts';
import { connectionReasoningEfforts, effortOf, LOCAL_EFFORTS } from '../server/agent/profile.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const CEREB = { protocol: 'openai-chat', baseUrl: 'http://127.0.0.1:8012/v1' };
const OTHER = { protocol: 'openai-chat', baseUrl: 'http://127.0.0.1:8095/v1' };
const MODEL = { id: 'qwen4-35b-a3b-ud-iq3_xxs', reasoning: true };

test('the gateway is known by its address', () => {
  for (const url of ['http://127.0.0.1:8012/v1', 'http://localhost:8012', 'http://127.0.0.1:8012/', 'http://127.0.0.1:8821/v1', 'http://127.0.0.1:8859/v1']) assert.equal(onCerebGateway(url), true, url);
  for (const url of ['http://127.0.0.1:8095/v1', 'http://127.0.0.1:80120/v1', 'http://127.0.0.1:8860/v1', 'http://127.0.0.1:8791/v1', '', null, undefined]) assert.equal(onCerebGateway(url), false, String(url));
});

test('on the gateway a chat that picked no level runs on Auto; a level the person picked stays', () => {
  for (const chosen of [undefined, null, '', 'Medium', 'Auto']) assert.equal(cerebEffort(chosen, true, false), CEREB_AUTO, String(chosen));
  for (const chosen of ['Off', 'Low', 'High', 'X-High', 'Max']) assert.equal(cerebEffort(chosen, true, false), chosen);
});

test('from afar the effort is always Auto; off the gateway Auto gives way to the model default', () => {
  for (const chosen of [undefined, 'Off', 'High', 'X-High']) assert.equal(cerebEffort(chosen, true, true), CEREB_AUTO, String(chosen));
  for (const chosen of [undefined, null, 'Auto']) assert.equal(cerebEffort(chosen, false, false), undefined, String(chosen));
  assert.equal(cerebEffort('High', false, false), 'High');
});

test('Auto reaches the gateway as reasoning_effort "auto", and only the gateway', () => {
  assert.equal(effortOf('Auto'), 'minimal');
  const cereb = connectionReasoningEfforts(CEREB, MODEL);
  assert.equal(cereb[effortOf('Auto')], 'auto');
  assert.equal(cereb[effortOf('High')], 'high');
  assert.equal(cereb[effortOf('Off')], 'none');
  const other = connectionReasoningEfforts(OTHER, MODEL);
  assert.equal(Object.hasOwn(other, 'minimal'), false, 'another server would not understand "auto"');
  const templated = connectionReasoningEfforts({ ...CEREB, reasoningFormat: 'strata' }, { id: 'x', reasoning: true });
  assert.equal(Object.hasOwn(templated, 'minimal'), false, 'the gateway reads "auto" at the top of the request only');
  assert.notEqual(LOCAL_EFFORTS.minimal, 'auto', 'the shared tables are left as they were');
});

test('the composer offers Auto first on the gateway and hides the effort from afar; the store sends it', () => {
  const composer = read('src/components/ComposerControls.tsx');
  assert.match(composer, /const activeEfforts = cerebRoute \? \[CEREB_AUTO, \.\.\.baseEfforts\] : baseEfforts;/);
  assert.match(composer, /\{isRemote\(\) \? null : <button ref=\{thinkingTrigger\}/);
  const store = read('src/lib/store.ts');
  assert.match(store, /thinking:cerebEffort\(/);
  assert.match(store, /CHAT_EFFORT_CHOICES = \['Auto', 'Off', 'Low', 'Medium', 'High', 'Max'\]/);
  assert.match(store, /thinking: 'Auto', thinkingBudget: 0/);
  assert.match(read('server/model-providers.mjs'), /requested === 'auto' \? 'minimal'/);
});
