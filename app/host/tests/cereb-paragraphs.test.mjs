// Cereb (patch 0042): text written after a tool call starts a new paragraph instead of touching the last sentence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { resumeText } from '../server/agent/cereb-paragraphs.mjs';

const root = resolve(import.meta.dirname, '..');

test('the answer that resumes after a tool is its own paragraph', () => {
  const before = "La passerelle de Cereb tourne sur le port 8012. Je génère l'image maintenant.";
  assert.equal(before + resumeText(before, 'Voilà : le port est 8012.', true), before + '\n\nVoilà : le port est 8012.');
});

test('nothing is added inside a step, at the start, or where a space already separates', () => {
  assert.equal(resumeText('Je génère', ' l\'image', false), ' l\'image');
  assert.equal(resumeText('', 'Voilà', true), 'Voilà');
  assert.equal(resumeText('maintenant.\n', 'Voilà', true), 'Voilà');
  assert.equal(resumeText('maintenant.', '\nVoilà', true), '\nVoilà');
  assert.equal(resumeText('maintenant.', '', true), '');
});

test('the bridge resumes through the helper and arms it on every tool card', async () => {
  const bridge = await readFile(resolve(root, 'server/agent/agent-bridge.mjs'), 'utf8');
  assert.match(bridge, /import \{ resumeText \} from '\.\/cereb-paragraphs\.mjs';/);
  assert.match(bridge, /frame = \{ \.\.\.frame, text: resumeText\(written\.all, frame\.text, afterTool\) \}/);
  assert.match(bridge, /afterTool = true;/);
});
