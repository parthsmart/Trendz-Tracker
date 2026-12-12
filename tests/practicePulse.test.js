/**
 * Migration 65: practice_pulse() for staff homes (today / this week / last week).
 *
 *  On PGlite after migrations 30, 32, 33, 36 and 63 (same base as autoPauseIdle.test.js):
 *  week counting across tables, the 0-total rule, who sees which students, rollback.
 *  Plus the pure weekPulse() helper in js/practicePulse.js.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { weekPulse, weekPulseText } from '../js/practicePulse.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MIGRATION_30 = read('supabase/migrations/30_multi_centre_schema.sql');
const MIGRATION_32 = read('supabase/migrations/32_multi_centre_data.sql');
const MIGRATION_33 = read('supabase/migrations/33_centres_guard.sql');
const MIGRATION_36 = read('supabase/migrations/36_centre_head_panel.sql');
const MIGRATION_63 = read('supabase/migrations/63_auto_pause_idle_students.sql');
const MIGRATION_65 = read('supabase/migrations/65_practice_pulse.sql');
const ROLLBACK_65 = read('supabase/rollbacks/65_practice_pulse_rollback.sql');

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

/**
 * Same data as autoPauseIdle.test.js: STU_B1 scoresheet 9 days ago (and a 0-total row
 * 2 days ago), STU_B2 a drill 3 days ago, STU_K nothing. TCH_B teaches STU_B1.
 */
async function freshDb() {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(MIGRATION_30);
  await db.exec(MIGRATION_32);
  await db.exec(MIGRATION_33);
  await db.exec(MIGRATION_36);
  await db.exec(MIGRATION_63);
  await db.exec(MIGRATION_65);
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

const byId = (pulse) => Object.fromEntries(pulse.students.map((s) => [s.id, s]));

describe('migration 65: practice_pulse', () => {
  it('counts practice days this week and last week across tables', async () => {
    const { db } = await freshDb();
    await rows(db, `INSERT INTO public.results (student_id, entry_date, total) VALUES ($1, ${daysAgo(0)}, 40)`, [P.STU_K]);
    await as(db, P.OWNER);
    const r = await call(db, 'practice_pulse');
    assert.equal(r.ok, true, r.error);
    const s = byId(r.rows[0].r);
    assert.deepEqual([s[P.STU_B1].this_week, s[P.STU_B1].last_week, s[P.STU_B1].today], [0, 1, false], '9 days ago is last week; the 0-total row does not count');
    assert.equal(s[P.STU_B2].this_week, 1, 'drill 3 days ago');
    assert.equal(s[P.STU_B2].last_week, 0);
    assert.equal(s[P.STU_K].today, true);
    assert.equal(s[P.STU_K].this_week, 1);
    assert.equal(s[P.TCH_B], undefined, 'staff are not listed');
  });

  it('heads see their centre, teachers their students, students nothing', async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    let r = await call(db, 'practice_pulse');
    assert.equal(r.ok, true, r.error);
    let ids = Object.keys(byId(r.rows[0].r));
    assert.ok(ids.includes(P.STU_B1) && ids.includes(P.STU_B2));
    assert.ok(!ids.includes(P.STU_K), 'not another centre');

    await as(db, P.TCH_B);
    r = await call(db, 'practice_pulse');
    assert.equal(r.ok, true, r.error);
    ids = Object.keys(byId(r.rows[0].r));
    assert.deepEqual(ids, [P.STU_B1]);

    await as(db, P.STU_B1);
    r = await call(db, 'practice_pulse');
    assert.equal(r.ok, false);
    assert.match(r.error, /Only staff/);

    await as(db, null, 'anon');
    r = await call(db, 'practice_pulse');
    assert.equal(r.ok, false);
  });

  it('owners can narrow to one centre', async () => {
    const { db, kta } = await freshDb();
    await as(db, P.OWNER);
    const r = await call(db, 'practice_pulse', [kta]);
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(Object.keys(byId(r.rows[0].r)), [P.STU_K]);
  });

  it('the internal helper is not callable by signed-in users, and rollback removes both', async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    const r = await attempt(db, 'SELECT * FROM public.student_practice_between(current_date - 13, current_date)');
    assert.equal(r.ok, false);
    await db.exec('RESET ROLE');
    await db.exec(ROLLBACK_65);
    const left = await rows(db, "SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('practice_pulse', 'student_practice_between')");
    assert.equal(left[0].n, 0);
  });
});

describe('weekPulse (js/practicePulse.js)', () => {
  const pulse = {
    students: [
      { id: 'a', active: true, today: true, this_week: 3, last_week: 2 },
      { id: 'b', active: true, today: false, this_week: 1, last_week: 0 },
      { id: 'c', active: true, today: false, this_week: 0, last_week: 4 },
      { id: 'd', active: false, today: false, this_week: 0, last_week: 1 },
    ],
  };

  it('counts active students who practised in each week', () => {
    assert.deepEqual(weekPulse(pulse), { thisWeek: 2, lastWeek: 2, active: 3, today: 1, change: 0 });
    assert.deepEqual(weekPulse(pulse, { ids: new Set(['a', 'c']) }), { thisWeek: 1, lastWeek: 2, active: 2, today: 1, change: -1 });
    assert.equal(weekPulse(null), null);
  });

  it('says it in words', () => {
    assert.equal(weekPulseText({ thisWeek: 16, lastWeek: 14, change: 2 }), 'up from 14 the week before');
    assert.equal(weekPulseText({ thisWeek: 12, lastWeek: 14, change: -2 }), 'down from 14 the week before');
    assert.equal(weekPulseText({ thisWeek: 14, lastWeek: 14, change: 0 }), 'same as the week before');
  });
});
