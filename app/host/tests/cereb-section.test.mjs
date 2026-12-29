// Cereb (patch 0004, administration moved into its views by patch 0067): the shape of the Cereb screen and of Settings > Cereb. Source guards: the DOM is not available here.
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
  assert.match(memory, /onFix\(storeKey\(key\), value\)\.then\(\(ok\) => \{ if \(ok\) setValue\(''\); \}\)/);
});

test('the live camera is unplugged: no surface opens it, an open one is still said', () => {
  const settings = source('src/components/SettingsCereb.tsx');
  assert.doesNotMatch(settings, /\/api\/vision\/senses|Allumer la caméra/);
  assert.match(source('src/lib/cereb-watch.ts'), /caméra ouverte/);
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

/** One exported wrapper of CerebAdmin.tsx, from its export to the closing brace at column 0. */
function wrapper(file, name) {
  const start = file.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `${name} is exported`);
  return file.slice(start, file.indexOf('\n}\n', start));
}

test('Settings > Cereb sets things: one switch per mechanism, the panels of the views, and links only for what is read', () => {
  const settings = source('src/components/SettingsCereb.tsx');
  for (const panel of ['CerebServiceCard', 'CerebSwitches', 'ApprovalsRow', 'PeopleRow', 'ImageParams']) assert.ok(settings.includes(`<${panel} />`), panel);
  assert.doesNotMatch(settings, /postJson|getJson/, 'each panel keeps its own reading');
  const switches = source('src/components/CerebSwitches.tsx');
  assert.match(switches, /role="switch" aria-checked=\{on\}/);
  assert.match(switches, /'\/api\/mechanisms', \{ key, unit: '', action: on \? 'retire' : 'reinstate' \}/);
  assert.match(switches, /works \? '\/api\/agent\/stop' : '\/api\/worker\/start'/);
  assert.match(settings, /export function openCerebSettings/);
  for (const target of ['#/monitor', '#/tasks?view=schedule', '#/cereb?tab=aujourdhui&focus=safety', '#/cereb?tab=aujourdhui', '#/cereb?tab=progres', '#/models', '#/serving']) {
    assert.ok(settings.includes(target), target);
  }
  assert.match(settings, /setSettingsSection\('Tools'\)/);
});

test('each administration panel is a closed section with one home, in the view that serves it', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  const homes = {
    CerebSafetySections: ['safety', 'gate-approvals'],
    CerebMechanismsSection: ['autonomie'],
    CerebLearningSection: ['learning-detail'],
    CerebBenchesSection: ['benches'],
    CerebCatalogueSection: ['catalogue'],
    CerebEngineSection: ['engine'],
    CerebWorkerSection: ['idle'],
    CerebTurnsSection: ['turns'],
    CerebImagesSection: ['images'],
    CerebAccessSection: ['people'],
  };
  const found = [];
  for (const [name, ids] of Object.entries(homes)) {
    const body = wrapper(admin, name);
    assert.deepEqual([...body.matchAll(/<Section id="([^"]+)"/g)].map((match) => match[1]), ids, name);
    for (const match of body.matchAll(/<Section id="[^"]+"[^>]*>/gs)) {
      assert.match(match[0], /defaultOpen=\{false\}/, `${name}: ${match[0].slice(0, 60)}`);
    }
    found.push(...ids);
  }
  assert.deepEqual([...found].sort(), [...ADMIN_SECTIONS].sort());
  const safety = wrapper(admin, 'CerebSafetySections');
  assert.match(safety, /<Section id="safety"[^>]*forceOpen=\{focus === 'safety' \|\| pending > 0\}/s);
  assert.doesNotMatch(admin, /export function CerebAdmin\(|export function openCerebSettings|export function takeCerebFocus/);
  const rendered = {
    'src/components/CerebToday.tsx': ['CerebSafetySections'],
    'src/components/CerebProgress.tsx': ['CerebMechanismsSection', 'CerebLearningSection', 'CerebBenchesSection'],
    'src/components/CerebSchedule.tsx': ['CerebWorkerSection'],
    'src/screens/Monitor.tsx': ['CerebEngineSection', 'CerebTurnsSection'],
    'src/screens/ModelRun.tsx': ['CerebImagesSection'],
    'src/components/NativeModels.tsx': ['CerebImagesSection'],
    'src/screens/Serving.tsx': ['CerebAccessSection'],
    'src/components/SettingsTools.tsx': ['CerebCatalogueSection'],
  };
  for (const [path, names] of Object.entries(rendered)) {
    const view = source(path);
    for (const name of names) assert.ok(view.includes(`<${name}`), `${path} renders ${name}`);
  }
});

test('the daily page (:8080 and from afar) keeps no administration: the moved panels stay on the administration door', () => {
  assert.match(source('src/components/CerebToday.tsx'), /\{isDaily\(\) \? null : <CerebSafetySections focus=\{focus\} \/>\}/);
  const progress = source('src/components/CerebProgress.tsx');
  assert.match(progress, /\{isDaily\(\) \? null : \(/);
  for (const name of ['CerebMechanismsSection', 'CerebLearningSection', 'CerebBenchesSection']) assert.ok(progress.includes(`<${name} />`), name);
  assert.match(source('src/components/CerebSchedule.tsx'), /\{isDaily\(\) \? null : <CerebWorkerSection \/>\}/);
});

test('pictures are drawn in the conversation: the Images section keeps the image parameters, never a studio', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  assert.doesNotMatch(admin, /ImageStudio|\/v1\/images\/generations|Générer/);
  assert.match(wrapper(admin, 'CerebImagesSection'), /<Section id="images" title="Images"[^>]*>\s*<ImageParams \/>/);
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

test('Settings > Cereb names no dashboard and is one click from the Cereb screen', () => {
  const settings = source('src/components/SettingsCereb.tsx');
  assert.doesNotMatch(settings, /tableau de bord|Ouvrir l’écran Cereb|bouton Pause de l’écran Cereb/);
  assert.match(source('src/screens/Cereb.tsx'), /onClick=\{\(\) => openCerebSettings\(\)\}/);
});

const VIEWS = {
  'src/components/CerebToday.tsx': ['today-activity', 'today-held', 'today-goals'],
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
  assert.equal([...today.matchAll(/flexWrap: 'wrap', gap: 8, alignItems: 'baseline'/g)].length, 2, 'goal rows and idea rows wrap');
  assert.match(today, /gridTemplateColumns: 'fit-content\(50%\) minmax\(0, 1fr\)'/, 'a long job name takes its own column, never the text beside it');
  assert.equal([...today.matchAll(/const KEEP = \{ flexShrink: 0, whiteSpace: 'nowrap' \} as const;/g)].length, 1);
  assert.equal([...today.matchAll(/style=\{KEEP\}|\.\.\.KEEP\b/g)].length, 1, 'the pill keeps its width');
  const section = source('src/components/Cognition.tsx');
  assert.match(section, /<strong style=\{\{ whiteSpace: 'nowrap' \}\}>\{title\}<\/strong>/);
  assert.match(section, /<span style=\{\{ display: 'flex', flexWrap: 'wrap', columnGap: 8, alignItems: 'baseline', flex: 1, minWidth: 0 \}\}>/, 'a long subtitle goes under the title, not beside it');
  const memory = source('src/components/CerebMemory.tsx');
  assert.match(memory, /<td style=\{\{ overflowWrap: 'anywhere' \}\}>\{keyText\(txt\(row\.key\)\)\}<\/td>/, 'a long identity key never covers the button beside it');
});

test('a mechanism this page does not know keeps the words of the gateway, and none is lost', async () => {
  const bundle = await build({
    stdin: { contents: `export { grouped, SWITCH_GROUPS } from './src/components/CerebSwitches.tsx';`, resolveDir: resolve(import.meta.dirname, '..') },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
    plugins: [{ name: 'ui-kit-stub', setup(b) {
      b.onResolve({ filter: /^\.\/ui$/ }, () => ({ path: 'ui', namespace: 'test-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({ contents: 'export const Bar = () => null; export const Btn = () => null; export const Metric = () => null; export const Pill = () => null;' }));
    } }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  const groups = module.exports.grouped([{ key: 'goals', label: 'buts propres' }, { key: 'neuf', label: 'memoire neuve', rhythm: 'chaque periode' }]);
  assert.deepEqual(groups.map(group => [group.title, group.rows.map(row => row.label)]), [['Initiatives', ['Se fixer des buts']], ['Autres', ['mémoire neuve']]]);
  assert.equal(groups[1].rows[0].detail, 'chaque période');
});

test('the points to watch send the operator where each one is settled', () => {
  const screen = source('src/screens/Cereb.tsx');
  assert.match(screen, /navigate\('cereb', undefined, \{ tab: 'aujourdhui', focus: 'safety' \}\)/);
  assert.match(screen, /item\.target === 'planning'\) chooseTab\('aujourdhui'\)/, 'the proposals are answered on Aujourd\'hui');
  assert.match(screen, /watchItems\(/);
  assert.match(screen, /stackStatus\(/);
  assert.match(source('src/components/SettingsCereb.tsx'), /#\/cereb\?tab=aujourdhui&focus=safety/);
});

test('what waits for the operator is where the link lands, with its answers', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  assert.match(admin, /<section id="cereb-pending"/);
  assert.match(admin, /getElementById\('cereb-pending'\)\?\.scrollIntoView/);
  const schedule = source('src/components/CerebSchedule.tsx');
  assert.match(schedule, /query\.get\('focus'\) === 'held'/);
  assert.ok(schedule.indexOf('id="cereb-held"') < schedule.indexOf('id="cereb-jobs"'), 'the proposals come before the background work');
  const held = source('src/components/CerebHeld.tsx');
  for (const decision of ['applique', 'encourager', 'ecarter']) assert.ok(held.includes(`answer(goal, '${decision}')`), decision);
  // One component on both pages: what waits for the person comes first on each.
  for (const page of ['src/components/CerebToday.tsx', 'src/components/CerebSchedule.tsx']) assert.match(source(page), /<CerebHeld goals=\{held\} after=/, page);
  const today = source('src/components/CerebToday.tsx');
  assert.ok(today.indexOf('id="today-held"') < today.indexOf('id="today-goals"'));
});

test('a refused call opens, says why and what can be decided, and a tool to allow is chosen, never typed', () => {
  const admin = source('src/components/CerebAdmin.tsx');
  assert.match(admin, /view\.refusals/, 'the whole journal of refusals, not only what waits');
  for (const field of ['row.meaning', 'row.why', 'row.args', 'row.advice', 'row.asked_by']) assert.ok(admin.includes(field), field);
  assert.match(admin, /const decidable = row\.state === 'ouvert' \|\| row\.state === 'classe';/, 'a closed refusal offers no button');
  assert.match(admin, /asArr<Json>\(view\.tools\)/);
  assert.doesNotMatch(admin, /placeholder="outil \(ex\. run_shell\)"/);
});

test('every goal, idea and subject of study can be encouraged or discouraged', () => {
  for (const [file, id] of [['CerebToday.tsx', 'goal.id'], ['CerebToday.tsx', 'idea.id'], ['CerebSchedule.tsx', 'row.answers_to']]) {
    assert.match(source(`src/components/${file}`), new RegExp(`<Encourage id=\\{(txt\\()?${id.replace('.', '\\.')}`), `${file} ${id}`);
  }
});

test('the schedule shows what Cereb will do next, before the periodic work, and promises no task', () => {
  const schedule = source('src/components/CerebSchedule.tsx');
  assert.match(schedule, /planned\.map\(/);
  assert.ok(schedule.indexOf('id="cereb-plan"') < schedule.indexOf('id="cereb-jobs"'), 'the plan comes before the background work');
  assert.ok(schedule.indexOf('id="cereb-held"') < schedule.indexOf('id="cereb-plan"'), 'what waits for the person comes before what Cereb does alone');
  assert.match(source('src/screens/Tasks.tsx'), /ready && !visible\.length && !query && owner !== 'person' \? null/, 'no empty card above the plan');
  assert.doesNotMatch(schedule, /turns a goal into a task/, 'no goal ever became a Strata task');
  const board = source('src/lib/use-board.ts');
  for (const field of ['planned', 'recent']) assert.ok(board.includes(`agenda?.${field} ?? shared.${field}`), `${field}: a reading that failed keeps the last one`);
  assert.match(source('src/components/CerebAdmin.tsx'), /trial\.rest/, 'a mechanism at rest says until when');
});

test('a size is said in the units of the page', async () => {
  const bundle = await build({ stdin: { contents: `export { gb, fileSize } from './src/lib/format.ts'; export { bytesLabel, speedLabel } from './src/lib/files.ts'; export { setTranslationLanguage } from './src/lib/i18n.ts';`, resolveDir: resolve(import.meta.dirname, '..') },
    bundle: true, write: false, format: 'cjs', platform: 'node' });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  const { gb, fileSize, bytesLabel, speedLabel, setTranslationLanguage } = module.exports;
  assert.deepEqual([gb(7.4), fileSize(2048), bytesLabel(7.4e9), speedLabel(2.5e6)], ['7.4 GB', '2.0 MB', '7.4 GB', '2.5 MB/s']);
  await setTranslationLanguage('fr');
  assert.deepEqual([gb(7.4), fileSize(2048), bytesLabel(7.4e9), speedLabel(2.5e6)], ['7,4 Go', '2,0 Mo', '7,4 Go', '2,5 Mo/s']);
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
