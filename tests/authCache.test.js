import test from 'node:test';
import assert from 'node:assert/strict';
import { getUserCached, istTodayLocal } from '../api/_authCache.js';

function tokenWithExp(expSeconds) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'HS256' })}.${enc({ exp: expSeconds, sub: 'u1' })}.sig`;
}

function client(answer, url = 'https://p.supabase.co') {
  const calls = [];
  return { calls, supabaseUrl: url, auth: { getUser: async (t) => { calls.push(t); return answer(t); } } };
}

test('a verified token is reused for the next call on the same project', async () => {
  const token = tokenWithExp(Math.floor(Date.now() / 1000) + 3600);
  const a = client(() => ({ data: { user: { id: 'u1' } }, error: null }));
  const b = client(() => ({ data: { user: { id: 'u1' } }, error: null }));
  assert.equal((await getUserCached(a, token)).data.user.id, 'u1');
  assert.equal((await getUserCached(b, token)).data.user.id, 'u1');
  assert.equal(a.calls.length + b.calls.length, 1);
});

test('failed checks, expired tokens and test doubles are never cached', async () => {
  const bad = tokenWithExp(Math.floor(Date.now() / 1000) + 3600) + 'x';
  const c = client(() => ({ data: { user: null }, error: new Error('invalid') }));
  await getUserCached(c, bad);
  await getUserCached(c, bad);
  assert.equal(c.calls.length, 2);

  const expired = tokenWithExp(Math.floor(Date.now() / 1000) - 5);
  const e = client(() => ({ data: { user: { id: 'u2' } }, error: null }), 'https://q.supabase.co');
  await getUserCached(e, expired);
  await getUserCached(e, expired);
  assert.equal(e.calls.length, 2);

  const token = tokenWithExp(Math.floor(Date.now() / 1000) + 3600);
  const mock = { calls: 0, auth: { getUser: async () => { mock.calls += 1; return { data: { user: { id: 'm' } }, error: null }; } } };
  await getUserCached(mock, token);
  await getUserCached(mock, token);
  assert.equal(mock.calls, 2);
});

test('istTodayLocal gives the India date', () => {
  assert.equal(istTodayLocal(new Date('2026-12-14T18:29:00Z')), '2026-12-14');
  assert.equal(istTodayLocal(new Date('2026-12-14T18:30:00Z')), '2026-12-15');
});
