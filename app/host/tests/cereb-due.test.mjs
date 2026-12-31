// Cereb (patch 0153): the line of one background work on the Cereb screen, and its durations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dueLine, spanText } from '../src/lib/cereb-due.ts';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a work with nothing to do says so, before any window or delay', () => {
  assert.equal(dueLine({ idle: true, blocked_by_window: true, due_in_s: 0 }, ''), 'rien en attente');
  assert.equal(dueLine({ blocked_by_window: true, due_in_s: 0 }, ''), 'attend la nuit ou votre absence');
  assert.equal(dueLine({ due: true }, ''), 'd\u00e8s que le moteur est libre');
  assert.equal(dueLine({ due: true }, 'grille'), 'attend la fin de \u00ab grille \u00bb');
  assert.equal(dueLine({ due_in_s: 86400 }, ''), 'dans 24,0 h');
  assert.equal(dueLine({}, ''), 'p\u00e9riode inconnue');
});

test('a long delay is read in days, never in hundreds of hours', () => {
  assert.equal(spanText(null), '\u2014');
  assert.equal(spanText(45), '45 s');
  assert.equal(spanText(600), '10 min');
  assert.equal(spanText(7200), '2,0 h');
  assert.equal(spanText(323640), '3 j 18 h');
  assert.equal(spanText(604800), '7 j');
});

test('the screen uses the tested line and says nothing of a last run for an idle work', () => {
  const today = source('src/components/CerebToday.tsx');
  assert.match(today, /dueLine\(row, held\)/);
  assert.match(today, /row\.idle \? '' : ' \u00b7 jamais lanc\u00e9'/);
  assert.doesNotMatch(source('src/components/CerebKit.tsx'), /function spanText/);
});

test('retraining and the sandbox keep their accents on the screen', () => {
  const words = source('src/components/Cognition.tsx');
  assert.match(words, /reentrainement: 'r\u00e9entra\u00eenement'/);
  assert.match(words, /bac a sable/);
});
