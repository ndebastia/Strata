// Cereb (patch 0163): from afar the page does not ask the routes its door keeps closed. 2026-12-31: the gateway's log
// held a refusal a minute for /api/engine, /api/native/downloads, /api/updates/status and /api/app/mode, for the
// operator from afar and for every relative's page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the update review, the downloads, the app mode and the engine settings are not asked from afar', () => {
  assert.match(source('src/components/AppUpdateReview.tsx'), /useEffect\(\(\) => \{\n\s+if \(isRemote\(\)\) return undefined;\n\s+let alive = true;\n\s+void api\.get<Stage>\('\/api\/updates\/status'\)/);
  assert.match(source('src/lib/app-mode.ts'), /loading \?\?= \(isRemote\(\) \? Promise\.resolve\(NONE\) : api\.get<AppMode>\('\/api\/app\/mode'\)\.catch\(\(\) => NONE\)\)/);
  assert.match(source('src/lib/files.ts'), /export function refreshDownloads\(force = false\): Promise<DownloadSnapshot> \{\n\s+if \(isRemote\(\)\) return Promise\.resolve\(value\);/);
  assert.match(source('src/lib/store.ts'), /isRemote\(\) \? Promise\.resolve\(null\) : api\.get<EngineConfig>\('\/api\/engine'\)\.catch\(\(\) => null\),/);
});
