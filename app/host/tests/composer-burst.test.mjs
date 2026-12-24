// Cereb (patch 0044): a burst of keystrokes reaches the composer whole.
// An update that changes nothing still keeps React's nested-update count from resetting: 51 fast keys then throw #185
// and drop one (seen 2026-12-16, characters 52 and 105 of a typed probe). Source guard: the DOM is not available here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const chat = readFileSync(resolve(import.meta.dirname, '../src/screens/Chat.tsx'), 'utf8');

test('the draft effect only clears a dismissed command menu', () => {
  assert.match(chat, /useEffect\(\(\) => \{ if \(slashDismissed\) setSlashDismissed\(false\); \}, \[draft, session\?\.id\]\);/);
  assert.doesNotMatch(chat, /useEffect\(\(\) => \{ setSlashDismissed\(false\); \}/);
});
