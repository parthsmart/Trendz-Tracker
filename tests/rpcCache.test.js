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
