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
  const c = client({ data: null, error: { code: 'PGRST202' }, status: 404 });
  await startHomeBundle(c);
  assert.equal((await c.rpc('my_duels')).data, 'live:my_duels');
  assert.equal(await takeHomeRows('results'), null);
});

/** A client whose bundle answers come from a list, one per try, and waits that only get noted. */
function busyClient(answers) {
  const c = client(null);
  const plain = c.rpc;
  c.waits = [];
  c.pause = async (ms) => { c.waits.push(ms); };
  c.rpc = async (name, args) => {
    const other = await plain(name, args);
    if (name !== 'student_home_bundle') return other;
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return c;
}
const TIMEOUT = { data: null, error: { code: '57014' }, status: 500 };

test('a busy database is asked for the bundle once more, after a random wait', async () => {
  for (const first of [TIMEOUT, { data: null, error: { code: 'PGRST003' }, status: 504 }, { data: null, error: { message: 'Failed to fetch' }, status: 0 }, new Error('network')]) {
    resetHomeBundle();
    const c = busyClient([first, { data: { my_duels: [1], 'table:results': [] }, error: null, status: 200 }]);
    await startHomeBundle(c, { pause: c.pause });
    assert.deepEqual((await c.rpc('my_duels')).data, [1]);
    assert.deepEqual(await takeHomeRows('results'), []);
    assert.deepEqual(c.calls, ['student_home_bundle', 'student_home_bundle']);
    assert.equal(c.waits.length, 1);
    assert.ok(c.waits[0] >= 500 && c.waits[0] <= 2000);
  }
});

test('after two busy answers each card waits its own random moment, then asks', async () => {
  resetHomeBundle();
  const c = busyClient([TIMEOUT, TIMEOUT]);
  await startHomeBundle(c, { pause: c.pause });
  const [duels, rows] = await Promise.all([c.rpc('my_duels'), takeHomeRows('results')]);
  assert.equal(duels.data, 'live:my_duels');
  assert.equal(rows, null);
  assert.deepEqual(c.calls, ['student_home_bundle', 'student_home_bundle', 'my_duels']);
  assert.equal(c.waits.length, 3);
  assert.ok(c.waits.slice(1).every((ms) => ms >= 0 && ms <= 3000));
  await c.rpc('my_duels');
  assert.equal(c.waits.length, 3, 'a later click asks at once');
});

test('a refusal is not tried again and nobody waits', async () => {
  resetHomeBundle();
  const c = busyClient([{ data: null, error: { code: 'PGRST202' }, status: 404 }]);
  await startHomeBundle(c, { pause: c.pause });
  assert.equal((await c.rpc('my_duels')).data, 'live:my_duels');
  assert.deepEqual(c.calls, ['student_home_bundle', 'my_duels']);
  assert.deepEqual(c.waits, []);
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
