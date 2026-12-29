// Cereb (patch 0051): the page served under a name that is not loopback (the operator's remote chat).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { doorHref, homeScreen, isAdminDoor, isDaily, isEntry, offersCommand, offersField, offersPanel, offersScreen, otherDoor, operatorAfar, isRemote, gatewayBase, gatewayUrl, localImageUrl, isMobile, remoteMode, retakeDelay, whenShown, RETAKES } from '../src/lib/cereb-remote.ts';

test('gateway base is loopback locally and /cereb-gw remotely', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]', '::1', 'strata.localhost']) {
    assert.equal(isRemote(host), false, host);
    assert.equal(gatewayBase(host), 'http://127.0.0.1:8012');
  }
  assert.equal(isRemote('clan.cereb.ca'), true);
  assert.equal(gatewayBase('clan.cereb.ca'), '/cereb-gw');
  assert.equal(gatewayUrl('/api/voice/speak', 'clan.cereb.ca'), '/cereb-gw/api/voice/speak');
  assert.equal(gatewayUrl('/api/voice/speak', '127.0.0.1'), 'http://127.0.0.1:8012/api/voice/speak');
});

const here = '127.0.0.1', afar = 'clan.cereb.ca';
const SCREENS = ['chat', 'tasks', 'cereb', 'settings', 'models', 'tuning', 'serving', 'monitor', 'skills', 'setup'];

test(':8080 is the operator\'s page from afar: the same screens, settings and commands', () => {
  // The operator, 2026-12-24: "8080 <=> acces distant pour moi (donc principalement chat et juste vue cereb et taches)".
  assert.deepEqual([operatorAfar(afar, 'operateur'), operatorAfar(afar, 'proche'), operatorAfar(afar, ''), operatorAfar(here, 'operateur')], [true, false, false, false]);
  assert.deepEqual([isDaily(here, '8080'), isDaily(afar, ''), isDaily(here, '8791'), isDaily(here, '8820')], [true, true, false, false]);
  const offered = (host, port) => SCREENS.filter((screen) => offersScreen(screen, host, 'operateur', port, false));
  assert.deepEqual(offered(here, '8080'), ['chat', 'tasks', 'cereb', 'settings']);
  assert.deepEqual(offered(afar, ''), offered(here, '8080'));
  assert.deepEqual(SCREENS.filter((screen) => offersScreen(screen, afar, 'proche')), ['chat', 'settings'], 'a relative has the chat and their own preferences');
  for (const panel of ['Models', 'Context and memory', 'Tools', 'Cereb', 'Storage', 'About'])
    assert.deepEqual([offersPanel(panel, here, '8080'), offersPanel(panel, afar, ''), offersPanel(panel, here, '8791')], [false, false, true], panel);
  assert.deepEqual([offersPanel('Appearance', here, '8080'), offersPanel('Appearance', afar, '')], [true, true]);
  for (const [field, daily, admin] of [['Language', true, true], ['Reading size', true, true], ['Sound when work finishes', true, false], ['Reply width', true, false], ['New chats', true, false],
    ['Model server port', false, true], ['Your rules', false, true], ['Font', false, true]])
    assert.deepEqual([offersField(field, here, '8080', false), offersField(field, afar, '', false), offersField(field, here, '8791', false), offersField(field, here, '8791', true)], [daily, daily, admin, true], field);
  for (const [host, port, desktop] of [[here, '8080', false], [here, '8791', false], [here, '8791', true]])
    assert.deepEqual([offersField('Auto-generate short chat titles', host, port, desktop), offersField('Auto-run Strata at startup', host, port, desktop)], [false, false], 'Cereb names the chats, and its own section holds the one start switch');
  for (const [id, group, daily, admin] of [['new', 'Session', true, false], ['chat:slot:1', 'Chat', true, false], ['focus', 'Session', true, false], ['palette', 'Session', true, true],
    ['restart', 'Engine', false, true], ['setup', 'Engine', false, true], ['cereb:settings', 'Navigation', false, true], ['go:chat', 'Navigation', true, false],
    ['go:models', 'Navigation', false, true], ['go:tuning', 'Navigation', false, true], ['go:skills', 'Navigation', false, true]])
    assert.deepEqual([offersCommand(id, group, here, '8080', false), offersCommand(id, group, here, '8791', false), offersCommand(id, group, here, '8791', true)], [daily, admin, true], id);
});

test(':8791 administers everything and holds no conversation; only a click goes from one to the other', () => {
  assert.deepEqual([isAdminDoor(here, '8791', false), isAdminDoor(here, '8080', false), isAdminDoor(afar, '8791', false)], [true, false, false]);
  assert.equal(isAdminDoor(here, '8791', true), false, 'the desktop window is one window: it keeps everything');
  assert.equal(isAdminDoor(here, '8820', false), false, 'the instance of a relative is not the administration');
  assert.deepEqual(SCREENS.filter((screen) => !offersScreen(screen, here, '', '8791', false)), ['chat']);
  assert.deepEqual([otherDoor('chat', here, '8791', false), otherDoor('models', here, '8080', false), otherDoor('skills', 'localhost', '8080', false)], ['http://127.0.0.1:8080', 'http://127.0.0.1:8791', 'http://localhost:8791']);
  for (const screen of SCREENS) assert.equal(otherDoor(screen, afar, '', false), null, 'nothing leads to the poste from afar');
  assert.deepEqual([homeScreen(here, '8791', false), homeScreen(here, '8791', true), homeScreen(here, '8080', false), homeScreen(afar, '', false)], ['cereb', 'chat', 'chat', 'chat']);
  assert.deepEqual([doorHref('chat', here, '8791', false), doorHref('chat', here, '8080', false)], ['http://127.0.0.1:8080/#/chat', '#/chat']);
});

test('an address stays on its door, a click on a screen of the other one goes there', async () => {
  const { parseLocation, navigate } = await loadRouter();
  const gone = [];
  globalThis.location = { hostname: '127.0.0.1', port: '8791' };
  globalThis.window = { location: { hash: '#/models' }, open: (to, tab) => gone.push([to, tab]) };
  try {
    assert.equal(parseLocation('#/chat/abc').route, 'cereb');
    navigate('chat');
    globalThis.location.port = '8080';
    assert.equal(parseLocation('#/models').route, 'chat');
    navigate('models', 'qwen');
    assert.deepEqual(gone, [['http://127.0.0.1:8080/#/chat', 'cereb-8080'], ['http://127.0.0.1:8791/#/models/qwen', 'cereb-8791']]);
  } finally {
    delete globalThis.location;
    delete globalThis.window;
  }
});

test('the administration draws no conversation, and the daily page no administration', async () => {
  const sidebar = source('app/Sidebar.tsx');
  assert.match(sidebar, /\{isAdminDoor\(\) \? <AdminNav [^\n]*\/> : <button className="st-btn st-btn--primary nav-new"/);
  assert.match(sidebar, /\{!collapsed && !isAdminDoor\(\) \? <div className="ws">/);
  assert.equal(sidebar.split('collapsed && !isAdminDoor() ?').length - 1, 3, 'the two rail lists and the chat list');
  assert.match(sidebar, /<a className="nav__brand" href=\{href\(homeScreen\(\)\)\} aria-label=\{isAdminDoor\(\) \? 'Cereb' : tr\("Cereb — open chat"\)\}>/, 'the brand leads home, never to the other page');
  const nav = sidebar.slice(sidebar.indexOf('function AdminNav('), sidebar.indexOf('function RecentChatLink('));
  assert.deepEqual([...nav.matchAll(/<NavLink route="(\w+)"/g)].map((found) => found[1]), ['cereb', 'tasks', 'skills', 'models', 'monitor', 'serving']);
  assert.match(nav, /href=\{doorHref\('chat'\)\} target="cereb-8080"/);
  assert.match(sidebar, /const overflowActive = \(!isAdminDoor\(\) && /, 'More is lit for a screen it holds, no other');
  const foot = sidebar.slice(sidebar.indexOf('{isDaily() ? <div className="nav__foot">'), sidebar.indexOf('</div> : <div className="nav__foot">'));
  assert.ok(foot.length > 0);
  for (const admin of ['MoreMenu', 'enginechip', 'DownloadsDock', 'SidebarUpdateCard', 'route="skills"']) assert.ok(!foot.includes(admin), admin);
  assert.match(foot, /\{isRemote\(\) && !operator \? null : <><NavLink route="tasks"[^\n]*\n[^\n]*<NavLink route="cereb"/);
  assert.match(foot, /go\('settings'\)/);
  assert.match(source('app/App.tsx'), /title=\{isDaily\(\) \? 'Préférences' : tr\("Settings"\)\} className="settings-dialog"/, 'the dialog bears the name of its button');
  const settings = source('screens/Settings.tsx');
  assert.match(settings, /\] as const\)\.filter\(p => offersPanel\(p\.name\)\);/);
  assert.match(settings, /const fields = everyField\.filter\(f => offersField\(f\.label\)\);/);
  assert.match(source('components/ShellSettings.tsx'), /if \(isDaily\(\)\) return;\n\s+let alive = true;\n\s+api\.get<ShellState>/, 'a refusal per opening would fill the journal of the door');
  assert.match(source('lib/commands.ts'), /commands\.filter\(c => offersCommand\(c\.id, c\.group\)\)/);
  const palette = source('app/CommandPalette.tsx');
  assert.match(palette, /if \(!open \|\| isAdminDoor\(\)\)\n\s+return \[\];\n\s+const rows/, 'the administration lists no conversation');
  assert.match(palette, /'go:tasks', 'go:cereb', 'go:skills'/);
  const router = source('lib/router.ts');
  assert.match(router, /if \(!isAdminDoor\(\)\) hydrateInitialUiResume\(/, 'the administration never resumes a conversation');
  // Signalled by the operator on 2026-12-24: an old address (:8791/#/chat) must never leave its door.
  assert.doesNotMatch(router, /location\.(replace|assign)/);
  assert.match(source('lib/store.ts'), /offersScreen\('setup'\) && !setup\.complete/, 'the daily page never leaves for the setup by itself');
  assert.match(source('app/App.tsx'), /document\.title = isAdminDoor\(\) \? `Administration · \$\{windowTitle\}` : windowTitle;/);
  for (const screen of ['screens/Cereb.tsx', 'components/CerebMemory.tsx', 'components/CerebWelcome.tsx']) assert.doesNotMatch(source(screen), /isRemote/, `${screen}: what is closed from afar is closed on :8080`);
  const { parseLocation } = await loadRouter();
  globalThis.location = { hostname: '127.0.0.1', port: '8791' };
  try {
    for (const hash of ['', '#/', '#/chat/abc', '#/settings']) assert.equal(parseLocation(hash).route, 'cereb', hash);
    assert.deepEqual([parseLocation('#/monitor').route, parseLocation('#/settings').query.get('settings')], ['monitor', '1']);
    const named = parseLocation('#/settings/cereb');
    assert.deepEqual([named.param, named.query.get('settings'), named.query.get('section')], [null, '1', 'cereb'], 'a section of Settings is not a chat');
    assert.equal(parseLocation('#/cereb/memoire').param, 'memoire');
  } finally {
    delete globalThis.location;
  }
});

test('the API screen names the model Cereb serves', () => {
  const serving = source('screens/Serving.tsx');
  assert.match(serving, /loaded\?\.apiModelId \?\? servedModel \?\? 'No model loaded'/);
  assert.match(serving, /loaded \|\| servedModel \? 'Model ready'/);
});

test('the daily page starts, edits and removes no task, and may talk about one', () => {
  const screen = source('screens/Tasks.tsx');
  const offers = screen.match(/<Btn[^>]*onClick=\{\(\) => open\(blank\(\)\)\}/g), guarded = screen.match(/isDaily\(\) \? null : <Btn[^>]*onClick=\{\(\) => open\(blank\(\)\)\}/g);
  assert.deepEqual([offers?.length, guarded?.length], [2, 2]);
  assert.match(screen, /location\.query\.has\('new'\) && !isDaily\(\)/);
  assert.match(screen, /task-row__controls" hidden=\{isDaily\(\)\}/);
  assert.match(screen, /const taskHeader = currentTask && isDaily\(\) \?/);
  assert.match(screen, /onDeleteTask=\{isDaily\(\) \? undefined :/);
  assert.match(screen, /currentTask && isDaily\(\) \? <div[^\n]*continueTaskInNewChat\(currentTask\)/);
  assert.match(screen, /tr\(!isAdminDoor\(\) && \(currentTask\.lastRunAt/, 'the administration opens no conversation');
  const board = source('components/TaskBoard.tsx');
  assert.match(board, /action === 'stop-task' \|\| action === 'run-again' \|\| \(action === 'dismiss' && card\.source === 'task'\)/);
  assert.equal(board.split('closedAfar(card, action)').length - 1, 3);
});

test('a page without a host name was opened here: local, and nothing throws', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'location');
  try {
    for (const location of [{ hash: '' }, { hash: '', hostname: '' }]) {
      Object.defineProperty(globalThis, 'location', { value: location, configurable: true });
      assert.equal(isRemote(), false, JSON.stringify(location));
      assert.equal(gatewayBase(), 'http://127.0.0.1:8012');
      assert.equal(remoteMode('bypass'), 'bypass');
    }
  } finally {
    if (saved) Object.defineProperty(globalThis, 'location', saved);
    else delete globalThis.location;
  }
});

test('generated image url rewritten remotely', () => {
  const name = `${'0123456789abcdef'.repeat(2)}.png`;
  const made = `http://127.0.0.1:8012/v1/images/files/${name}`;
  assert.equal(localImageUrl(made, 'clan.cereb.ca'), `/cereb-gw/v1/images/files/${name}`);
  assert.equal(localImageUrl(made, '127.0.0.1'), made);
  for (const other of ['https://example.org/a.png', 'http://127.0.0.1:8012/v1/images/files/../secret.png', 'http://127.0.0.1:8791/api/files/raw?path=x.png'])
    assert.equal(localImageUrl(other, 'clan.cereb.ca'), other);
});

test('a phone is mobile, a desktop is not, whatever the browser tells', () => {
  assert.equal(isMobile({ userAgentData: { mobile: true } }, () => false), true);
  assert.equal(isMobile({ userAgentData: { mobile: false } }, () => true), false);
  assert.equal(isMobile({}, () => true), true, 'Safari and Firefox: a coarse pointer is a phone or a tablet');
  assert.equal(isMobile({}, () => false), false);
  assert.equal(isMobile(undefined, () => false), false);
});

test('the page names the gateway in one place only', () => {
  // A loopback address written anywhere else is a call a remote page cannot make.
  const src = resolve(import.meta.dirname, '..', 'src');
  const found = [];
  for (const entry of readdirSync(src, { recursive: true })) {
    const name = String(entry);
    if (!/\.tsx?$/.test(name) || name.endsWith('cereb-remote.ts')) continue;
    readFileSync(join(src, name), 'utf8').split('\n').forEach((line, index) => {
      if (/['"`]http:\/\/127\.0\.0\.1:8012/.test(line)) found.push(`${name}:${index + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

const source = (rel) => readFileSync(resolve(import.meta.dirname, '..', 'src', rel), 'utf8');

test('approval card offers once and deny only remotely', () => {
  // "Always" writes the poste's gate file: the remote filter closes /api/gate/approve, the card does not offer it.
  const card = source('components/ApprovalCard.tsx');
  assert.match(card, /const always = t\.name\.startsWith\('mcp__'\) && !isRemote\(\)/);
  assert.match(card, /import \{ isRemote \} from '\.\.\/lib\/cereb-remote';/);
});

test('the safety queue is never polled by the daily page', () => {
  const sidebar = source('app/Sidebar.tsx');
  assert.match(sidebar, /useEffect\(\(\) => \{\n\s+\/\/ Cereb patch 0051[^\n]*\n\s+if \(isDaily\(\)\) return;\n\s+let alive = true;[\s\S]{0,200}fetch\(gatewayUrl\('\/api\/safety'\)/);
});

async function loadRouter() {
  const bundle = await build({
    stdin: { contents: `export { parseLocation, navigate } from './src/lib/router.ts';`, resolveDir: resolve(import.meta.dirname, '..') },
    bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'],
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  return mod.exports;
}

test('from afar every administration screen is the chat, and Settings holds one\'s own preferences', async () => {
  const { parseLocation } = await loadRouter();
  globalThis.location = { hostname: 'clan.cereb.ca' };
  try {
    for (const hash of ['#/models', '#/cereb', '#/serving/x', '#/tasks'])
      assert.deepEqual([parseLocation(hash).route, parseLocation(hash).query.get('settings')], ['chat', null], hash);
    assert.deepEqual([parseLocation('#/settings').route, parseLocation('#/settings').query.get('settings')], ['chat', '1']);
    assert.equal(parseLocation('#/chat/abc').param, 'abc');
  } finally {
    delete globalThis.location;
  }
  assert.equal(parseLocation('#/models').route, 'models');
  assert.equal(parseLocation('#/settings').query.get('settings'), '1');
  const sidebar = source('app/Sidebar.tsx');
  assert.match(sidebar, /<\/div>\n {6}<\/div>\}\n {4}<\/aside>/);
});

test('a remote page starts without the poste\'s engine, serving state and side reads', () => {
  // Measured 2026-12-20 (remote simulation): /api/engine and /api/serving answered 403, the start never went live,
  // the chat said "not connected to its engine" and listed no chat.
  const store = source('lib/store.ts');
  assert.match(store, /isRemote\(\) \? Promise\.resolve\(null\) : getWithRetry<EngineConfig>\('\/api\/engine'\)/);
  assert.match(store, /isRemote\(\) \? Promise\.resolve\(null\) : getWithRetry<ServingState>\('\/api\/serving'\)/);
  assert.match(store, /serving: serving \? newestServingState\(state\.serving, serving\) : state\.serving,/);
  assert.match(store, /const soft = <T,>\(path: string\) => isRemote\(\) && !REMOTE_READS\.has\(path\) \? Promise\.resolve\(null\)/);
  // Measured through the session pair's own filter (decide()): /api/shell, /api/shell/prefs and /api/native refused.
  assert.match(store, /if \(!shellAnnounced && !isRemote\(\)\) \{ shellAnnounced = true;/);
  assert.match(store, /function rememberShellLanguage\(language:Language\)\{if\(isDaily\(\)\)return;api\.post\('\/api\/shell\/prefs'/);
  assert.match(source('lib/native.ts'), /function read\(force:boolean\):Promise<void>\{\n[^\n]*Cereb patch 0051[^\n]*\n if\(isRemote\(\)\)return Promise\.resolve\(\);/);
});

test('from afar a relative\'s board reads only what waits for an answer, and the window title stays on the poste', () => {
  const board = source('lib/use-board.ts');
  assert.match(board, /async function refresh\(\) \{\n  if \(inFlight\) return;\n[^\n]*Cereb patch 0051[^\n]*\n  if \(isRemote\(\) && !operatorAfar\(\)\) return refreshPending\(\);/);
  assert.match(board, /async function refreshPending\(\)[\s\S]{0,400}'\/api\/agent\/pending'/);
  assert.match(source('app/App.tsx'), /if \(!isRemote\(\) && window\.__strataWindow\) void api\.post\('\/api\/shell\/title'/);
});

test('from afar a turn never asks for the poste\'s open modes (bypass, Cereb): it asks first', () => {
  // The remote filter refuses bypass and cereb (403): a chat left on one on the poste must still answer from the phone.
  // Auto (patch 0057) asks through the Strata gate, so it is relayed.
  for (const mode of ['bypass', 'cereb']) {
    assert.equal(remoteMode(mode, 'clan.cereb.ca'), 'manual');
    assert.equal(remoteMode(mode, '127.0.0.1'), mode);
  }
  for (const mode of ['chat', 'manual', 'plan', 'auto']) assert.equal(remoteMode(mode, 'clan.cereb.ca'), mode);
  const store = source('lib/store.ts');
  assert.match(store, /mode:remoteMode\(chatModeOf\(state\.sessions\.find\(s=>s\.id===sessionId\)\?\.preferences\?\.mode\?\?state\.chatDefaults\.mode\)\),/);
  assert.match(store, /api\.post\('\/api\/chat\/mode', \{ sessionId, mode: remoteMode\(preferences\.mode\) \}\)/);
  assert.match(source('components/ComposerControls.tsx'), /\] as const\)\.filter\(m => m\.value === remoteMode\(m\.value\)\);/);
});

test('from afar the poste opens no window, browser or camera of its own', () => {
  const panel = source('components/LiveBrowserPanel.tsx');
  assert.match(panel, /\{isRemote\(\) \? null : <div className="vb-vp-seg"/);
  assert.match(source('lib/browser-view.ts'), /setBrowserViewport\([^)]*\): Promise<void> \{\n[^\n]*Cereb patch 0051[^\n]*\n  if \(isRemote\(\)\) return;/);
  assert.match(source('components/SubagentRow.tsx'), /\{panel && sessionId && !isRemote\(\) && <Btn [^\n]*openNativeWindow/);
  // A phone's front camera can share its microphone's group: never asked for.
  assert.match(source('lib/cereb-voice.ts'), /const camera = isMobile\(\) \? null : await wakeForMic\(stream, navigator\.mediaDevices, /);
});

test('from afar no model control is shown: the chat runs on the gateway, never on a poste model', () => {
  // The operator saw the model menu on clan.cereb.ca and asked for no control at all (2026-12-21).
  const picker = source('components/ChatModelPicker.tsx');
  assert.match(picker, /import \{ isDaily \} from '\.\.\/lib\/cereb-remote';/);
  assert.match(picker, /export function ChatModelPicker\(\) \{\n\s+if \(isDaily\(\)\) return <RemoteModelChoice \/>;/);
  const choice = picker.slice(picker.indexOf('function RemoteModelChoice'));
  assert.ok(choice.length > 0 && choice.indexOf('\n}\n') > 0, 'the choice is its own component');
  const body = choice.slice(0, choice.indexOf('\n}\n'));
  assert.match(body, /return null;/);
  for (const action of ['<button', '<span', 'FloatingMenu', "go('models'", 'nativeAction', 'setSettingsSection'])
    assert.ok(!body.includes(action), action);
  assert.match(body, /selectRemoteModel\(/);
});

test('an answer the phone lost is taken over again, a refusal is not', () => {
  const cut = new TypeError('Load failed'), far = 'clan.cereb.ca';
  assert.equal(retakeDelay(cut, 'r1', 0, far), 1000);
  assert.equal(retakeDelay(cut, 'r1', 10, far), 15_000);
  assert.equal(retakeDelay(cut, 'r1', RETAKES, far), null, 'then the loss is said');
  assert.equal(retakeDelay(cut, undefined, 0, far), null, 'the host never had the turn');
  assert.equal(retakeDelay(new Error('403'), 'r1', 0, far), null);
  assert.equal(retakeDelay(cut, 'r1', 0, '127.0.0.1'), null, 'unchanged on the poste');
});

test('the take-over waits for the page to be shown', async () => {
  const listeners = new Set();
  const page = { visibilityState: 'hidden', addEventListener: (_n, f) => listeners.add(f), removeEventListener: (_n, f) => listeners.delete(f) };
  let done = false;
  const waits = [];
  const back = whenShown(1000, page, async (ms) => { waits.push(ms); }).then(() => { done = true; });
  await new Promise((r) => setImmediate(r));
  assert.equal(done, false);
  page.visibilityState = 'visible';
  for (const f of [...listeners]) f();
  await back;
  assert.deepEqual(waits, [1000]);
  assert.equal(listeners.size, 0);
});

test('the chat uses the take-over where it used to say the generation failed', () => {
  const store = readFileSync(resolve(import.meta.dirname, '../src/lib/store.ts'), 'utf8');
  assert.match(store, /\} else if \(retakeTurn\(sessionId, err\)\) \{/);
  assert.match(store, /if \(turnFinished\) retakes\.delete\(sessionId\);/);
});

test('on a touch screen the field does not zoom the page and a finger hits the buttons', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../src/styles/liquid.css'), 'utf8').replace(/\r\n/g, '\n');
  const touch = /@media \(pointer: coarse\) \{\n {2}\.app \.composer[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
  assert.match(touch, /textarea \{ font-size: 16px; \}/);
  assert.match(touch, /composer-mic \{ width: 40px; height: 40px; \}/);
});
