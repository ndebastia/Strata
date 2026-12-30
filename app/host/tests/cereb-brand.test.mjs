// Cereb (patch 0055): the page says Cereb where it named Strata to the person who chats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const catalog = (lang) => JSON.parse(read(`src/locales/cereb-${lang}.json`));

test('the lockup reads cereb beside the mark, in the wordmark face, on both themes', () => {
  const brand = read('src/components/Brand.tsx');
  assert.match(brand, /if \(variant === 'lockup'\) \{/);
  assert.match(brand, />cereb<\/span>/);
  assert.match(brand, /"GT Walsheim Pro", sans-serif/);
  assert.match(brand, /theme === 'dark' \? '#eef1f3' : '#221e1f'/);
  assert.match(brand, /aria-label=\{decorative \? undefined : 'Cereb'\}/);
});

test('the composer, the link to the chat and the tab title say Cereb', () => {
  assert.match(read('src/screens/Chat.tsx'), /aria-label=\{tr\("Message Cereb"\)\}[\s\S]*?canChat \? 'Message Cereb…'/);
  assert.match(read('src/app/Sidebar.tsx'), /tr\("Cereb — open chat"\)\}/);
  assert.match(read('src/lib/app-version.ts'), /return 'Cereb';\n\s+return \[app \? `Cereb \$\{app\}` : 'Cereb'/);
  assert.match(read('index.html'), /<title>Cereb<\/title>/);
});

test('the three sentences are in the Cereb catalog of every language, never in English elsewhere', () => {
  const en = catalog('en');
  const keys = Object.keys(en).filter((key) => ['Message Cereb', 'Message Cereb…', 'Cereb — open chat'].includes(en[key]));
  assert.equal(keys.length, 3);
  for (const lang of ['fr', 'de', 'es', 'he', 'ja', 'ko', 'pt', 'ru', 'zh'])
    for (const key of keys) {
      assert.match(catalog(lang)[key], /Cereb/, `${lang} ${key}`);
      assert.doesNotMatch(catalog(lang)[key], /Strata/, `${lang} ${key}`);
    }
  assert.equal(catalog('fr')[keys[1]], 'Écrire à Cereb…');
});
