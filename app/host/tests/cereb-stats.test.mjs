// Cereb (patch 0004): how the progression panel words a probability.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pShown } from '../src/lib/cereb-stats.ts';

test('a probability too small for two decimals is bounded, never shown as zero', () => {
  // Seen 2026-12-26 on the Progres tab: "discordances 13/0, p = 0,00" (the exact value is 0.00024).
  assert.equal(pShown(0.00024), 'p < 0,01');
  assert.equal(pShown(0), 'p < 0,01');
  assert.equal(pShown(0.0312), 'p = 0,03');
  assert.equal(pShown(1), 'p = 1,00');
});

test('a probability that was not computed says so', () => {
  assert.equal(pShown(null), 'p non calculé');
  assert.equal(pShown(Number.NaN), 'p non calculé');
});

test('the progression panel words its probability with it', () => {
  const panel = readFileSync(resolve(import.meta.dirname, '..', 'src/components/CerebProgress.tsx'), 'utf8');
  assert.ok(panel.includes('pShown(num(paired.mcnemar_p))'));
  assert.ok(!panel.includes('p = ${fixed('));
});
