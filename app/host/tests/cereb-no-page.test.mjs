// Cereb (patch 0154): a host without its built page tells nobody where it lives nor what it serves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const server = readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf8');

test('a host without its page answers that Cereb restarts, with no folder and no list of the API', () => {
  const at = server.indexOf('if (!existsSync(DIST)) {');
  const answer = server.slice(at, server.indexOf('return;', at));
  assert.ok(at > 0 && answer.length < 1200);
  assert.match(answer, /res\.writeHead\(503,/);
  assert.match(answer, /console\.error\(`\[host\] no built web app at \$\{DIST\}`\)/);
  const sent = answer.slice(answer.indexOf('res.end('));
  assert.doesNotMatch(sent, /DIST|\/api\/|\/v1\/|npm run|host is running/);
  assert.match(sent, /Cereb red\\u00e9marre/);
});
