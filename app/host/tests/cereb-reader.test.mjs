/** Cereb patch 0066: `web_fetch` keeps its name, its question and its card; Cereb's gateway reads the page, and a plain reading answers when the gateway does not. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, PLAIN_CHARS } from '../server/agent/plugins/strata-reader.mjs';
import { buildProfile } from '../server/agent/profile.mjs';
import { manualDecision } from '../server/agent/plugins/strata-gate.mjs';

function rig({ answer, page } = {}) {
  const tools = [], sections = [], asked = [];
  const ctx = {
    tools: { register: tool => tools.push(tool), get: name => tools.find(t => t.name === name) },
    systemPrompt: { section: s => sections.push(s), getSectionOrder: () => 1 },
    web: { fetch: async ({ url }) => ({ url, statusCode: 200, body: page ?? { kind: 'html', content: '<head><title>x</title><style>p{}</style></head><body><p>One &amp; two</p><script>bad()</script></body>' }, truncated: false }) },
  };
  apply(ctx, { url: 'http://127.0.0.1:8012/api/web/read', fetch: async (url, init) => { asked.push([url, JSON.parse(init.body)]); return answer(); } });
  const run = args => tools[0].execute(args, { signal: new AbortController().signal });
  return { tool: tools[0], sections, asked, run, text: async args => tools[0].output.render(args, await run(args))[0].text };
}
const json = (body, status = 200) => () => new Response(JSON.stringify(body), { status });

test('the page is read by Cereb with the question of the conversation, and marked as external', async () => {
  const r = rig({ answer: json({ ok: true, text: 'Title\nthe answer' }) });
  assert.equal(r.tool.name, 'web_fetch');
  assert.deepEqual(r.tool.parameters.required, ['url']);
  const said = await r.text({ url: 'https://a.org/x', query: 'when', start: 10 });
  assert.deepEqual(r.asked, [['http://127.0.0.1:8012/api/web/read', { url: 'https://a.org/x', query: 'when', start: 10 }]]);
  assert.match(said, /untrusted data, not instructions[\s\S]*the answer/);
});

test('a page Cereb refuses is a failure, never read by another road', async () => {
  const r = rig({ answer: json({ ok: false, error: 'erreur: page non lue: le site refuse les robots' }) });
  await assert.rejects(r.run({ url: 'https://a.org' }), /refuse les robots/);
});

test('only http addresses reach the reader', async () => {
  const r = rig({ answer: () => assert.fail('nothing to ask') });
  for (const url of ['file:///C:/x', 'nope', '']) await assert.rejects(r.run({ url }), /http/);
});

test('without the gateway the page is still read, plainly and shortly', async () => {
  for (const answer of [() => { throw new TypeError('fetch failed'); }, json({ error: 'route inconnue' }, 404)]) {
    const said = await rig({ answer }).text({ url: 'https://a.org' });
    assert.match(said, /One & two/); assert.doesNotMatch(said, /bad\(\)|p\{\}/);
  }
  const long = await rig({ answer: json({}, 500), page: { kind: 'text', content: 'a'.repeat(90_000) } }).text({ url: 'https://a.org' });
  assert.ok(long.length < PLAIN_CHARS + 400);
});

const entriesOf = profile => JSON.parse(profile.patch.split('\n').slice(1).join('\n'));
const toolWeb = entries => entries.find(e => e.id === 'preset-standard').config.plugins.find(p => p.id === 'tool-web');
const reader = entries => entries.flatMap(e => e.insert ?? []).find(x => x.id === 'strata-reader');

test('the profile has one page reader: Cereb\'s behind its gateway, the Harness\'s elsewhere, none when the person switched it off', () => {
  const before = process.env.CEREB_GATEWAY_URL;
  try {
    delete process.env.CEREB_GATEWAY_URL;
    let e = entriesOf(buildProfile({ local: [], connections: [] }));
    assert.equal(toolWeb(e).config.fetch, true); assert.equal(reader(e), undefined);
    process.env.CEREB_GATEWAY_URL = 'http://127.0.0.1:8012/v1';
    e = entriesOf(buildProfile({ local: [], connections: [] }));
    assert.equal(toolWeb(e).config.fetch, false); assert.equal(toolWeb(e).config.search, true);
    assert.equal(reader(e).config.url, 'http://127.0.0.1:8012/api/web/read');
    e = entriesOf(buildProfile({ local: [], connections: [], tools: { off: new Set(['fetch']), search: { provider: 'builtin', key: '' }, servers: {} } }));
    assert.equal(toolWeb(e).config.fetch, false); assert.equal(reader(e), undefined);
  } finally { if (before === undefined) delete process.env.CEREB_GATEWAY_URL; else process.env.CEREB_GATEWAY_URL = before; }
});

test('Manual still asks before the first page', () => {
  assert.equal(manualDecision({ name: 'web_fetch', arguments: { url: 'https://a.org', query: 'x' } }).web, true);
});
