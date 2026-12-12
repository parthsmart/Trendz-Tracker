/**
 * Level presets saved in the access editor list Basics categories by id.
 * The Basics page must match on the whole category (id + name), otherwise a
 * Level 1 student (1d4r, 2d2r allowed) sees no categories and cannot start
 * online practice.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isBasicsCategoryAllowed } from '../js/studentAccess.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CAT_1D4R = { id: 'e7a55adc-ac2c-41d8-8b23-e2e58e899490', name: '1d4r' };
const CAT_2D2R = { id: 'a583a694-a01a-4055-9b57-c777400d6234', name: '2d2r' };
const CAT_2D4R = { id: '36c795ba-923d-488f-a559-75468348d746', name: '2d4r' };
const LEVEL_1 = { all: false, categories: [CAT_1D4R.id, CAT_2D2R.id] };

test('a preset saved with category ids allows those categories', () => {
  assert.equal(isBasicsCategoryAllowed(CAT_1D4R, LEVEL_1), true);
  assert.equal(isBasicsCategoryAllowed(CAT_2D2R, LEVEL_1), true);
  assert.equal(isBasicsCategoryAllowed(CAT_2D4R, LEVEL_1), false);
});

test('matching on the name alone misses id-based presets (the old bug)', () => {
  assert.equal(isBasicsCategoryAllowed(CAT_1D4R.name, LEVEL_1), false);
});

test('older name-based presets still work with the whole category', () => {
  assert.equal(isBasicsCategoryAllowed(CAT_1D4R, { all: false, categories: ['1D 4R'] }), true);
});

test('the Basics page checks the whole category, not just its name', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/basics.js'), 'utf8');
  assert.doesNotMatch(src, /isBasicsCategoryAllowed\(c\.name \|\| c\.id/);
  assert.doesNotMatch(src, /isBasicsCategoryAllowed\(catName,/);
  assert.match(src, /isBasicsCategoryAllowed\(c, access\?\.settings\?\.basics\)/);
});

test('records "my level" view asks the server for the caller\'s level only', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, clear() {}, key: () => null, length: 0 };
  const { recordsViewQuery, recordsLevelFor } = await import('../js/practiceRecordsCard.js');
  assert.deepEqual(recordsViewQuery('my_level'), { view: 'all', scope: 'level' });
  assert.deepEqual(recordsViewQuery('my_best'), { view: 'my_best' });
  assert.deepEqual(recordsViewQuery('all'), { view: 'all' });
  assert.equal(recordsLevelFor({ role: 'student', level: 'Level 1' }), 'Level 1');
  assert.equal(recordsLevelFor({ role: 'student', level: null }), '');
  assert.equal(recordsLevelFor({ role: 'teacher', level: 'Teacher' }), '');
});
