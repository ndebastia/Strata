// Cereb (patch 0072): the pace tile of the Cereb screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { paceTile } from '../src/lib/cereb-pace.ts';

const reading = { desk_idle_s: 12, chat_silent_s: 137.7, ram_free_mib: 4362.3, park_floor_mib: 4096 };
const today = { day: '2026-12-26', seen_s: 4958.1, held_s: 165.3, share: 0.0333, holds: 2 };

test('at full pace the tile says so, with the share of the day that was held and the memory against the floor', () => {
  const tile = paceTile({ level: 'plein', why: 'operateur absent du poste', reading, suspended: false, days: { today } });
  assert.equal(tile.value, 'plein');
  assert.equal(tile.tone, '#54c99a');
  assert.equal(tile.sub, "retenu 3,3 % du temps aujourd'hui (2 fois) · mémoire libre 4,3 Gio, plancher du cache 4,0 Gio");
});

test('a hold names its cause in the operator\'s words', () => {
  assert.equal(paceTile({ level: 'retenu', cause: 'conversation', reading, days: { today } }).value, 'retenu : conversation à garder');
  assert.equal(paceTile({ level: 'retenu', cause: 'memoire', reading, days: { today } }).value, 'retenu : mémoire courte');
  assert.equal(paceTile({ level: 'retenu', reading, days: { today } }).tone, '#e8a94c');
});

test('a suspended mechanism and a missing reading are said, never shown as full pace', () => {
  assert.equal(paceTile({ level: 'plein', suspended: true, reading, days: { today } }).value, 'suspendu');
  const none = paceTile(undefined);
  assert.deepEqual([none.value, none.tone], ['inconnu', '#7d8698']);
  assert.equal(none.sub, "aucune lecture aujourd'hui · mémoire libre ? Gio, plancher du cache ? Gio");
});

test('the autonomy panel shows the tile beside the operator\'s', () => {
  const panel = readFileSync(new URL('../src/components/CerebAdmin.tsx', import.meta.url), 'utf8');
  assert.match(panel, /const pace = paceTile\(view\.pace\);/);
  assert.match(panel, /<Tile label="Dosage" value=\{pace\.value\} tone=\{pace\.tone\} sub=\{pace\.sub\} title=\{pace\.title\} \/>/);
});
