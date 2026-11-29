import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { isWebsitePracticeRow, websitePracticeRows, OFFLINE_SOURCE_LABEL } from '../js/recordSource.js';
import { isScoreEligibleForRecords, computeBasicsRecords } from '../js/practiceRecords.js';
import { bestForMode, bestByCategoryAndMode } from '../js/practiceStats.js';
import { bestSimpleByActivity } from '../js/simplePractice.js';
import { renderSourceChipHtml } from '../js/historyFilters.js';
import { FEATURE_REGISTRY } from '../shared/featureFlags.js';
import { NAV_CONFIG } from '../js/navConfig.js';

const SESSION = '3f2a9c1e-8b7d-4c2a-9e1f-0a1b2c3d4e5f';
const MIGRATION = fs.readFileSync(
  path.join(process.cwd(), 'supabase/migrations/55_website_only_records_and_round_names.sql'),
  'utf8'
);

// ---------------------------------------------------------------- source rule

test('website practice rows count; offline rows never do', () => {
  assert.equal(isWebsitePracticeRow({ source: 'site' }), true);
  assert.equal(isWebsitePracticeRow({ source: 'online' }), true);
  assert.equal(isWebsitePracticeRow({ settings: { session_id: SESSION } }), true);
  assert.equal(isWebsitePracticeRow({ source: 'typed' }), false);
  assert.equal(isWebsitePracticeRow({ source: 'typed', verified: true }), false);
  assert.equal(isWebsitePracticeRow({ source: 'offline' }), false);
  assert.equal(isWebsitePracticeRow({ source: 'typed', session_id: SESSION }), false);
  // No proof of website practice is treated as offline.
  assert.equal(isWebsitePracticeRow({ verified: true }), false);
  assert.equal(isWebsitePracticeRow({ session_id: '  ' }), false);
  assert.equal(isWebsitePracticeRow(null), false);
  assert.deepEqual(websitePracticeRows([{ source: 'site', id: 1 }, { source: 'typed', id: 2 }]).map((r) => r.id), [1]);
});

test('teacher-verified typed scores are not eligible for highest records', () => {
  assert.equal(isScoreEligibleForRecords({ source: 'typed', verified: true }), false);
  assert.equal(isScoreEligibleForRecords({ source: 'site', verified: true }), true);
});

test('Basics highest record: a website score counts, a higher offline score does not', () => {
  const categories = [{ id: 'c1', name: 'Add', section: 'basics' }];
  const profiles = [
    { id: 's1', full_name: 'Asha Rao', student_code: 'T1', active: true, leaderboard_visible: true },
    { id: 's2', full_name: 'Ravi Kumar', student_code: 'T2', active: true, leaderboard_visible: true },
  ];
  const results = [
    { student_id: 's1', category_id: 'c1', correct: 30, total: 31, time_seconds: 60, source: 'site' },
    { student_id: 's2', category_id: 'c1', correct: 55, total: 55, time_seconds: 60, source: 'typed', verified: true },
  ];
  const [rec] = computeBasicsRecords({ categories, results, profiles, durationSeconds: 60 });
  assert.equal(rec.hasRecord, true);
  assert.deepEqual(rec.holders.map((h) => h.student_id), ['s1']);

  const [onlyOffline] = computeBasicsRecords({ categories, results: [results[1]], profiles, durationSeconds: 60 });
  assert.equal(onlyOffline.hasRecord, false);
});

test('Basics personal best ignores offline rows', () => {
  const rows = [
    { id: 'w', category_id: 'c1', correct: 20, total: 22, time_seconds: 60, practice_mode: 'timed', source: 'site' },
    { id: 'o', category_id: 'c1', correct: 50, total: 50, time_seconds: 60, practice_mode: 'timed', source: 'typed', verified: true },
  ];
  assert.equal(bestForMode(rows, 'c1', 'timed').correct, 20);
  assert.equal(bestForMode([rows[1]], 'c1', 'timed'), null);
  assert.equal(bestByCategoryAndMode(rows)['c1|timed'].correct, 20);
});

test('Simple best scores ignore offline paper scores', () => {
  const best = bestSimpleByActivity([
    { activity_key: 'add', source: 'online', correct: 8, total: 10 },
    { activity_key: 'add', source: 'offline', correct: 10, total: 10 },
    { activity_key: 'sub', source: 'offline', correct: 10, total: 10 },
  ]);
  assert.equal(best.get('add').correct, 8);
  assert.equal(best.has('sub'), false);
});

test('offline entries are labelled "Logged offline"', () => {
  assert.equal(OFFLINE_SOURCE_LABEL, 'Logged offline');
  assert.match(renderSourceChipHtml('typed'), />Logged offline</);
  assert.match(renderSourceChipHtml('site'), /Recorded by site/);
});

// ---------------------------------------------------------- server-side rule

test('migration 55 enforces website-only records on the server', () => {
  // Basics branch: drop the teacher-verified loophole, require a site row.
  assert.match(MIGRATION, /r\.verified = true\\n {10}OR EXISTS/);
  assert.match(MIGRATION, /AND r\.source = ''site''/);
  // XP personal bests: offline rows pass a NULL best score.
  assert.match(MIGRATION, /CASE WHEN r\.source = 'site' THEN r\.correct::numeric END/);
  // Existing offline-derived bests are cleared, with a backup first.
  assert.match(MIGRATION, /UPDATE public\.student_xp_events e\s+SET pb_score = NULL, is_personal_best = false/);
  assert.ok(MIGRATION.indexOf('backup_pre55.student_xp_events') < MIGRATION.indexOf('SET pb_score = NULL'));
  assert.ok(MIGRATION.indexOf('backup_pre55.function_defs') < MIGRATION.indexOf('EXECUTE replace(v_def'));
});

// ------------------------------------------------------------------- renames

test('Jr.MCWC and Calling rounds names in nav and feature switches', () => {
  const allItems = JSON.stringify(NAV_CONFIG);
  assert.match(allItems, /"label":"Jr\.MCWC"/);
  assert.match(allItems, /"label":"Calling Rounds"/);
  const flags = Object.fromEntries(FEATURE_REGISTRY.map((f) => [f.key, f.label]));
  assert.equal(flags.excel_main_round, 'Excel-style Jr.MCWC');
  assert.equal(flags.oral_rounds, 'Calling rounds');
  // Keys and URLs are unchanged.
  assert.match(allItems, /"id":"student-oral-rounds"/);
  assert.match(allItems, /\/pages\/oral-rounds\.html/);
  assert.match(MIGRATION, /SET label = 'Calling rounds'/);
  assert.match(MIGRATION, /'Jr\.MCWC · '/);
});

test('no user-facing "Main round" or "Oral round" text is left in the app', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(js|html)$/.test(f.name)) {
        const text = fs.readFileSync(p, 'utf8');
        if (/\b(main|oral) rounds?\b/i.test(text)) offenders.push(p);
      }
    }
  };
  ['js', 'pages', 'shared', 'api'].forEach((d) => walk(path.join(process.cwd(), d)));
  assert.deepEqual(offenders, []);
});
