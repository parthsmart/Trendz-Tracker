/**
 * The plain-language guides in docs/guides stay complete (tests/guides.test.js)
 *
 * Every page has a guide, and links and named files in the guides exist. It cannot tell
 * whether the words are still true: see rule 9 in docs/CONSTRAINTS.md.
 *
 * Run with: node --test tests/guides.test.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUIDES = path.join(ROOT, 'docs/guides');
const htmlIn = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.html')).map((f) => path.posix.join(dir, f));
const guides = fs.readdirSync(GUIDES, { recursive: true })
  .map((f) => f.split(path.sep).join('/'))
  .filter((f) => f.endsWith('.md'))
  .map((file) => ({ file, text: fs.readFileSync(path.join(GUIDES, file), 'utf8') }));

test('every page has a guide that gives its address', () => {
  const all = guides.map((g) => g.text).join('\n');
  const missing = [...htmlIn('.'), ...htmlIn('pages')].filter((p) => !all.includes(`**Address:** \`/${p}`));
  assert.deepEqual(missing, [], 'Add a guide in docs/guides for these pages');
});

test('every guide is listed in the index', () => {
  const index = guides.find((g) => g.file === 'README.md').text;
  const missing = guides.filter((g) => g.file !== 'README.md' && !index.includes(`(${g.file})`)).map((g) => g.file);
  assert.deepEqual(missing, [], 'Add these to docs/guides/README.md');
});

test('links between guides work', () => {
  const broken = guides.flatMap(({ file, text }) => [...text.matchAll(/\]\(([^)#:]+\.md)(?:#[^)]*)?\)/g)]
    .filter((m) => !fs.existsSync(path.join(GUIDES, path.dirname(file), m[1])))
    .map((m) => `${file}: ${m[1]}`));
  assert.deepEqual(broken, []);
});

test('files named in the guides exist', () => {
  const named = /`((?:js|css|api|shared|docs|pages|public|scripts|supabase|tests)\/[\w\-./]*)`/g;
  const gone = guides.flatMap(({ file, text }) => [...text.matchAll(named)]
    .filter((m) => !fs.existsSync(path.join(ROOT, m[1])))
    .map((m) => `${file}: ${m[1]}`));
  assert.deepEqual(gone, [], 'These files were moved or removed: update the guides');
});
