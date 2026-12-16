/**
 * Open matchmaking (migration 71): quick match pairs any level and any centre.
 *
 * PGlite with the live duel migrations (31, 34, 35, 43) and 71 on minimal tables:
 *  - live_duel_matchable / _ids accept other centres and other levels when the
 *    open_matchmaking switch is on, and fall back to migration 43 when it is off;
 *  - inactive, hidden-from-leaderboard and staff profiles and suspended centres are never matched;
 *  - live_duel_claim_pair claims a cross-centre pair only through the switch;
 *  - the lobby and direct challenges are unchanged; students cannot call the helpers;
 *  - the rollback brings back migration 43's claim_pair and re-applies cleanly.
 */

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const M31 = read('supabase/migrations/31_live_duels.sql');
const M34 = read('supabase/migrations/34_live_duel_mate_avatars.sql');
const M35 = read('supabase/migrations/35_live_duel_fair_open.sql');
const M43 = read('supabase/migrations/43_cross_centre_live_duels.sql');
const M71 = read('supabase/migrations/71_open_live_matchmaking.sql');
const R71 = read('supabase/rollbacks/71_open_live_matchmaking_rollback.sql');
const M72 = read('supabase/migrations/72_open_live_lobby.sql');
const R72 = read('supabase/rollbacks/72_open_live_lobby_rollback.sql');
const M73 = read('supabase/migrations/73_duels_ignore_leaderboard_hide.sql');
const R73 = read('supabase/rollbacks/73_duels_ignore_leaderboard_hide_rollback.sql');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BRN = id(901);
const KTA = id(902);
const OLD = id(903);
const S = {
  ASHA: id(1), // Baran, Level 2
  RAVI: id(2), // Baran, Level 4
  KIRAN: id(3), // Kota, Level 1
  HIDDEN: id(4), // Kota, hidden from leaderboards
  GONE: id(5), // Kota, inactive
  OLDIE: id(6), // suspended centre
  TEACH: id(7), // Kota teacher
};

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
  CREATE SCHEMA realtime;
  CREATE TABLE realtime.messages (id bigserial PRIMARY KEY, topic text, extension text, event text, payload jsonb, private boolean);
  ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic', true) $$;
  CREATE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean) RETURNS void
    LANGUAGE sql SECURITY DEFINER AS $$
    INSERT INTO realtime.messages (topic, extension, event, payload, private) VALUES (topic, 'broadcast', event, payload, private) $$;
  GRANT USAGE ON SCHEMA realtime, auth TO authenticated, anon, service_role;
  GRANT SELECT, INSERT ON realtime.messages TO authenticated; GRANT USAGE ON SEQUENCE realtime.messages_id_seq TO authenticated;

  CREATE TABLE public.centres (id uuid PRIMARY KEY, name text NOT NULL, code text NOT NULL,
    status text NOT NULL DEFAULT 'active');
  CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, active boolean DEFAULT true, level text,
    full_name text, student_code text, avatar_path text, leaderboard_visible boolean DEFAULT true,
    centre_id uuid REFERENCES public.centres (id));
  CREATE TABLE public.centre_visibility (
    id bigserial PRIMARY KEY,
    source_centre_id uuid NOT NULL REFERENCES public.centres (id),
    viewer_centre_id uuid REFERENCES public.centres (id),
    mode text NOT NULL CHECK (mode IN ('all', 'students', 'top_n')),
    student_ids uuid[], top_n integer,
    purpose text NOT NULL DEFAULT 'duels',
    created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz);
  ALTER TABLE public.centre_visibility ENABLE ROW LEVEL SECURITY;
  CREATE TABLE public.student_xp_events (id bigserial PRIMARY KEY, student_id uuid, day date, xp integer,
    bonus_xp integer DEFAULT 0, source text, source_id text);
  CREATE TABLE public.student_badges (student_id uuid, badge_key text, PRIMARY KEY (student_id, badge_key));
  CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
  CREATE FUNCTION public.display_name_for(p_name text, p_code text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT COALESCE(p_name, p_code) $$;
  CREATE FUNCTION public.avatar_visible(p_student uuid, p_path text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT p_path $$;
  CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.is_teacher(p_uid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.is_teacher_assigned_to_student(p_teacher_id uuid, p_student_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.has_teacher_permission(p_teacher_id uuid, p_permission text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
`;

const FLAGS = `
  CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text NOT NULL, group_name text NOT NULL DEFAULT 'Other',
    description text NOT NULL DEFAULT '', state text NOT NULL DEFAULT 'everyone', sort_order integer NOT NULL DEFAULT 0,
    updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
  CREATE FUNCTION public.feature_allowed_for(p_key text, p_user uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
      WHEN 'off' THEN false
      WHEN 'owner_only' THEN COALESCE((SELECT p.role IN ('owner', 'admin') AND p.active
                                         FROM public.profiles p WHERE p.id = p_user), false)
      ELSE true END
  $$;
`;

async function freshDb() {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(FLAGS);
  for (const sql of [M31, M34, M35]) await db.exec(sql);
  await db.query(
    `INSERT INTO public.centres (id, name, code, status) VALUES
      ($1, 'Baran', 'BRN', 'active'), ($2, 'Kota', 'KTA', 'active'), ($3, 'Old', 'OLD', 'suspended')`,
    [BRN, KTA, OLD],
  );
  await db.query(
    `INSERT INTO public.profiles (id, role, level, full_name, centre_id, leaderboard_visible, active) VALUES
      ($1, 'student', 'Level 2', 'Asha', $8, true, true), ($2, 'student', 'Level 4', 'Ravi', $8, true, true),
      ($3, 'student', 'Level 1', 'Kiran', $9, true, true), ($4, 'student', 'Level 2', 'Hidden', $9, false, true),
      ($5, 'student', 'Level 2', 'Gone', $9, true, false), ($6, 'student', 'Level 2', 'Oldie', $10, true, true),
      ($7, 'teacher', NULL, 'Teach', $9, true, true)`,
    [S.ASHA, S.RAVI, S.KIRAN, S.HIDDEN, S.GONE, S.OLDIE, S.TEACH, BRN, KTA, OLD],
  );
  await db.exec(M43);
  await db.exec(M71);
  return db;
}

const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const one = async (db, sql, params) => (await rows(db, sql, params))[0];
const matchable = async (db, a, b) => (await one(db, 'SELECT public.live_duel_matchable($1, $2) AS ok', [a, b])).ok;
const setFlag = (db, state) => db.query("UPDATE public.feature_flags SET state = $1 WHERE key = 'open_matchmaking'", [state]);

async function as(db, uid, fn) {
  await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE; RESET app.uid;');
  }
}

describe('open matchmaking (migration 71)', () => {
  let db;
  beforeEach(async () => {
    db = await freshDb();
  });

  it('seeds the switch as everyone', async () => {
    const f = await one(db, "SELECT state, group_name FROM public.feature_flags WHERE key = 'open_matchmaking'");
    assert.deepEqual(f, { state: 'everyone', group_name: 'Play' });
  });

  it('matches every centre and every level, never inactive, hidden, staff or suspended centres', async () => {
    assert.equal(await matchable(db, S.ASHA, S.KIRAN), true, 'other centre, other level, no grant');
    assert.equal(await matchable(db, S.ASHA, S.RAVI), true, 'classmate at another level');
    assert.equal(await matchable(db, S.ASHA, S.HIDDEN), false);
    assert.equal(await matchable(db, S.ASHA, S.GONE), false);
    assert.equal(await matchable(db, S.ASHA, S.OLDIE), false);
    assert.equal(await matchable(db, S.ASHA, S.TEACH), false);
    assert.equal(await matchable(db, S.ASHA, S.ASHA), false);
    const r = await one(db, 'SELECT public.live_duel_matchable_ids($1, $2::uuid[]) AS ids',
      [S.ASHA, [...Object.values(S), S.KIRAN]]);
    assert.deepEqual([...r.ids].sort(), [S.RAVI, S.KIRAN].sort());
  });

  it('switched off: back to migration 43 (same centre, or opened centres)', async () => {
    await setFlag(db, 'off');
    assert.equal(await matchable(db, S.ASHA, S.KIRAN), false);
    assert.equal(await matchable(db, S.ASHA, S.RAVI), true, 'classmates stay pairable; the API keeps the level rule');
    await db.query(`INSERT INTO public.centre_visibility (source_centre_id, viewer_centre_id, mode) VALUES ($1, $2, 'all'), ($2, $1, 'all')`, [BRN, KTA]);
    assert.equal(await matchable(db, S.ASHA, S.KIRAN), true, 'grants still work');
    await setFlag(db, 'owner_only');
    await db.query('DELETE FROM public.centre_visibility');
    assert.equal(await matchable(db, S.ASHA, S.KIRAN), false, 'owner_only means students do not get it');
  });

  it('claim_pair claims a cross-centre, cross-level pair once', async () => {
    await db.query(`INSERT INTO public.live_duel_queue (student_id, level, rating) VALUES ($1, 'Level 2', 1000), ($2, 'Level 1', 1040)`,
      [S.ASHA, S.KIRAN]);
    assert.equal((await one(db, 'SELECT public.live_duel_claim_pair($1, $2) AS ok', [S.ASHA, S.KIRAN])).ok, true);
    assert.equal((await one(db, 'SELECT count(*)::int AS n FROM public.live_duel_queue')).n, 0);
    assert.equal((await one(db, 'SELECT public.live_duel_claim_pair($1, $2) AS ok', [S.ASHA, S.KIRAN])).ok, false, 'already claimed');

    await setFlag(db, 'off');
    await db.query(`INSERT INTO public.live_duel_queue (student_id, level, rating) VALUES ($1, 'Level 2', 1000), ($2, 'Level 1', 1040)`,
      [S.ASHA, S.KIRAN]);
    assert.equal((await one(db, 'SELECT public.live_duel_claim_pair($1, $2) AS ok', [S.ASHA, S.KIRAN])).ok, false);
    assert.equal((await one(db, 'SELECT count(*)::int AS n FROM public.live_duel_queue')).n, 2, 'both still queued');
  });

  it('leaves the lobby as it was (own centre, same level)', async () => {
    const r = await as(db, S.ASHA, () => one(db, 'SELECT public.live_duel_online_players($1::uuid[]) AS j', [Object.values(S)]));
    assert.deepEqual(r.j || [], [], 'Ravi is another level, Kiran another centre');
  });

  it('students and anon cannot call the helpers', async () => {
    for (const sql of [
      `SELECT public.live_duel_open_student('${S.KIRAN}')`,
      `SELECT public.live_duel_matchable('${S.ASHA}', '${S.KIRAN}')`,
      `SELECT public.live_duel_matchable_ids('${S.ASHA}', ARRAY['${S.KIRAN}']::uuid[])`,
      `SELECT public.live_duel_claim_pair('${S.ASHA}', '${S.KIRAN}')`,
    ]) {
      await assert.rejects(as(db, S.ASHA, () => db.query(sql)), /permission denied/, sql);
      await db.exec('SET ROLE anon;');
      await assert.rejects(db.query(sql), /permission denied/, `anon: ${sql}`);
      await db.exec('RESET ROLE;');
    }
  });

  it('rollback restores migration 43 quick match and re-applies cleanly', async () => {
    await db.exec(R71);
    await db.exec(R71);
    const left = await rows(db, "SELECT proname FROM pg_proc WHERE proname IN ('live_duel_matchable', 'live_duel_matchable_ids', 'live_duel_open_student')");
    assert.deepEqual(left, []);
    assert.equal((await one(db, "SELECT count(*)::int AS n FROM public.feature_flags WHERE key = 'open_matchmaking'")).n, 0);
    await db.query(`INSERT INTO public.live_duel_queue (student_id, level, rating) VALUES ($1, 'Level 2', 1000), ($2, 'Level 1', 1040)`,
      [S.ASHA, S.KIRAN]);
    assert.equal((await one(db, 'SELECT public.live_duel_claim_pair($1, $2) AS ok', [S.ASHA, S.KIRAN])).ok, false);
    await db.exec(M71);
    await db.exec(M71);
    assert.equal((await one(db, 'SELECT public.live_duel_claim_pair($1, $2) AS ok', [S.ASHA, S.KIRAN])).ok, true);
  });
});

describe('open lobby and challenges (migration 72)', () => {
  let db;
  const ALL = Object.values(S);
  const lobby = async (uid) => {
    const r = await as(db, uid, () => one(db, 'SELECT public.live_duel_online_players($1::uuid[]) AS j', [ALL]));
    return (r.j || []).map((p) => `${p.display_name}:${p.level}`).sort();
  };
  beforeEach(async () => {
    db = await freshDb();
    await db.exec(M72);
  });

  it('lists online students of every level and centre, never hidden, inactive, staff or suspended', async () => {
    assert.deepEqual(await lobby(S.ASHA), ['Kiran:Level 1', 'Ravi:Level 4']);
  });

  it('switched off: same level, own or opened centres again', async () => {
    await setFlag(db, 'off');
    assert.deepEqual(await lobby(S.ASHA), []);
    await db.query("UPDATE public.profiles SET level = 'Level 2' WHERE id = $1", [S.RAVI]);
    assert.deepEqual(await lobby(S.ASHA), ['Ravi:Level 2']);
  });

  it('accepting a cross-level, cross-centre challenge works, and is refused once switched off', async () => {
    const invite = async () => (await one(db,
      `INSERT INTO public.live_duels (kind, status, a_id, b_id, level, category_id, category_name, seed, questions, invite_expires_at)
       VALUES ('challenge', 'invited', $1, $2, 'Level 2', $3, '1d3r', 1, '[]'::jsonb, now() + interval '1 minute') RETURNING id`,
      [S.ASHA, S.KIRAN, id(800)])).id;
    const first = await invite();
    const ok = await as(db, S.KIRAN, () => one(db, 'SELECT public.live_duel_respond($1, true) AS r', [first]));
    assert.equal(ok.r.ok, true, JSON.stringify(ok.r));
    await setFlag(db, 'off');
    const second = await invite();
    const no = await as(db, S.KIRAN, () => one(db, 'SELECT public.live_duel_respond($1, true) AS r', [second]));
    assert.equal(no.r.ok, false);
  });

  it('rollback brings back the migration 43 lobby and re-applies cleanly', async () => {
    await db.exec(R72);
    assert.deepEqual(await lobby(S.ASHA), []);
    await db.exec(M72);
    await db.exec(M72);
    assert.deepEqual(await lobby(S.ASHA), ['Kiran:Level 1', 'Ravi:Level 4']);
  });
});

describe('hidden-from-leaderboard students in duels (migration 73)', () => {
  let db;
  const lobby = async (uid) => {
    const r = await as(db, uid, () => one(db, 'SELECT public.live_duel_online_players($1::uuid[]) AS j', [Object.values(S)]));
    return (r.j || []).map((p) => p.display_name).sort();
  };
  beforeEach(async () => {
    db = await freshDb();
    await db.exec(M72);
    await db.exec(M73);
  });

  it('lists and matches hidden students, never inactive, staff or suspended centres', async () => {
    assert.deepEqual(await lobby(S.ASHA), ['Hidden', 'Kiran', 'Ravi']);
    assert.equal(await matchable(db, S.ASHA, S.HIDDEN), true);
    assert.equal(await matchable(db, S.HIDDEN, S.KIRAN), true, 'a hidden student can find others too');
    assert.deepEqual(await lobby(S.HIDDEN), ['Asha', 'Kiran', 'Ravi']);
  });

  it('switched off: hidden students stay out again', async () => {
    await setFlag(db, 'off');
    await db.query("UPDATE public.profiles SET level = 'Level 2', centre_id = $2 WHERE id = $1", [S.HIDDEN, BRN]);
    assert.deepEqual(await lobby(S.ASHA), []);
  });

  it('rollback restores the 72 lobby and re-applies cleanly', async () => {
    await db.exec(R73);
    assert.deepEqual(await lobby(S.ASHA), ['Kiran', 'Ravi']);
    await db.exec(M73);
    await db.exec(M73);
    assert.deepEqual(await lobby(S.ASHA), ['Hidden', 'Kiran', 'Ravi']);
  });
});
