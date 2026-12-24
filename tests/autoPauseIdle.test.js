/**
 * Migration 63: pause students after 7 days without practice.
 *
 *  On PGlite after migrations 30, 32, 33 and 36: practice detection across tables,
 *  the fresh start when the switch turns on, dry run, nightly pause with reason
 *  "inactivity", teachers switching their own students on and off, the 7 fresh days
 *  after reactivation, lists per role and the student's own status. Plus the pure
 *  helpers in js/inactivity.js.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { autoPauseButton, inactivityLabel, loginMessageFor, nudgeText } from '../js/inactivity.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MIGRATION_30 = read('supabase/migrations/30_multi_centre_schema.sql');
const MIGRATION_32 = read('supabase/migrations/32_multi_centre_data.sql');
const MIGRATION_33 = read('supabase/migrations/33_centres_guard.sql');
const MIGRATION_36 = read('supabase/migrations/36_centre_head_panel.sql');
const MIGRATION_63 = read('supabase/migrations/63_auto_pause_idle_students.sql');
const ROLLBACK_63 = read('supabase/rollbacks/63_auto_pause_idle_students_rollback.sql');
const MIGRATION_78 = read('supabase/migrations/78_auto_pause_exemptions.sql');
const ROLLBACK_78 = read('supabase/rollbacks/78_auto_pause_exemptions_rollback.sql');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const P = {
  OWNER: id(1), DIRECTOR: id(2),
  HEAD_B: id(10), VICE_B: id(11), TCH_B: id(12), STU_B1: id(13), STU_B2: id(14),
  HEAD_K: id(20), TCH_K: id(21), STU_K: id(22),
};

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

  CREATE FUNCTION public.is_standard_student_level(l text) RETURNS boolean LANGUAGE sql IMMUTABLE
    AS $$ SELECT l IN ('Level 1', 'Level 2', 'Level 3', 'Master') $$;

  CREATE TABLE public.profiles (
    id uuid PRIMARY KEY,
    student_code text UNIQUE,
    full_name text,
    role text NOT NULL,
    level text,
    active boolean NOT NULL DEFAULT true,
    deleted_at timestamptz,
    deleted_by uuid,
    created_at timestamptz NOT NULL DEFAULT now() - interval '60 days',
    CONSTRAINT profiles_role_check CHECK (role IN ('student', 'teacher', 'admin')),
    CONSTRAINT profiles_level_allowed CHECK (level IS NULL OR public.is_standard_student_level(level)
      OR (role = 'teacher' AND level = 'Teacher') OR (role = 'admin' AND level = 'Admin'))
  );
  CREATE TABLE public.teacher_permissions (
    teacher_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    can_view_students boolean NOT NULL DEFAULT true,
    can_mark_attendance boolean NOT NULL DEFAULT true,
    can_correct_attendance boolean NOT NULL DEFAULT true,
    can_generate_reports boolean NOT NULL DEFAULT true,
    can_manage_tasks boolean NOT NULL DEFAULT true,
    can_manage_tests boolean NOT NULL DEFAULT true,
    can_publish_announcements boolean NOT NULL DEFAULT true,
    can_manage_resources boolean NOT NULL DEFAULT true,
    can_review_scores boolean NOT NULL DEFAULT true,
    can_request_corrections boolean NOT NULL DEFAULT true,
    can_schedule_live_classes boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid
  );
  CREATE TABLE public.teacher_student_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    assigned_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (teacher_id, student_id)
  );
  CREATE TABLE public.teacher_audit_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    actor_id uuid NOT NULL REFERENCES public.profiles(id),
    action text NOT NULL CHECK (action IN ('create_teacher', 'update_permissions', 'assign_students',
      'unassign_students', 'activate', 'deactivate', 'reset_password')),
    details jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE public.results (id serial PRIMARY KEY, student_id uuid, entry_date date, total int);
  CREATE TABLE public.drill_sessions (id serial PRIMARY KEY, student_id uuid, submitted_at timestamptz);
  CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text NOT NULL, group_name text NOT NULL DEFAULT 'Other',
    description text NOT NULL DEFAULT '', state text NOT NULL DEFAULT 'everyone', sort_order integer NOT NULL DEFAULT 0,
    updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
  CREATE FUNCTION public.is_teacher(p_uid uuid DEFAULT auth.uid()) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
    AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_uid AND role IN ('teacher', 'vice_centre_head') AND active AND deleted_at IS NULL) $$;
  CREATE FUNCTION public.has_teacher_permission(p_uid uuid, p_perm text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
    AS $$ SELECT COALESCE((SELECT CASE p_perm WHEN 'view_students' THEN can_view_students ELSE true END
                             FROM public.teacher_permissions WHERE teacher_id = p_uid), true) $$;
  CREATE FUNCTION public.is_teacher_assigned_to_student(p_teacher_id uuid, p_student_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
    AS $$ SELECT EXISTS (SELECT 1 FROM public.teacher_student_assignments WHERE teacher_id = p_teacher_id AND student_id = p_student_id) $$;
  GRANT SELECT, UPDATE ON public.profiles TO authenticated;
  GRANT ALL ON public.profiles TO service_role;

  CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
    AS $$ SELECT COALESCE((SELECT role = 'admin' AND active FROM public.profiles WHERE id = auth.uid()), false) $$;
  CREATE FUNCTION public.profiles_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  BEGIN RETURN NEW; END $$;
  CREATE TRIGGER profiles_guard BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_guard();
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
    USING (id = auth.uid() OR public.is_admin());
  CREATE POLICY profiles_admin_update ON public.profiles FOR UPDATE TO authenticated
    USING (public.is_admin()) WITH CHECK (public.is_admin());

  INSERT INTO public.profiles (id, student_code, full_name, role, level) VALUES
    ('${P.OWNER}', 'ADMIN01', 'Owner', 'admin', 'Admin'),
    ('${P.DIRECTOR}', 'DIR01', 'Director', 'student', NULL),
    ('${P.HEAD_B}', 'HEADB', 'Head Baran', 'student', NULL),
    ('${P.VICE_B}', 'VICEB', 'Vice Baran', 'teacher', 'Teacher'),
    ('${P.TCH_B}', 'TCHB', 'Teacher Baran', 'teacher', 'Teacher'),
    ('${P.STU_B1}', 'STUB1', 'Asha', 'student', 'Level 1'),
    ('${P.STU_B2}', 'STUB2', 'Ravi', 'student', NULL),
    ('${P.HEAD_K}', 'HEADK', 'Head Kota', 'student', NULL),
    ('${P.TCH_K}', 'TCHK', 'Teacher Kota', 'teacher', 'Teacher'),
    ('${P.STU_K}', 'STUK', 'Kiran', 'student', 'Level 2');
`;

async function as(db, uid, role = 'authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(`SET ROLE ${role}`);
}

async function attempt(db, sql, params = []) {
  try {
    const { rows } = await db.query(sql, params);
    return { ok: true, rows };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function rows(db, sql, params = []) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
  return (await db.query(sql, params)).rows;
}

const call = (db, fn, args = []) => {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  return attempt(db, `SELECT public.${fn}(${list}) AS r`, args);
};

const daysAgo = (n) => `((now() AT TIME ZONE 'Asia/Kolkata')::date - ${n})`;
const setSwitch = (db, state) => rows(db, "UPDATE public.feature_flags SET state = $1 WHERE key = 'auto_pause_idle'", [state]);
const runJob = async (db) => (await rows(db, 'SELECT public.run_inactivity_pause() AS r'))[0].r;
const active = async (db, who) => (await rows(db, 'SELECT active FROM public.profiles WHERE id = $1', [who]))[0].active;
const startedDaysAgo = (db, n) => rows(db, `UPDATE public.inactivity_settings SET started_on = ${daysAgo(n)}`);

/**
 * Centres BRN (default) and KTA. TCH_B teaches STU_B1; STU_B2 has no teacher.
 * Practice: STU_B1 scoresheet 9 days ago, STU_B2 a drill 3 days ago, STU_K nothing.
 */
async function freshDb() {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(MIGRATION_30);
  await db.exec(MIGRATION_32);
  await db.exec(MIGRATION_33);
  await db.exec(MIGRATION_36);
  await db.exec(MIGRATION_63);
  await as(db, P.OWNER);
  const k = await attempt(db, "INSERT INTO public.centres (name, code) VALUES ('Kota Centre', 'KTA') RETURNING id");
  assert.equal(k.ok, true, k.error);
  const kta = k.rows[0].id;
  const [{ id: brn }] = await rows(db, "SELECT id FROM public.centres WHERE code = 'BRN'");
  await rows(db, 'UPDATE public.profiles SET centre_id = $1 WHERE id = ANY ($2::uuid[])', [kta, [P.TCH_K, P.STU_K]]);
  await as(db, P.OWNER);
  for (const [target, role, centre] of [
    [P.DIRECTOR, 'director', null],
    [P.HEAD_B, 'centre_head', brn],
    [P.HEAD_K, 'centre_head', kta],
  ]) {
    const r = await call(db, 'set_person_role', [target, role, centre]);
    assert.equal(r.ok, true, r.error);
  }
  await rows(db, 'INSERT INTO public.teacher_student_assignments (teacher_id, student_id) VALUES ($1, $2)', [P.TCH_B, P.STU_B1]);
  await rows(db, `INSERT INTO public.results (student_id, entry_date, total) VALUES
      ($1, ${daysAgo(9)}, 50), ($1, ${daysAgo(2)}, 0)`, [P.STU_B1]);
  await rows(db, "INSERT INTO public.drill_sessions (student_id, submitted_at) VALUES ($1, now() - interval '3 days')", [P.STU_B2]);
  return { db, brn, kta };
}

describe('migration 63: what counts as practice', () => {
  it('takes the latest day across tables and ignores empty scoresheet rows', async () => {
    const { db } = await freshDb();
    const r = await rows(db, 'SELECT student_id, last_day::text AS d FROM public.student_last_practice() ORDER BY student_id');
    const today = (await rows(db, "SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d"))[0].d;
    const map = Object.fromEntries(r.map((x) => [x.student_id, x.d]));
    assert.ok(map[P.STU_B1], 'STU_B1 has practice');
    assert.equal(map[P.STU_K], undefined);
    const diff = (d) => Math.round((new Date(today) - new Date(d)) / 86400000);
    assert.equal(diff(map[P.STU_B1]), 9, 'the 0-total row two days ago does not count');
    assert.ok([3, 4].includes(diff(map[P.STU_B2])));
  });
});

describe('migration 63: switch and nightly job', () => {
  it('Off: nobody is paused, and the lists still show real idleness', async () => {
    const { db } = await freshDb();
    const r = await runJob(db);
    assert.equal(r.paused, 0);
    assert.equal(await active(db, P.STU_B1), true);
    await as(db, P.OWNER);
    const o = await call(db, 'inactivity_overview');
    assert.equal(o.ok, true, o.error);
    const b1 = o.rows[0].r.students.find((s) => s.id === P.STU_B1);
    assert.equal(b1.days_missed, 8);
    assert.equal(b1.due, true, 'dry-run list shows who is really idle');
  });

  it('switching on gives everyone 7 fresh days, then pauses only the truly idle', async () => {
    const { db } = await freshDb();
    await setSwitch(db, 'everyone');
    let r = await runJob(db);
    assert.equal(r.paused, 0, 'first run only starts the clock');
    assert.ok(r.started_on);
    assert.equal(await active(db, P.STU_B1), true);

    // 8 days later (started 8 days ago = 7 full days missed since)
    await startedDaysAgo(db, 8);
    r = await runJob(db);
    assert.equal(r.paused >= 1, true);
    assert.equal(await active(db, P.STU_B1), false);
    assert.equal(await active(db, P.STU_B2), true, 'practised 3 days ago');
    const st = await rows(db, 'SELECT deactivated_reason FROM public.student_activity_state WHERE student_id = $1', [P.STU_B1]);
    assert.equal(st[0].deactivated_reason, 'inactivity');
    const log = await rows(db, "SELECT action, reason, idle_days FROM public.student_activation_log WHERE student_id = $1", [P.STU_B1]);
    assert.deepEqual(log.map((l) => [l.action, l.reason]), [['deactivate', 'inactivity']]);
    assert.ok(log[0].idle_days >= 7);
    // Staff are never paused.
    assert.equal(await active(db, P.TCH_B), true);
  });

  it('6 missed days is not enough', async () => {
    const { db } = await freshDb();
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 7);
    await rows(db, `UPDATE public.results SET entry_date = ${daysAgo(7)} WHERE student_id = $1 AND total > 0`, [P.STU_B1]);
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), true);
  });

  it('new students get 7 days from the day the account was made', async () => {
    const { db } = await freshDb();
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 30);
    await rows(db, "UPDATE public.profiles SET created_at = now() - interval '2 days' WHERE id = $1", [P.STU_K]);
    await runJob(db);
    assert.equal(await active(db, P.STU_K), true);
  });

  it('dry run (Only me) pauses nobody and resets the start day', async () => {
    const { db } = await freshDb();
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 20);
    await setSwitch(db, 'owner_only');
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), true);
    const s = await rows(db, 'SELECT started_on FROM public.inactivity_settings');
    assert.equal(s[0].started_on, null);
  });

  it('only the scheduler runs the job', async () => {
    const { db } = await freshDb();
    for (const who of [P.OWNER, P.HEAD_B, P.TCH_B, P.STU_B1]) {
      await as(db, who);
      const r = await call(db, 'run_inactivity_pause');
      assert.equal(r.ok, false, `${who} must not run the job`);
    }
    await as(db, '', 'anon');
    const r = await call(db, 'run_inactivity_pause');
    assert.equal(r.ok, false, 'anon must not run the job');
  });
});

describe('migration 63: teachers switch their own students on and off', () => {
  async function paused() {
    const ctx = await freshDb();
    await setSwitch(ctx.db, 'everyone');
    await startedDaysAgo(ctx.db, 10);
    await runJob(ctx.db);
    assert.equal(await active(ctx.db, P.STU_B1), false);
    return ctx;
  }

  it('the assigned teacher reactivates; the clock restarts today', async () => {
    const { db } = await paused();
    await as(db, P.TCH_B);
    const r = await call(db, 'set_student_active', [P.STU_B1, true]);
    assert.equal(r.ok, true, r.error);
    assert.equal(await active(db, P.STU_B1), true);
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), true, 'not paused again the same night');
    const st = await rows(db, "SELECT deactivated_reason, clock_from = (now() AT TIME ZONE 'Asia/Kolkata')::date AS today FROM public.student_activity_state WHERE student_id = $1", [P.STU_B1]);
    assert.equal(st[0].deactivated_reason, null);
    assert.equal(st[0].today, true);
    const log = await rows(db, 'SELECT action, reason, actor_id FROM public.student_activation_log WHERE student_id = $1 ORDER BY id', [P.STU_B1]);
    assert.deepEqual(log.map((l) => [l.action, l.reason]), [['deactivate', 'inactivity'], ['activate', 'staff']]);
    assert.equal(log[1].actor_id, P.TCH_B);
  });

  it('a teacher deactivates their own student with reason staff', async () => {
    const { db } = await freshDb();
    await as(db, P.TCH_B);
    const r = await call(db, 'set_student_active', [P.STU_B1, false]);
    assert.equal(r.ok, true, r.error);
    const st = await rows(db, 'SELECT deactivated_reason, deactivated_by FROM public.student_activity_state WHERE student_id = $1', [P.STU_B1]);
    assert.equal(st[0].deactivated_reason, 'staff');
    assert.equal(st[0].deactivated_by, P.TCH_B);
  });

  it("a teacher cannot touch someone else's student, staff, or without view permission", async () => {
    const { db } = await freshDb();
    await as(db, P.TCH_B);
    let r = await call(db, 'set_student_active', [P.STU_B2, false]);
    assert.equal(r.ok, false);
    assert.match(r.error, /own students/);
    r = await call(db, 'set_student_active', [P.TCH_K, false]);
    assert.equal(r.ok, false);
    await as(db, P.TCH_K);
    r = await call(db, 'set_student_active', [P.STU_B1, false]);
    assert.equal(r.ok, false);
    await rows(db, 'INSERT INTO public.teacher_permissions (teacher_id, can_view_students) VALUES ($1, false)', [P.TCH_B]);
    await as(db, P.TCH_B);
    r = await call(db, 'set_student_active', [P.STU_B1, false]);
    assert.equal(r.ok, false);
  });

  it('heads manage their own centre only; students cannot', async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    let r = await call(db, 'set_student_active', [P.STU_B2, false]);
    assert.equal(r.ok, true, r.error);
    r = await call(db, 'set_student_active', [P.STU_K, false]);
    assert.equal(r.ok, false);
    await as(db, P.STU_B1);
    r = await call(db, 'set_student_active', [P.STU_B1, true]);
    assert.equal(r.ok, false);
  });

  it('the centre panel path (direct update) is logged as staff too', async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    const r = await call(db, 'centre_set_active', [P.STU_B2, false]);
    assert.equal(r.ok, true, r.error);
    const st = await rows(db, 'SELECT deactivated_reason FROM public.student_activity_state WHERE student_id = $1', [P.STU_B2]);
    assert.equal(st[0].deactivated_reason, 'staff');
  });
});

describe('migration 63: lists and the student status', () => {
  it('teachers see their students, heads their centre, students are refused', async () => {
    const { db } = await freshDb();
    await as(db, P.TCH_B);
    let r = await call(db, 'inactivity_overview');
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(r.rows[0].r.students.map((s) => s.id), [P.STU_B1]);
    await as(db, P.HEAD_K);
    r = await call(db, 'inactivity_overview');
    assert.deepEqual(r.rows[0].r.students.map((s) => s.id), [P.STU_K]);
    const [{ id: brn }] = await rows(db, "SELECT id FROM public.centres WHERE code = 'BRN'");
    await as(db, P.HEAD_K);
    r = await call(db, 'inactivity_overview', [brn]);
    assert.deepEqual(r.rows[0].r.students.map((s) => s.id), [P.STU_K], 'a head cannot ask for another centre');
    await as(db, P.STU_B1);
    r = await call(db, 'inactivity_overview');
    assert.equal(r.ok, false);
  });

  it('my_account_status says why a paused student cannot sign in, and warns only when on', async () => {
    const { db } = await freshDb();
    await as(db, P.STU_B2);
    let r = await call(db, 'my_account_status');
    assert.equal(r.rows[0].r.days_left, null, 'no warning while Off');
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 10);
    await as(db, P.STU_B2);
    r = await call(db, 'my_account_status');
    assert.equal(typeof r.rows[0].r.days_left, 'number');
    await runJob(db);
    await as(db, P.STU_B1);
    r = await call(db, 'my_account_status');
    assert.equal(r.ok, true, r.error);
    assert.deepEqual([r.rows[0].r.active, r.rows[0].r.reason], [false, 'inactivity']);
  });

  it('the owner can change the number of days; others cannot', async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    assert.equal((await call(db, 'inactivity_set_days', [10])).ok, false);
    await as(db, P.OWNER);
    assert.equal((await call(db, 'inactivity_set_days', [2])).ok, false);
    const r = await call(db, 'inactivity_set_days', [10]);
    assert.equal(r.ok, true, r.error);
  });

  it('is safe to run twice and rolls back cleanly', async () => {
    const { db } = await freshDb();
    await db.exec('RESET ROLE');
    await db.exec(MIGRATION_63);
    await db.exec(ROLLBACK_63);
    const fn = await rows(db, "SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('set_student_active', 'run_inactivity_pause')");
    assert.equal(fn[0].n, 0);
    const t = await rows(db, "SELECT to_regclass('public.student_activation_log') AS t");
    assert.ok(t[0].t, 'history table is kept');
  });
});

describe('js/inactivity.js', () => {
  it('login message for paused vs staff-deactivated', () => {
    assert.match(loginMessageFor({ reason: 'inactivity', idle_days: 7 }), /7 days.*teacher/);
    assert.match(loginMessageFor({ reason: 'staff' }), /deactivated.*teacher/);
    assert.match(loginMessageFor(null), /deactivated.*teacher/);
  });

  it('nudge only near the end', () => {
    assert.equal(nudgeText(null), '');
    assert.equal(nudgeText(5), '');
    assert.match(nudgeText(1), /today/);
    assert.match(nudgeText(2), /2 days/);
  });

  it('row labels', () => {
    assert.equal(inactivityLabel({ active: false, reason: 'inactivity' }).text, 'Paused: no practice');
    assert.equal(inactivityLabel({ active: false, reason: 'staff' }), null);
    assert.equal(inactivityLabel({ active: true, days_left: 1, due: false }, 'everyone').text, 'Pauses tonight');
    assert.equal(inactivityLabel({ active: true, days_left: 2, due: false }, 'everyone').text, '2 days left');
    assert.equal(inactivityLabel({ active: true, days_left: 6 }, 'everyone'), null);
    assert.equal(inactivityLabel({ active: true, due: true, days_left: 0 }, 'owner_only').text, 'Would pause');
    assert.equal(inactivityLabel({ active: true, due: true }, 'off'), null);
  });
});

async function db78() {
  const ctx = await freshDb();
  await ctx.db.exec('RESET ROLE');
  await ctx.db.exec(MIGRATION_78);
  return ctx;
}

describe('migration 79: the account check looks up one student', () => {
  it('answers exactly as migration 78 did, and rolls back to it', async () => {
    const { db } = await db78();
    const helper = read('supabase/migrations/74_fast_reads.sql').match(/CREATE OR REPLACE FUNCTION public\.student_last_practice_of[\s\S]*?\$function\$;/)[0];
    await db.exec('RESET ROLE');
    // The one-student helper reads every practice table by name, so all must exist.
    for (const [table, col] of [['activity_results', 'created_at'], ['skill_attempts', 'created_at'], ['simple_practice_results', 'created_at'],
      ['daily_challenge_attempts', 'submitted_at'], ['weekly_test_attempts', 'finished_at'], ['weekly_test_practice_attempts', 'finished_at'],
      ['journey_sessions', 'submitted_at'], ['live_duel_answers', 'created_at'], ['jmcwc_attempts', 'created_at']]) {
      await db.exec(`CREATE TABLE public.${table} (student_id uuid, ${col} timestamptz)`);
    }
    await rows(db, "INSERT INTO public.skill_attempts VALUES ($1, now() - interval '3 days')", [P.STU_K]);
    await rows(db, "UPDATE public.profiles SET level = 'Master' WHERE id = $1", [P.STU_B2]);
    const answers = async () => {
      const out = [];
      for (const state of ['off', 'owner_only', 'everyone']) {
        await db.exec('RESET ROLE');
        await setSwitch(db, state);
        await startedDaysAgo(db, 5);
        for (const exempt of [false, true]) {
          await db.exec('RESET ROLE');
          await rows(db, 'INSERT INTO public.student_activity_state (student_id, exempt) VALUES ($1, $2) ON CONFLICT (student_id) DO UPDATE SET exempt = $2', [P.STU_K, exempt]);
          for (const who of [P.STU_B1, P.STU_B2, P.STU_K, P.TCH_B]) {
            await as(db, who);
            out.push((await call(db, 'my_account_status')).rows[0].r);
          }
        }
      }
      await db.exec('RESET ROLE');
      return out;
    };
    const before = await answers();
    assert.ok(before.some((r) => r.days_left != null) && before.some((r) => r.exempt));
    await db.exec(helper);
    await db.exec(read('supabase/migrations/79_fast_account_status.sql'));
    assert.deepEqual(await answers(), before);
    await db.exec(read('supabase/rollbacks/79_fast_account_status_rollback.sql'));
    assert.deepEqual(await answers(), before);
  });
});

describe('migration 78: who is never auto-paused', () => {
  it('Master level students are never paused', async () => {
    const { db } = await db78();
    await rows(db, "UPDATE public.profiles SET level = 'Master' WHERE id = $1", [P.STU_B1]);
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 10);
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), true);
    assert.equal(await active(db, P.STU_K), false, 'other levels still pause');
    const [st] = await rows(db, 'SELECT exempt, exempt_reason, due FROM public.student_idle_status() WHERE student_id = $1', [P.STU_B1]);
    assert.deepEqual([st.exempt, st.exempt_reason, st.due], [true, 'level', false]);
  });

  it('the level check covers Master, Grandmaster and Graduate in any case', async () => {
    const { db } = await db78();
    const r = await rows(db, "SELECT public.auto_pause_exempt_level(x) AS e, x FROM unnest(ARRAY['Master', ' grandmaster', 'GRADUATE', 'Level 6', NULL]) x");
    assert.deepEqual(r.map((x) => x.e), [true, true, true, false, false]);
  });

  it('switches back on top-level students already paused for inactivity, not staff-deactivated ones', async () => {
    const { db } = await freshDb();
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 10);
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), false);
    await rows(db, "UPDATE public.profiles SET level = 'Master' WHERE id = ANY ($1::uuid[])", [[P.STU_B1, P.STU_B2]]);
    await as(db, P.HEAD_B);
    assert.equal((await call(db, 'set_student_active', [P.STU_B2, false])).ok, true);
    await db.exec('RESET ROLE');
    await db.exec(MIGRATION_78);
    assert.equal(await active(db, P.STU_B1), true, 'paused Master switched back on');
    assert.equal(await active(db, P.STU_B2), false, 'staff deactivation is left alone');
  });

  it('a teacher turns the auto-pause off for their own student, and on again', async () => {
    const { db } = await db78();
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 10);
    await as(db, P.TCH_B);
    let r = await call(db, 'set_student_auto_pause', [P.STU_B1, false]);
    assert.equal(r.ok, true, r.error);
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), true);
    await as(db, P.TCH_B);
    const o = await call(db, 'inactivity_overview');
    const b1 = o.rows[0].r.students.find((x) => x.id === P.STU_B1);
    assert.deepEqual([b1.exempt, b1.exempt_reason], [true, 'staff']);
    await as(db, P.STU_B1);
    r = await call(db, 'my_account_status');
    assert.equal(r.rows[0].r.days_left, null, 'no warning for an exempt student');
    await as(db, P.TCH_B);
    r = await call(db, 'set_student_auto_pause', [P.STU_B1, true]);
    assert.equal(r.ok, true, r.error);
    await runJob(db);
    assert.equal(await active(db, P.STU_B1), false);
    const log = await rows(db, "SELECT action FROM public.student_activation_log WHERE student_id = $1 ORDER BY id", [P.STU_B1]);
    assert.deepEqual(log.map((l) => l.action), ['auto_pause_off', 'auto_pause_on', 'deactivate']);
  });

  it('others cannot change it; heads can for their centre', async () => {
    const { db } = await db78();
    for (const who of [P.TCH_K, P.STU_B1, P.HEAD_K]) {
      await as(db, who);
      const r = await call(db, 'set_student_auto_pause', [P.STU_B1, false]);
      assert.equal(r.ok, false, `${who} must be refused`);
    }
    await as(db, P.HEAD_B);
    assert.equal((await call(db, 'set_student_auto_pause', [P.STU_B2, false])).ok, true);
    await as(db, P.OWNER);
    assert.equal((await call(db, 'set_student_auto_pause', [P.STU_K, false])).ok, true);
  });

  it('is safe to run twice and rolls back to the 63 functions', async () => {
    const { db } = await db78();
    await db.exec(MIGRATION_78);
    await db.exec(ROLLBACK_78);
    const fn = await rows(db, "SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('set_student_auto_pause', 'auto_pause_exempt_level')");
    assert.equal(fn[0].n, 0);
    await setSwitch(db, 'everyone');
    await startedDaysAgo(db, 10);
    const r = await runJob(db);
    assert.ok(r.paused >= 1, 'the 63 job still works after rollback');
  });

  it('labels and buttons', () => {
    assert.equal(inactivityLabel({ active: true, exempt: true, exempt_reason: 'level' }, 'everyone').text, 'Never paused (level)');
    assert.equal(inactivityLabel({ active: true, exempt: true, exempt_reason: 'staff' }, 'everyone').text, 'Auto-pause off');
    assert.equal(inactivityLabel({ active: true, exempt: true, exempt_reason: 'staff' }, 'off'), null);
    assert.equal(autoPauseButton({ active: true, exempt: true, exempt_reason: 'level' }, 'everyone'), null);
    assert.equal(autoPauseButton({ active: true, exempt: false }, 'off'), null);
    assert.equal(autoPauseButton({ active: false }, 'everyone'), null);
    assert.equal(autoPauseButton({ active: true, exempt: false }, 'everyone').on, true);
    assert.equal(autoPauseButton({ active: true, exempt: true, exempt_reason: 'staff' }, 'everyone').label, 'Turn auto-pause on');
  });
});
