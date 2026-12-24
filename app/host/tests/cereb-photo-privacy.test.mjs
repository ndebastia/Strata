// Cereb (patch 0062): a photo leaves the device upright, reduced, and without where it was taken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const bundle = await build({ stdin: { contents: "export { carriesCameraData, shrinkPicture, isPicture } from './src/lib/chat-photos.ts';", resolveDir: root, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm', external: ['react'], logLevel: 'silent' });
const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
const dir = mkdtempSync(resolve(root, 'node_modules', '.cereb-photo-'));
const file = resolve(dir, 'photos.mjs');
writeFileSync(file, bundle.outputFiles[0].text);
const { carriesCameraData, shrinkPicture, isPicture } = await import(`file:///${file.replace(/\\/g, '/')}`);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const segment = (marker, body) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));
const JFIF = segment(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [...ascii('Exif\0\0'), ...ascii('GPS 48.85 2.35')]);
const jpeg = (...segments) => new File([new Uint8Array([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0, 2, 0xff, 0xd9])], 'IMG_1.jpg', { type: 'image/jpeg' });

/** A browser that draws: what it hands back holds nothing of the source. */
function browser(run) {
  const drawn = [];
  globalThis.createImageBitmap = async (source) => ({ width: 4000, height: 3000, source, close() {} });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext() { return { fillRect() {}, drawImage() {} }; }, toBlob(done, type) { drawn.push([this.width, this.height]); done(new Blob(['drawn'], { type })); } }) };
  return Promise.resolve(run(drawn)).finally(() => { delete globalThis.createImageBitmap; delete globalThis.document; });
}

test('camera data is found wherever it stands among the segments, and only in a JPEG', async () => {
  assert.equal(await carriesCameraData(jpeg(EXIF)), true);
  assert.equal(await carriesCameraData(jpeg(JFIF, EXIF)), true);
  assert.equal(await carriesCameraData(jpeg(JFIF)), false);
  assert.equal(await carriesCameraData(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png', { type: 'image/png' })), false);
});

test('a small photo that says where it was taken is redrawn before it is attached', () => browser(async (drawn) => {
  const sent = await shrinkPicture(jpeg(JFIF, EXIF));
  assert.equal(sent.type, 'image/jpeg');
  assert.equal((await sent.text()).includes('GPS'), false);
  assert.deepEqual(drawn, [[2048, 1536]]);
}));

test('a small picture without camera data is sent as it is', () => browser(async (drawn) => {
  const picture = jpeg(JFIF);
  assert.equal(await shrinkPicture(picture), picture);
  assert.deepEqual(drawn, []);
}));

test("a phone's own format becomes a JPEG when the browser can read it, and is named when it cannot", () => browser(async () => {
  const photo = new File(['heic'], 'IMG_2.HEIC', { type: 'image/heic' });
  assert.equal(isPicture(photo), true);
  const sent = await shrinkPicture(photo);
  assert.equal(sent.name, 'IMG_2.jpg');
  assert.equal(sent.type, 'image/jpeg');
  globalThis.createImageBitmap = async () => { throw new DOMException('no decoder', 'InvalidStateError'); };
  await assert.rejects(shrinkPicture(photo), /PNG, JPEG or WebP/);
}));
