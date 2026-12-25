// Cereb (patch 0004): the shape of the Cereb screen and of Settings > Cereb. Source guards: the DOM is not available here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

async function kit() {
  const bundle = await build({
    stdin: { contents: `export { runAction } from './src/components/CerebKit.tsx';`, resolveDir: resolve(import.meta.dirname, '..') },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    plugins: [{ name: 'ui-kit-stub', setup(b) {
      b.onResolve({ filter: /^\.\/ui$/ }, () => ({ path: 'ui', namespace: 'test-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({ contents: 'export const Bar = () => null; export const Btn = () => null; export const Metric = () => null; export const Pill = () => null;' }));
    } }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

const source = (path) => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8').replace(/\r\n/g, '\n');

test('an action says its outcome and whether it went through', async () => {
  const { runAction } = await kit();
  assert.deepEqual(await runAction('retenir', async () => ({ ok: true })), { ok: true, notice: 'retenir : ok' });
  assert.deepEqual(await runAction('retenir', async () => ({ ok: false, error: 'texte vide' })), { ok: false, notice: 'retenir : texte vide' });
  assert.deepEqual(await runAction('retenir', async () => { throw new Error('down'); }), { ok: false, notice: 'retenir : passerelle indisponible' });
});

test('a fact or an identity typed by the operator is cleared only once the gateway took it', () => {
  const memory = source('src/components/CerebMemory.tsx');
  assert.match(memory, /onKeep\(note, kind\)\.then\(\(ok\) => \{ if \(ok\) setNote\(''\); \}\)/);
  assert.match(memory, /onFix\(key, value\)\.then\(\(ok\) => \{ if \(ok\) setValue\(''\); \}\)/);
});

test('the live camera is unplugged: no surface opens it, an open one is still said', () => {
  const settings = source('src/components/SettingsCereb.tsx');
  assert.doesNotMatch(settings, /\/api\/vision\/senses/);
  assert.doesNotMatch(settings, /Allumer la caméra/);
  assert.match(settings, /\{cameraOn \? <Badge label="caméra" value="ouverte"/);
});

test('a closed section mounts nothing, so it asks the gateway for nothing', () => {
  const cognition = source('src/components/Cognition.tsx');
  assert.match(cognition, /\{open \? <div className="st-collapse__body">\{children\}<\/div> : null\}/);
});

test('a section remembers its state under a key the screen before 2026-12-20 never wrote', () => {
  // The old screen saved `cereb.section.<id>`; ids such as `turns` now name closed admin rows.
  const cognition = source('src/components/Cognition.tsx');
  assert.match(cognition, /const key = `cereb\.fold\.\$\{id\}`;/);
  assert.doesNotMatch(cognition, /cereb\.section\./);
});

test('a section can be opened by whoever sends the operator to it', () => {
  const cognition = source('src/components/Cognition.tsx');
  assert.match(cognition, /forceOpen\?: boolean/);
  assert.match(cognition, /if \(forceOpen\) return true;/);
});

const ADMIN_SECTIONS = ['safety', 'gate-approvals', 'autonomie', 'catalogue', 'engine', 'idle', 'learning-detail', 'benches', 'turns', 'images', 'people'];

test('Settings > Cereb holds the administration, one closed row per element, in a fixed order', () => {
  const file = source('src/components/CerebAdmin.tsx');
  const start = file.indexOf('export function CerebAdmin(');
  const admin = file.slice(start, file.indexOf('\n}\n', start));
  assert.ok(start >= 0, 'CerebAdmin is exported');
  const ids = [...admin.matchAll(/<Section id="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(ids, ADMIN_SECTIONS);
  for (const match of admin.matchAll(/<Section id="[^"]+"[^>]*>/gs)) {
    assert.match(match[0], /defaultOpen=\{false\}/, match[0].slice(0, 60));
  }
  assert.match(admin, /<Section id="safety"[^>]*forceOpen=\{focus === 'safety' \|\| pending > 0\}/s);
});

test('Settings > Cereb no longer lists the views of the screen nor explains its numbers', () => {
  const settings = source('src/components/SettingsCereb.tsx');
  assert.doesNotMatch(settings, /VIEWS|#\/cereb\?tab=|Comment lire ces chiffres/);
  assert.match(settings, /<CerebAdmin focus=\{focus\} \/>/);
});

test('pictures are drawn in the conversation: Settings > Cereb keeps the image parameters, never a studio', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  assert.doesNotMatch(admin, /ImageStudio|\/v1\/images\/generations|Générer/);
  assert.match(admin, /<Section id="images" title="Images"[^>]*>\s*<ImageParams \/>/);
  assert.match(admin, /image_generate/);
});

test('Proches reads the registry and the door, shows no memory and opens or closes an instance only', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  const start = admin.indexOf('function PeopleRow(');
  const row = admin.slice(start, admin.indexOf('\n}\n', start));
  assert.ok(start >= 0, 'PeopleRow exists');
  assert.match(row, /useRoute\('\/api\/people', 5000\)/);
  assert.doesNotMatch(row, /postJson|corpus|identity\b(?!_keys)/);
  assert.deepEqual(row.match(/'\/api\/[^']+'/g), ["'/api/people'", "'/api/people/instance'"]);
  assert.match(row, /launchers\.guest\.people/);
});

test('Settings > Cereb names the screen and its Pause button as the screen does', () => {
  const settings = source('src/components/SettingsCereb.tsx');
  assert.doesNotMatch(settings, /tableau de bord/);
  assert.match(settings, /Ouvrir l’écran Cereb/);
  assert.match(settings, /bouton Pause de l’écran Cereb/);
});

const VIEWS = {
  'src/components/CerebToday.tsx': ['today-goals', 'today-activity'],
  'src/components/CerebMemory.tsx': ['memory-identity', 'memory-keep', 'memory-sessions', 'memory-notes', 'memory-components'],
  'src/components/CerebProgress.tsx': ['progress-verdicts', 'progress-curve', 'progress-strategies'],
};

test('the Cereb screen has three views of use, Aujourd\'hui by default and for any unknown key', () => {
  const screen = source('src/screens/Cereb.tsx');
  const tabs = screen.slice(screen.indexOf('const TABS = ['), screen.indexOf('] as const;'));
  assert.deepEqual([...tabs.matchAll(/\['([a-z]+)', /g)].map(match => match[1]), ['aujourdhui', 'memoire', 'progres']);
  assert.match(screen, /wanted && TAB_KEYS\.includes\(wanted\)/);
  assert.match(screen, /tabOf\(location\.query, 'aujourdhui'\)/);
  assert.doesNotMatch(screen, /raw-state|JSON\.stringify\(state/);
});

test('each view of use opens three sections at most, under new ids', () => {
  for (const [path, ids] of Object.entries(VIEWS)) {
    const view = source(path);
    assert.deepEqual([...view.matchAll(/<Section id="([^"]+)"/g)].map(match => match[1]), ids, path);
    const open = [...view.matchAll(/defaultOpen(=\{(true|false)\})?/g)].filter(match => match[2] !== 'false');
    assert.ok(open.length <= 3, `${path}: ${open.length} sections open`);
  }
});

test('on a phone a goal or agenda row wraps whole words instead of squeezing its labels', () => {
  const today = source('src/components/CerebToday.tsx');
  assert.equal([...today.matchAll(/flexWrap: 'wrap', gap: 8, alignItems: 'baseline', fontSize: 11/g)].length, 1, 'goal rows wrap');
  assert.match(today, /gridTemplateColumns: 'fit-content\(50%\) minmax\(0, 1fr\)'/, 'a long job name takes its own column, never the text beside it');
  assert.equal([...today.matchAll(/const KEEP = \{ flexShrink: 0, whiteSpace: 'nowrap' \} as const;/g)].length, 1);
  assert.equal([...today.matchAll(/style=\{KEEP\}|\.\.\.KEEP\b/g)].length, 3, 'pill, kind and last action keep their width');
  const section = source('src/components/Cognition.tsx');
  assert.match(section, /<strong style=\{\{ whiteSpace: 'nowrap' \}\}>\{title\}<\/strong>/);
  assert.match(section, /<span style=\{\{ display: 'flex', flexWrap: 'wrap', columnGap: 8, alignItems: 'baseline', flex: 1, minWidth: 0 \}\}>/, 'a long subtitle goes under the title, not beside it');
  const memory = source('src/components/CerebMemory.tsx');
  assert.match(memory, /<td style=\{\{ \.\.\.mono, overflowWrap: 'anywhere' \}\}>\{txt\(row\.key\)\}<\/td>/, 'a long identity key never covers the button beside it');
});

test('the points to watch send the operator where each one is settled', () => {
  const screen = source('src/screens/Cereb.tsx');
  assert.match(screen, /openCerebSettings\('safety'\)/);
  assert.match(screen, /#\/tasks\?view=schedule&focus=held/);
  assert.match(screen, /watchItems\(/);
  assert.match(screen, /stackStatus\(/);
});

test('what waits for the operator is where the link lands, with its answers', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  assert.match(admin, /<section id="cereb-pending"/);
  assert.match(admin, /getElementById\('cereb-pending'\)\?\.scrollIntoView/);
  const schedule = source('src/components/CerebSchedule.tsx');
  assert.match(schedule, /query\.get\('focus'\) === 'held'/);
  assert.ok(schedule.indexOf('id="cereb-held"') < schedule.indexOf('id="cereb-jobs"'), 'the proposals come before the background work');
  for (const decision of ['applique', 'relancer', 'ecarter']) assert.ok(schedule.includes(`answer(goal, '${decision}')`), decision);
});

test('the schedule shows what Cereb will do next, before the periodic work, and promises no task', () => {
  const schedule = source('src/components/CerebSchedule.tsx');
  assert.match(schedule, /planned\.map\(/);
  assert.ok(schedule.indexOf('id="cereb-plan"') < schedule.indexOf('id="cereb-jobs"'), 'the plan comes before the background work');
  assert.ok(schedule.indexOf('id="cereb-plan"') < schedule.indexOf('id="cereb-held"'), 'the schedule opens on the plan');
  assert.match(source('src/screens/Tasks.tsx'), /ready && !visible\.length && !query && owner !== 'person' \? null/, 'no empty card above the plan');
  assert.doesNotMatch(schedule, /turns a goal into a task/, 'no goal ever became a Strata task');
  const board = source('src/lib/use-board.ts');
  for (const field of ['planned', 'recent']) assert.ok(board.includes(`agenda?.${field} ?? []`), field);
  assert.match(source('src/components/CerebAdmin.tsx'), /trial\.rest/, 'a mechanism at rest says until when');
});

test('an age is said in the language of the page', async () => {
  const ages = async (language) => {
    const bundle = await build({
      entryPoints: [resolve(import.meta.dirname, '../src/lib/format.ts')], bundle: true, write: false, format: 'cjs', platform: 'node',
      plugins: [{ name: 'i18n-stub', setup(b) {
        b.onResolve({ filter: /^\.\/i18n$/ }, () => ({ path: 'i18n', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `export const tr = s => s; export const localeTag = () => '${language}'; export const currentLanguage = () => '${language}';`, loader: 'js' }));
      } }],
    });
    const module = { exports: {} };
    new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
    const twoDays = new Date(Date.now() - 2 * 86_400_000).toISOString();
    return [module.exports.relTimeShort(twoDays), module.exports.relTime(twoDays)].map((text) => text.replace(/\s/g, ' '));
  };
  assert.deepEqual(await ages('en'), ['2d', '2d ago']);
  assert.deepEqual(await ages('fr'), ['2j', 'il y a 2 j']);
});
