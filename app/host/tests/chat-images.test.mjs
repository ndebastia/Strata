// Cereb (patch 0040): a picture Cereb made is shown in the chat; nothing is fetched from another computer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const PICTURE = 'http://127.0.0.1:8012/v1/images/files/ecf3089ea7895b702cad85236524aa4e.png';

async function load() {
  const bundle = await build({
    stdin: { contents: `import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { Markdown } from './src/components/Markdown.tsx'; export { imagePlan, generatedImageUrl, generatedMedia } from './src/lib/markdown-images.ts'; export const render = (text) => renderToStaticMarkup(React.createElement(Markdown, { text, imageSession: 'chat-1' }));`, resolveDir: root },
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', external: ['katex', 'katex/dist/katex.min.css'],
    plugins: [{ name: 'copy-control-stub', setup(b) {
      b.onResolve({ filter: /^\.\/ui$/ }, () => ({ path: 'ui', namespace: 'test-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({ contents: 'export const IconBtn = () => null; export const Btn = () => null; export const Icon = () => null; export const Dialog = () => null;' }));
    } }],
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  return mod.exports;
}

test('the gateway picture named by an image_generate result is found', async () => {
  const { generatedImageUrl } = await load();
  const result = `image enregistree: C:\\sources\\cereb\\data\\images\\a.png\naffichage: ${PICTURE}\nduree: 18 s`;
  assert.equal(generatedImageUrl(result), PICTURE);
  assert.equal(generatedImageUrl('erreur: generation refusee (503)'), null);
  assert.equal(generatedImageUrl(undefined), null);
});

test('a Markdown picture at that exact gateway address renders as an <img>', async () => {
  const { render, imagePlan } = await load();
  assert.deepEqual(imagePlan(PICTURE), { kind: 'img', src: PICTURE });
  assert.match(render(`![phare](${PICTURE})`), /<img [^>]*src="http:\/\/127.0.0.1:8012\/v1\/images\/files\/ecf3/);
});

test('any other address stays a link: another host, another port, another path, a query', async () => {
  const { imagePlan } = await load();
  for (const href of [
    'http://example.com:8012/v1/images/files/ecf3089ea7895b702cad85236524aa4e.png',
    'http://127.0.0.1:8095/v1/images/files/ecf3089ea7895b702cad85236524aa4e.png',
    'http://127.0.0.1:8012/v1/images/files/secret.png',
    `${PICTURE}?x=1`,
    `https://127.0.0.1:8012/v1/images/files/ecf3089ea7895b702cad85236524aa4e.png`,
  ]) assert.deepEqual(imagePlan(href), { kind: 'link', href }, href);
});

test("the pictures of a turn's finished tools become its media, once each, with the prompt as caption", async () => {
  const { generatedMedia } = await load();
  const result = `image enregistree: C:\\x.png\naffichage: ${PICTURE}\nduree: 11 s`;
  assert.deepEqual(generatedMedia([
    { state: 'done', result, args: { prompt: 'un phare au crepuscule' } },
    { state: 'done', result, args: { prompt: 'le meme' } },
    { state: 'running', result },
    { state: 'done', result: 'erreur: generation refusee (503)' },
  ]), [{ kind: 'image', src: PICTURE, title: 'Cereb', caption: 'un phare au crepuscule' }]);
  assert.deepEqual(generatedMedia(undefined), []);
});

test("the chat shows them with the message media, even when the turn's tools are grouped", async () => {
  const chat = await readFile(resolve(root, 'src/screens/Chat.tsx'), 'utf8');
  assert.match(chat, /<ChatMedia items=\{\[\.\.\.\(m\.media \?\? \[\]\), \.\.\.generatedMedia\(m\.tools\)\]\}/);
});

test('a small picture keeps its own size: never stretched to the column', async () => {
  const css = await readFile(resolve(root, 'src/styles/app.css'), 'utf8');
  assert.match(css, /\.chat-media__image img \{ height: auto; max-height: none; width: auto; max-width: 100%; margin-inline: auto; \}/);
});

test('from afar, a picture Cereb made is shown through the page origin, once', async () => {
  // Cereb patch 0051: a phone cannot reach the gateway's loopback address; the remote filter relays /cereb-gw.
  const { imagePlan, generatedMedia } = await load();
  const remote = `/cereb-gw/v1/images/files/ecf3089ea7895b702cad85236524aa4e.png`;
  globalThis.location = { hostname: 'proches.example.org' };
  try {
    assert.deepEqual(imagePlan(PICTURE), { kind: 'img', src: remote });
    const done = { state: 'done', result: `affichage: ${PICTURE}`, args: { prompt: 'un phare' } };
    assert.deepEqual(generatedMedia([done, done]).map(m => m.src), [remote]);
  } finally {
    delete globalThis.location;
  }
  assert.deepEqual(imagePlan(PICTURE), { kind: 'img', src: PICTURE });
});
