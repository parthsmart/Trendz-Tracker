import test from 'node:test';
import assert from 'node:assert/strict';

class MemStorage {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
globalThis.sessionStorage = new MemStorage();
const { cachedRpc, clearCachedRpc, cachedTodayIst } = await import('../js/rpcCache.js');

function fakeClient(answer) {
  const calls = [];
  return { calls, rpc: async (fn, args) => { calls.push([fn, args]); return typeof answer === 'function' ? answer(fn, args) : answer; } };
}

test('reuses a fresh answer and joins calls made together', async () => {
  clearCachedRpc();
  const c = fakeClient({ data: '2026-12-13', error: null });
  const [a, b] = await Promise.all([cachedTodayIst(c), cachedTodayIst(c)]);
  const again = await cachedTodayIst(c);
  assert.equal(c.calls.length, 1);
  assert.deepEqual([a.data, b.data, again.data], ['2026-12-13', '2026-12-13', '2026-12-13']);
});

test('never caches an error', async () => {
  clearCachedRpc();
  const c = fakeClient({ data: null, error: { message: 'down' } });
  await cachedRpc(c, 'my_centre_status', undefined, { ttlMs: 60000, scope: 'u1' });
  const second = await cachedRpc(c, 'my_centre_status', undefined, { ttlMs: 60000, scope: 'u1' });
  assert.equal(c.calls.length, 2);
  assert.equal(second.error.message, 'down');
});

test('keys by args and scope, honours force, ttl and clearing', async () => {
  clearCachedRpc();
  const c = fakeClient((fn, args) => ({ data: { ok: true, id: args?.p_student_id }, error: null }));
  const opts = { ttlMs: 60000 };
  await cachedRpc(c, 'get_student_effective_access', { p_student_id: 'a' }, opts);
  await cachedRpc(c, 'get_student_effective_access', { p_student_id: 'b' }, opts);
  await cachedRpc(c, 'get_student_effective_access', { p_student_id: 'a' }, opts);
  assert.equal(c.calls.length, 2);
  await cachedRpc(c, 'get_student_effective_access', { p_student_id: 'a' }, { ...opts, force: true });
  assert.equal(c.calls.length, 3);
  await cachedRpc(c, 'get_student_effective_access', { p_student_id: 'a' }, { ttlMs: 0 });
  assert.equal(c.calls.length, 4);
  clearCachedRpc('get_student_effective_access');
  await cachedRpc(c, 'get_student_effective_access', { p_student_id: 'b' }, opts);
  assert.equal(c.calls.length, 5);
});

test('boards are reused for a minute, per person, and forgotten after a round', async () => {
  const { cachedBoardRpc, clearBoardCache, BOARD_TTL_MS } = await import('../js/rpcCache.js');
  clearCachedRpc();
  const c = fakeClient({ data: [{ rank: 1 }], error: null });
  const week = { p_board: 'points', p_period: 'week' };
  await cachedBoardRpc(c, 'leaderboard', week, 'u1');
  assert.deepEqual((await cachedBoardRpc(c, 'leaderboard', week, 'u1')).data, [{ rank: 1 }]);
  assert.equal(c.calls.length, 1);
  await cachedBoardRpc(c, 'leaderboard', { ...week, p_period: 'month' }, 'u1');
  await cachedBoardRpc(c, 'leaderboard', week, 'u2');
  assert.equal(c.calls.length, 3);
  await cachedTodayIst(c);
  clearBoardCache();
  await cachedBoardRpc(c, 'leaderboard', week, 'u1');
  await cachedTodayIst(c);
  assert.equal(c.calls.length, 5, 'only the boards are forgotten');
  await cachedBoardRpc(c, 'leaderboard', week, null);
  assert.equal(c.calls.length, 6, 'nothing is kept when nobody is known');
  assert.equal(BOARD_TTL_MS, 60000);
});

test('leaving a page where a score can change forgets the boards', async () => {
  const { cachedBoardRpc, forgetBoardsAfterScoring, isScoringPage } = await import('../js/rpcCache.js');
  for (const p of ['basics-practice.html', 'flash.html', 'live-duel.html', 'weekly-test', 'rush.html', 'round-scores.html']) {
    assert.equal(isScoringPage(`/pages/${p}`), true, p);
  }
  for (const p of ['leaderboard.html', 'basics.html', 'student.html']) assert.equal(isScoringPage(`/pages/${p}`), false, p);
  const listeners = [];
  const win = (pathname) => ({ location: { pathname }, addEventListener: (type, fn) => listeners.push([type, fn]) });
  forgetBoardsAfterScoring(win('/pages/leaderboard.html'));
  assert.equal(listeners.length, 0);
  forgetBoardsAfterScoring(win('/pages/flash.html'));
  assert.equal(listeners[0][0], 'pagehide');
  clearCachedRpc();
  const c = fakeClient({ data: [], error: null });
  await cachedBoardRpc(c, 'practice_highest_records', {}, 'u1');
  listeners[0][1]();
  await cachedBoardRpc(c, 'practice_highest_records', {}, 'u1');
  assert.equal(c.calls.length, 2);
});
