import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startHomeBundle, takeHomeRows, resetHomeBundle } from '../js/homeBundle.js';

const ME = 'me-1';
function client(bundle, { signedIn = true } = {}) {
  const calls = [];
  return {
    calls,
    auth: { getSession: async () => ({ data: { session: signedIn ? { user: { id: ME } } : null } }) },
    rpc: async (name, args) => {
      calls.push(name);
      if (name === 'student_home_bundle') return bundle;
      return { data: `live:${name}`, error: null };
    },
  };
}

test('first call of a bundled function comes from the bundle, the next from the database', async () => {
  resetHomeBundle();
  const c = client({ data: { my_duels: [1], streak_for: [{ current_streak: 3 }] }, error: null });
  assert.equal(await startHomeBundle(c), true);
  assert.deepEqual(await c.rpc('my_duels'), { data: [1], error: null });
  assert.deepEqual((await c.rpc('streak_for', { p_student: ME })).data, [{ current_streak: 3 }]);
  assert.equal((await c.rpc('my_duels')).data, 'live:my_duels');
  assert.deepEqual(c.calls, ['student_home_bundle', 'my_duels']);
});

test('other arguments, unbundled functions and missing parts go to the database', async () => {
  resetHomeBundle();
  const c = client({ data: { streak_for: 'mine' }, error: null });
  await startHomeBundle(c);
  assert.equal((await c.rpc('streak_for', { p_student: 'someone-else' })).data, 'live:streak_for');
  assert.equal((await c.rpc('social_feed', { p_scope: 'level', p_before: 9, p_limit: 5 })).data, 'live:social_feed');
  assert.equal((await c.rpc('leaderboard', {})).data, 'live:leaderboard');
  assert.equal((await c.rpc('my_xp_summary', { p_student: ME })).data, 'live:my_xp_summary');
});

test('a null answer in the bundle is an answer, not a missing part', async () => {
  resetHomeBundle();
  const c = client({ data: { my_centre_status: null }, error: null });
  await startHomeBundle(c);
  assert.deepEqual(await c.rpc('my_centre_status'), { data: null, error: null });
  assert.deepEqual(c.calls, ['student_home_bundle']);
});

test('everything falls back when the bundle fails (migration 75 missing)', async () => {
  resetHomeBundle();
  const c = client({ data: null, error: { code: 'PGRST202' } });
  await startHomeBundle(c);
  assert.equal((await c.rpc('my_duels')).data, 'live:my_duels');
  assert.equal(await takeHomeRows('results'), null);
});

test('table rows are handed out once', async () => {
  resetHomeBundle();
  const c = client({ data: { 'table:results': [{ total: 5 }] }, error: null });
  await startHomeBundle(c);
  assert.deepEqual(await takeHomeRows('results'), [{ total: 5 }]);
  assert.equal(await takeHomeRows('results'), null);
});

test('nothing happens without a session, or before the bundle starts', async () => {
  resetHomeBundle();
  const c = client({ data: {}, error: null }, { signedIn: false });
  assert.equal(await startHomeBundle(c), false);
  assert.deepEqual(c.calls, []);
  assert.equal(await takeHomeRows('results'), null);
});

test('the SQL and the page agree on what is bundled', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/75_student_home_bundle.sql', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../js/homeBundle.js', import.meta.url), 'utf8');
  const inSql = [...sql.matchAll(/^\s+\(\d+,\s+'([a-z_]+)'/gm)].map((m) => m[1]).sort();
  const inJs = [...js.split('const BUNDLED = {')[1].split('\n};')[0].matchAll(/^\s+([a-z_]+): \(/gm)].map((m) => m[1]).sort();
  assert.deepEqual(inJs, inSql);
  assert.match(sql, /SECURITY INVOKER/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.student_home_bundle\(\) FROM PUBLIC, anon/);
});
