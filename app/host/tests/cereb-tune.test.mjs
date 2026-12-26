// Cereb (patch 0004): why Strata calls an engine tuning stale, in the operator's words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tuneReason } from '../src/lib/cereb-tune.ts';

test('a reason Strata states is said in French on the Cereb screen', () => {
  // 2026-12-26: the tile read "the RAM and conversation cache settings have not been checked for this tuning".
  assert.equal(tuneReason('the RAM and conversation cache settings have not been checked for this tuning'),
    "les réglages de mémoire vive et du cache de conversations n'ont pas été vérifiés pour ce réglage");
  assert.equal(tuneReason('settings were tuned on an older engine (0.1.93; this one is 0.1.94): re-check them (about 2 minutes)'),
    'réglé sur un moteur plus ancien (0.1.93 ; celui-ci est 0.1.94) : à revérifier (environ 2 minutes)');
});

test('every reason of the served Control has its words, and an unknown one is shown as written', () => {
  const control = readFileSync(new URL('../../../terminal/strata_control/presets.py', import.meta.url), 'utf8');
  const stated = [...control.matchAll(/(?:hard|soft)\.append\("([^"]+)"\)/g)].map(found => found[1]);
  assert.ok(stated.length >= 9, 'the reasons are read from the Control');
  for (const reason of stated) assert.notEqual(tuneReason(reason), reason, reason);
  assert.equal(tuneReason('a reason of a later Control'), 'a reason of a later Control');
});

test('the tuning tile says its reasons through these words', () => {
  const panel = readFileSync(new URL('../src/components/CerebAdmin.tsx', import.meta.url), 'utf8');
  assert.match(panel, /reasons\.map\(tuneReason\)\.join\(' · '\)/);
});
