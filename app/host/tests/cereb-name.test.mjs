// Cereb (patch 0078): the interface's copy says Cereb in every language; what a person or the model wrote is shown as written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const vite = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
test.after(() => vite.close());
const { cerebName } = await vite.ssrLoadModule('/src/lib/cereb-name.ts');
const { tr, setTranslationLanguage, loadCatalog } = await vite.ssrLoadModule('/src/lib/i18n.ts');

test('the product is renamed, a path, a repository, a command and a comparison are not', () => {
  assert.equal(cerebName("Strata's port. Quit Strata."), "Cereb's port. Quit Cereb.");
  assert.equal(cerebName('打开 Strata'), '打开 Cereb');
  for (const kept of ['C:\\Strata\\Models', 'github.com/Niko1221/Strata', 'Documents / Strata / Models', 'strata.py', 'Strata-Monitor.png',
    'never worse than Strata alone, says Cereb', 'NVFP4 (Strata’s version)', 'Highest quality Strata pack'])
    assert.equal(cerebName(kept), kept);
  assert.equal(cerebName('NVFP4 (version de Strata)', 'NVFP4 (Strata’s version)'), 'NVFP4 (version de Strata)', 'the maker of a model');
});

const COPY = 'Auto-run Strata at startup';
test('known copy says Cereb in every language, English included', async () => {
  for (const language of ['fr', 'de', 'zh', 'he', 'en']) {
    await setTranslationLanguage(language);
    if (language === 'en') await loadCatalog('fr');
    assert.match(tr(COPY), /Cereb/, language);
    assert.doesNotMatch(tr(COPY), /Strata/, language);
  }
});

test('a chat title or a value put into a sentence keeps the word the person wrote', async () => {
  for (const language of ['fr', 'en']) {
    await setTranslationLanguage(language);
    assert.equal(tr('My notes about Strata and me'), 'My notes about Strata and me');
    assert.match(tr('{0} cannot run Strata.', ['my Strata card']), /my Strata card.*Cereb/);
  }
});
