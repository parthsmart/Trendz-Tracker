import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scopeLabel, mapLeaderboardRows, isNetworkLevel, NETWORK_LEVELS_NOTE } from '../js/leaderboardView.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const sql = read('../supabase/migrations/61_network_masters_on_leaderboards.sql');
const rollback = read('../supabase/rollbacks/61_network_masters_on_leaderboards_rollback.sql');

test('network masters: only Master and Grandmaster cross centres', () => {
  assert.equal(isNetworkLevel('Master'), true);
  assert.equal(isNetworkLevel(' Grandmaster '), true);
  assert.equal(isNetworkLevel('Level 6'), false);
  assert.equal(isNetworkLevel('Graduate'), false);
  assert.equal(isNetworkLevel(null), false);
  assert.match(sql, /SELECT COALESCE\(p_level IN \('Master', 'Grandmaster'\), false\)/);
});

test('network masters: scope labels say which boards cover every centre', () => {
  assert.equal(scopeLabel('Master'), 'Master (all centres)');
  assert.equal(scopeLabel('Grandmaster', 'level'), 'Grandmaster (all centres)');
  assert.equal(scopeLabel('Level 3'), 'Level 3 (your level only)');
  assert.equal(scopeLabel('Master', 'global'), 'All levels (your centre)');
  assert.match(NETWORK_LEVELS_NOTE, /Only their own centre can open their profile/);
});

test('network masters: rows keep the other centre code, own centre stays null', () => {
  const rows = mapLeaderboardRows([
    { rank: 1, display_name: 'Riya M.', value: 130, level: 'Grandmaster', centre_code: 'KOTA', student_id: 'x' },
    { rank: 2, display_name: 'Ishaan K.', value: 112, level: 'Level 3', centre_code: null },
    { rank: 3, display_name: 'Old API', value: 50, level: 'Level 3' },
  ], { board: 'points', scope: 'global', isAdmin: false });
  assert.deepEqual(rows.map((r) => r.centre_code), ['KOTA', null, null]);
  assert.equal(rows[0].student_id, null, 'students never get another student id');
});

test('network masters: SQL widens only the centre filter of leaderboard() and the group size', () => {
  assert.match(sql, /AND \(v_admin OR p\.centre_id = v_centre OR public\.is_network_level\(p\.level\)\)/);
  assert.match(sql, /AND \(p\.centre_id IS NOT DISTINCT FROM v_centre OR public\.is_network_level\(p\.level\)\)/);
  assert.match(sql, /CASE WHEN v_admin THEN r\.id END/, 'student ids stay owner/director only');
  assert.match(sql, /p\.leaderboard_visible/, 'hidden students stay hidden');
  assert.match(sql, /avatar_path text, centre_code text\)/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.leaderboard\(text, text, text, integer, text\) TO authenticated, service_role;/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.leaderboard\(text, text, text, integer, text\) FROM PUBLIC, anon;/);
  // Other boards are not touched.
  assert.doesNotMatch(sql, /FUNCTION public\.(weekly_test_leaderboard|todo_task_leaderboard|league_board|daily_challenge_board)/);
});

test('network masters: rollback restores centre-only boards', () => {
  assert.match(rollback, /AND \(v_admin OR p\.centre_id = v_centre\)\n/);
  assert.match(rollback, /AND p\.centre_id IS NOT DISTINCT FROM v_centre\n/);
  assert.doesNotMatch(rollback, /centre_code|is_network_level\(p/);
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.is_network_level\(text\);/);
});

test('network masters: page shows a centre chip and the note', () => {
  const js = read('../js/leaderboard.js');
  assert.match(js, /row\.centre_code/);
  assert.match(js, /showNetworkNote\(mappedRows\.some\(\(r\) => r\.centre_code\)\)/);
  assert.match(read('../pages/leaderboard.html'), /id="leaderboard-network-note"/);
});
