/**
 * Online lobby without shared presence (migration 75, js/duelPresence.js createLobby).
 *
 *  - createLobby: one request beats and lists, nothing while hidden, no beat on every page change;
 *  - duel_lobby(): online window, who is listed (same rules as migrations 72 and 73), the cap
 *    of 50 with classmates and closest ratings first, online_ids, and permissions.
 */

import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

import { BEAT_MS, createLobby } from '../js/duelPresence.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const settle = () => new Promise((r) => setTimeout(r, 0));

function fakeStorage(start = {}) {
  const data = { ...start };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

function rig({ storage = fakeStorage(), reply = {} } = {}) {
  const s = { t: 1_000_000, hidden: false, busy: false, calls: [], reply, storage };
  s.make = (me = 'me') => createLobby({
    call: async (args) => { s.calls.push(args); return typeof s.reply === 'function' ? s.reply(args) : { data: s.reply, error: null }; },
    me, isBusy: () => s.busy, isHidden: () => s.hidden, storage: s.storage, now: () => s.t,
  });
  return s;
}

describe('createLobby', () => {
  it('beats once, then not again until the beat is old, across page changes', async () => {
    const s = rig();
    const page1 = s.make();
    await page1.tick();
    await page1.tick();
    assert.deepEqual(s.calls, [{ p_busy: false, p_list: false, p_ids: null }]);
    s.t += 30_000;
    await s.make().tick();
    assert.equal(s.calls.length, 1, 'next page, 30 s later: still marked online');
    s.t += BEAT_MS;
    await s.make().tick();
    assert.equal(s.calls.length, 2);
    await s.make('someone-else').tick();
    assert.equal(s.calls.length, 3, 'another student on the same tablet beats for themselves');
  });

  it('sends nothing while the page is hidden', async () => {
    const s = rig();
    s.hidden = true;
    const lobby = s.make();
    lobby.watch(() => {});
    await lobby.tick();
    assert.equal(s.calls.length, 0);
    s.hidden = false;
    await lobby.tick();
    assert.equal(s.calls.length, 1);
  });

  it('a list request is also the beat, and repeats only when due', async () => {
    const s = rig({ reply: { count: 3, players: [{ id: 'a' }] } });
    const lobby = s.make();
    const seen = [];
    const off = lobby.watch((x) => seen.push(x), { everyMs: 60_000 });
    await settle();
    assert.deepEqual(s.calls, [{ p_busy: false, p_list: true, p_ids: null }]);
    assert.deepEqual(seen, [{ count: 3, players: [{ id: 'a' }], onlineIds: [] }]);
    s.t += 59_000;
    await lobby.tick();
    assert.equal(s.calls.length, 1);
    s.t += 1_000;
    await lobby.tick();
    assert.equal(s.calls.length, 2);
    off();
    s.t += 60_000;
    await lobby.tick();
    assert.equal(s.calls.length, 2, 'nobody is watching and the beat is fresh');
  });

  it('asks only for the given students, and a paused watcher does not ask', async () => {
    const s = rig({ reply: { online_ids: ['b'] } });
    const lobby = s.make();
    const seen = [];
    let on = true;
    lobby.watch((x) => seen.push(x.onlineIds), { everyMs: 10_000, ids: () => ['a', 'b'], when: () => on });
    await settle();
    assert.deepEqual(s.calls, [{ p_busy: false, p_list: false, p_ids: ['a', 'b'] }]);
    assert.deepEqual(seen, [['b']]);
    on = false;
    s.t += 20_000;
    await lobby.tick();
    assert.equal(s.calls.length, 1);
  });

  it('tells the server at once when a round starts, ends, or was left behind', async () => {
    const s = rig();
    const lobby = s.make();
    await lobby.tick();
    s.busy = true;
    await lobby.tick();
    assert.equal(s.calls.at(-1).p_busy, true);
    s.busy = false;
    await s.make().tick();
    assert.deepEqual(s.calls.map((c) => c.p_busy), [false, true, false]);
  });

  it('a change during a request is not lost', async () => {
    const s = rig();
    const lobby = s.make();
    const first = lobby.tick();
    s.busy = true;
    await lobby.tick();
    await first;
    await settle();
    assert.deepEqual(s.calls.map((c) => c.p_busy), [false, true]);
  });

  it('waits a minute after an error instead of hammering the server', async () => {
    const s = rig({ reply: () => ({ data: null, error: { message: 'busy' } }) });
    const lobby = s.make();
    await lobby.tick();
    s.t += 30_000;
    await lobby.tick();
    assert.equal(s.calls.length, 1);
    s.t += 31_000;
    await lobby.tick();
    assert.equal(s.calls.length, 2);
  });

  it('no page joins the shared presence channel any more', () => {
    assert.doesNotMatch(read('js/duelPresence.js'), /channel\('duel-lobby'/);
  });
});

/* ------------------------------------------------------------ Database */

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BRN = id(901);
const KTA = id(902);
const OLD = id(903);
const S = { ASHA: id(1), RAVI: id(2), KIRAN: id(3), HIDDEN: id(4), GONE: id(5), OLDIE: id(6), TEACH: id(7) };
const M75 = read('supabase/migrations/75_duel_lobby.sql');
const R75 = read('supabase/rollbacks/75_duel_lobby_rollback.sql');

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO authenticated, anon;
  CREATE TABLE public.centres (id uuid PRIMARY KEY, name text NOT NULL, status text NOT NULL DEFAULT 'active');
  CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, active boolean DEFAULT true, level text,
    full_name text, student_code text, avatar_path text, leaderboard_visible boolean DEFAULT true,
    centre_id uuid REFERENCES public.centres (id));
  CREATE TABLE public.duel_ratings (student_id uuid PRIMARY KEY, rating integer NOT NULL);
  CREATE TABLE public.flag (state text); INSERT INTO public.flag VALUES ('everyone');
  CREATE FUNCTION public.feature_allowed_for(p_key text, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT state = 'everyone' FROM public.flag $$;
  CREATE FUNCTION public.display_name_for(p_name text, p_code text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT COALESCE(p_name, p_code) $$;
  CREATE FUNCTION public.avatar_visible(p_student uuid, p_path text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT p_path $$;
  CREATE FUNCTION public.live_duel_centre_of(p_student uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT centre_id FROM public.profiles WHERE id = p_student $$;
  CREATE FUNCTION public.live_duel_centre_name(p_centre uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT name FROM public.centres WHERE id = p_centre $$;
  -- Closed matchmaking, simplified: same centre only.
  CREATE FUNCTION public.live_duel_pairable(p_a uuid, p_b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT public.live_duel_centre_of(p_a) = public.live_duel_centre_of(p_b) $$;
`;

/** The real matching rules and lobby list, cut out of migrations 71 and 73 (73 last changed who may duel). */
function functionFrom(file, name) {
  const sql = read(file);
  const at = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  assert.ok(at >= 0, `${name} in ${file}`);
  const tag = sql.slice(at).match(/AS (\$\w*\$)/)[1];
  const open = sql.indexOf(tag, at);
  return `${sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length)};`;
}

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];

async function lobby(db, uid, { busy = false, list = false, ids = null } = {}) {
  await db.query("SELECT set_config('app.uid', $1, false)", [uid || '']);
  await db.exec('SET ROLE authenticated');
  try {
    return (await one(db, 'SELECT public.duel_lobby($1, $2, $3::uuid[]) AS j', [busy, list, ids])).j;
  } finally {
    await db.exec('RESET ROLE');
  }
}
const names = (r) => r.players.map((p) => p.display_name).sort();

describe('duel_lobby (migration 75)', () => {
  let db;
  before(async () => {
    db = new PGlite();
    await db.exec(BASE);
    await db.exec(functionFrom('supabase/migrations/73_duels_ignore_leaderboard_hide.sql', 'live_duel_open_student'));
    await db.exec(functionFrom('supabase/migrations/71_open_live_matchmaking.sql', 'live_duel_matchable'));
    await db.exec(functionFrom('supabase/migrations/73_duels_ignore_leaderboard_hide.sql', 'live_duel_online_players'));
    await db.query("INSERT INTO public.centres VALUES ($1, 'Baran', 'active'), ($2, 'Kota', 'active'), ($3, 'Old', 'suspended')", [BRN, KTA, OLD]);
    await db.query(
      `INSERT INTO public.profiles (id, role, level, full_name, centre_id, leaderboard_visible, active) VALUES
        ($1, 'student', 'Level 2', 'Asha', $8, true, true), ($2, 'student', 'Level 4', 'Ravi', $8, true, true),
        ($3, 'student', 'Level 1', 'Kiran', $9, true, true), ($4, 'student', 'Level 2', 'Hidden', $9, false, true),
        ($5, 'student', 'Level 2', 'Gone', $9, true, false), ($6, 'student', 'Level 2', 'Oldie', $10, true, true),
        ($7, 'teacher', NULL, 'Teach', $9, true, true)`,
      [...Object.values(S), BRN, KTA, OLD],
    );
    await db.exec(M75);
  });
  beforeEach(async () => {
    await db.exec("RESET ROLE; UPDATE public.flag SET state = 'everyone'; DELETE FROM public.online_students");
    for (const uid of Object.values(S)) if (uid !== S.ASHA) await lobby(db, uid);
  });

  it('a beat marks only active students online, and returns nothing else', async () => {
    assert.deepEqual(await lobby(db, S.ASHA), {});
    const rows = (await db.query('SELECT student_id FROM public.online_students ORDER BY 1')).rows.map((r) => r.student_id);
    assert.deepEqual(rows, [S.ASHA, S.RAVI, S.KIRAN, S.HIDDEN, S.OLDIE], 'not the inactive student or the teacher');
  });

  it('lists every level and centre, hidden students too, never inactive, staff or a suspended centre', async () => {
    const r = await lobby(db, S.ASHA, { list: true });
    assert.equal(r.count, 3);
    assert.deepEqual(names(r), ['Hidden', 'Kiran', 'Ravi']);
    assert.equal(r.players[0].display_name, 'Ravi', 'classmates first');
    assert.deepEqual(r.players[0], { id: S.RAVI, display_name: 'Ravi', avatar_path: null, centre_name: 'Baran', classmate: true, level: 'Level 4', rating: 1000, busy: false });
  });

  it('lists the same students, with the same details, as live_duel_online_players', async () => {
    for (const state of ['everyone', 'off']) {
      await db.query('UPDATE public.flag SET state = $1', [state]);
      for (const uid of [S.ASHA, S.KIRAN, S.HIDDEN, S.OLDIE]) {
        const r = await lobby(db, uid, { list: true });
        await db.query("SELECT set_config('app.uid', $1, false)", [uid]);
        const old = (await one(db, 'SELECT public.live_duel_online_players(ARRAY(SELECT student_id FROM public.online_students)) AS j')).j;
        const key = (l) => l.map(({ busy, ...p }) => JSON.stringify(Object.entries(p).sort())).sort();
        assert.deepEqual(key(r.players), key(old), `${state} ${uid}`);
        assert.equal(r.count, old.length);
      }
    }
  });

  it('students not seen for 150 seconds are offline', async () => {
    await db.query("UPDATE public.online_students SET seen_at = now() - interval '151 seconds' WHERE student_id = $1", [S.RAVI]);
    await db.query("UPDATE public.online_students SET seen_at = now() - interval '140 seconds' WHERE student_id = $1", [S.KIRAN]);
    const r = await lobby(db, S.ASHA, { list: true, ids: [S.RAVI, S.KIRAN, S.ASHA] });
    assert.deepEqual(names(r), ['Hidden', 'Kiran']);
    assert.deepEqual(r.online_ids, [S.KIRAN], 'never me');
  });

  it('tags students in a round, and clears it', async () => {
    await lobby(db, S.RAVI, { busy: true });
    assert.equal((await lobby(db, S.ASHA, { list: true })).players[0].busy, true);
    await lobby(db, S.RAVI);
    assert.equal((await lobby(db, S.ASHA, { list: true })).players[0].busy, false);
  });

  it('counts everyone but lists 50: up to 25 classmates, then the closest ratings', async () => {
    await db.exec('BEGIN');
    try {
      await db.query(
        `INSERT INTO public.profiles (id, role, level, full_name, centre_id)
         SELECT ('00000000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid, 'student', 'Level 1', 'N' || n, CASE WHEN n <= 100 THEN $1::uuid ELSE $2::uuid END
           FROM generate_series(1, 400) n`, [BRN, KTA]);
      await db.exec(`INSERT INTO public.duel_ratings SELECT id, 1000 + 2 * substr(full_name, 2)::int FROM public.profiles WHERE full_name ~ '^N[0-9]+$';
        INSERT INTO public.online_students (student_id) SELECT student_id FROM public.duel_ratings`);
      const r = await lobby(db, S.ASHA, { list: true });
      assert.equal(r.count, 403);
      assert.equal(r.players.length, 50);
      assert.ok(r.players.filter((p) => p.classmate).length >= 25);
      assert.ok(r.players.some((p) => p.display_name === 'Kiran'), 'an equal rating at another centre is on the list');
      assert.ok(r.players.every((p) => p.rating <= 1100));
    } finally {
      await db.exec('ROLLBACK');
    }
  });

  it('visitors cannot call it and nobody can read the table', async () => {
    await assert.rejects(lobby(db, null), /Not allowed/);
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query('SELECT public.duel_lobby()'), /permission denied/);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.query('SELECT * FROM public.online_students'), /permission denied/);
    await db.exec('RESET ROLE');
  });

  it('rolls back and re-applies cleanly', async () => {
    await db.exec(R75);
    await db.exec(R75);
    assert.equal((await one(db, "SELECT to_regclass('public.online_students') AS t")).t, null);
    await db.exec(M75);
    await db.exec(M75);
  });
});
