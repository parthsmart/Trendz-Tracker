/**
 * Multi-centre step 5e: each centre's weekly email goes to its heads, and people of a
 * suspended or archived centre can't work in the app.
 *
 *  - migration 49 on PGlite after migrations 30, 32 and 33, centres BRN (default) and KTA:
 *    weekly_report_data_for_centre() only counts the centre's students; the recipients
 *    list has only active heads and vice heads of active centres with a saved address;
 *    only heads and vice heads can save an address, and only their own;
 *  - escalation attempts (a student or teacher saving an address, anyone but the
 *    service role reading the recipients or another centre's report) are refused;
 *  - a suspended centre's teacher stops being a teacher in the database and
 *    my_centre_status() says why; owners are never blocked;
 *  - report_log allows one scheduled send per week per centre and for the network;
 *  - the rollback restores is_teacher() and the network-only cron index;
 *  - client and API helpers: centreReportTargets, isCentreStatusBlocked,
 *    isCallerCentreBlocked, validateReportEmail, and the centre email variant.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { centreReportTargets } from '../api/weekly-report.js';
import { isCallerCentreBlocked } from '../api/_supabaseAdmin.js';
import { buildWeeklyEmail } from '../api/_reportEmail.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MIGRATION_30 = read('supabase/migrations/30_multi_centre_schema.sql');
const MIGRATION_32 = read('supabase/migrations/32_multi_centre_data.sql');
const MIGRATION_33 = read('supabase/migrations/33_centres_guard.sql');
const MIGRATION_49 = read('supabase/migrations/49_centre_reports_and_suspension.sql');
const ROLLBACK_49 = read('supabase/rollbacks/49_centre_reports_and_suspension_rollback.sql');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const P = {
  OWNER: id(1),
  HEAD_B: id(10), TCH_B: id(12), STU_B1: id(13), STU_B2: id(14),
  HEAD_K: id(20), TCH_K: id(21), STU_K: id(22), VICE_K: id(23),
};

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;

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
    CONSTRAINT profiles_role_check CHECK (role IN ('student', 'teacher', 'admin')),
    CONSTRAINT profiles_level_allowed CHECK (level IS NULL OR public.is_standard_student_level(level)
      OR (role = 'teacher' AND level = 'Teacher') OR (role = 'admin' AND level = 'Admin'))
  );
  CREATE TABLE public.teacher_student_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    UNIQUE (teacher_id, student_id)
  );
  CREATE TABLE public.teacher_permissions (
    teacher_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    can_view_students boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid
  );
  CREATE TABLE public.results (
    id bigserial PRIMARY KEY, student_id uuid, entry_date date, correct int, total int);
  CREATE TABLE public.attendance_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_date date, title text, session_type text);
  CREATE TABLE public.attendance (
    id bigserial PRIMARY KEY, session_id uuid, student_id uuid, status text);
  CREATE TABLE public.weekly_tests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, test_date date, centre_id uuid);
  CREATE TABLE public.weekly_test_scores (id bigserial PRIMARY KEY, test_id uuid, student_id uuid);
  CREATE TABLE public.report_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    week_start date NOT NULL,
    kind text NOT NULL CHECK (kind IN ('cron', 'manual')),
    status text NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
    error text, to_email text, created_by uuid,
    created_at timestamptz DEFAULT now(), finished_at timestamptz);
  CREATE UNIQUE INDEX idx_report_log_cron_once ON public.report_log (week_start)
    WHERE kind = 'cron' AND status IN ('sending', 'sent');

  CREATE FUNCTION public.is_teacher(p_uid uuid DEFAULT auth.uid()) RETURNS boolean LANGUAGE sql STABLE
    SECURITY DEFINER SET search_path = public
    AS $$ SELECT COALESCE((SELECT role = 'teacher' AND active = true FROM public.profiles WHERE id = p_uid), false) $$;
  CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
  CREATE FUNCTION public.period_bounds(p text) RETURNS TABLE(d_from date, d_to date) LANGUAGE sql STABLE
    AS $$ SELECT current_date - 6, current_date $$;
  CREATE FUNCTION public.practice_days_for(u uuid, a date, b date) RETURNS int LANGUAGE sql STABLE
    AS $$ SELECT count(DISTINCT entry_date)::int FROM public.results WHERE student_id = u AND entry_date BETWEEN a AND b $$;
  CREATE FUNCTION public.practice_stats_for(u uuid, a date, b date)
    RETURNS TABLE(n_entries int, accuracy_pct numeric, qpm numeric) LANGUAGE sql STABLE
    AS $$ SELECT count(*)::int, NULL::numeric, NULL::numeric FROM public.results WHERE student_id = u AND entry_date BETWEEN a AND b $$;
  CREATE FUNCTION public.streak_calc(u uuid) RETURNS TABLE(current_streak int) LANGUAGE sql STABLE
    AS $$ SELECT CASE WHEN u = '${P.STU_K}'::uuid THEN 25 ELSE 0 END $$;
  CREATE FUNCTION public.points_for(u uuid, a date, b date) RETURNS int LANGUAGE sql STABLE AS $$ SELECT 0 $$;
  CREATE FUNCTION public.milestones_recent(p_days int)
    RETURNS TABLE(student_id uuid, student_code text, full_name text, level text, current_streak int, milestone int)
    LANGUAGE sql STABLE
    AS $$ SELECT p.id, p.student_code, p.full_name, p.level, 25, 25 FROM public.profiles p WHERE p.id = '${P.STU_K}'::uuid $$;
  CREATE FUNCTION public.profiles_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  BEGIN RETURN NEW; END $$;
  CREATE TRIGGER profiles_guard BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_guard();
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

  GRANT SELECT, UPDATE ON public.profiles TO authenticated;
  GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());

  INSERT INTO public.profiles (id, student_code, full_name, role, level) VALUES
    ('${P.OWNER}', 'ADMIN01', 'Owner', 'admin', 'Admin'),
    ('${P.HEAD_B}', 'HEADB', 'Head Baran', 'student', NULL),
    ('${P.TCH_B}', 'TCHB', 'Teacher Baran', 'teacher', 'Teacher'),
    ('${P.STU_B1}', 'STUB1', 'Asha', 'student', 'Level 1'),
    ('${P.STU_B2}', 'STUB2', 'Ravi', 'student', 'Level 1'),
    ('${P.HEAD_K}', 'HEADK', 'Head Kota', 'student', NULL),
    ('${P.TCH_K}', 'TCHK', 'Teacher Kota', 'teacher', 'Teacher'),
    ('${P.VICE_K}', 'VICEK', 'Vice Kota', 'teacher', 'Teacher'),
    ('${P.STU_K}', 'STUK', 'Kiran', 'student', 'Level 1');
`;

async function as(db, uid, role = 'authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.query("SELECT set_config('request.jwt.claim.role', $1, false)", [role === 'service_role' ? 'service_role' : '']);
  await db.exec(`SET ROLE ${role}`);
}

async function rows(db, sql, params = []) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
  await db.query("SELECT set_config('request.jwt.claim.role', '', false)");
  return (await db.query(sql, params)).rows;
}

async function q(db, uid, sql, params = [], role = 'authenticated') {
  await as(db, uid, role);
  try {
    return { ok: true, rows: (await db.query(sql, params)).rows };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    await db.exec('RESET ROLE');
  }
}

const service = (db, sql, params = []) => q(db, '', sql, params, 'service_role');
const one = async (p) => {
  const r = await p;
  assert.ok(r.ok, r.error);
  return r.rows[0];
};

async function freshDb({ with49 = true } = {}) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(MIGRATION_30);
  await db.exec(MIGRATION_32);
  await db.exec(MIGRATION_33);
  await as(db, P.OWNER);
  const [{ id: kta }] = (await db.query("INSERT INTO public.centres (name, code) VALUES ('Kota Centre', 'KTA') RETURNING id")).rows;
  const [{ id: brn }] = await rows(db, "SELECT id FROM public.centres WHERE code = 'BRN'");
  await rows(db, 'UPDATE public.profiles SET centre_id = $1 WHERE id = ANY ($2::uuid[])', [kta, [P.TCH_K, P.VICE_K, P.STU_K]]);
  await as(db, P.OWNER);
  for (const [target, role, centre] of [
    [P.HEAD_B, 'centre_head', brn],
    [P.HEAD_K, 'centre_head', kta],
    [P.VICE_K, 'vice_centre_head', kta],
  ]) {
    await db.query('SELECT public.set_person_role($1, $2, $3)', [target, role, centre]);
  }
  // This week: Asha (Baran) and Kiran (Kota) practised; one session with both.
  const [{ id: sess }] = await rows(db,
    "INSERT INTO public.attendance_sessions (session_date, title, session_type) VALUES (current_date, 'Mixed', 'Regular') RETURNING id");
  await rows(db, `INSERT INTO public.attendance (session_id, student_id, status) VALUES
    ('${sess}', '${P.STU_B1}', 'present'), ('${sess}', '${P.STU_B2}', 'absent'), ('${sess}', '${P.STU_K}', 'present')`);
  await rows(db, "INSERT INTO public.attendance_sessions (session_date, title) VALUES (current_date, 'Baran only')");
  await rows(db, `INSERT INTO public.results (student_id, entry_date, correct, total) VALUES
    ('${P.STU_B1}', current_date, 8, 10), ('${P.STU_K}', current_date, 5, 10)`);
  const tests = await rows(db, `INSERT INTO public.weekly_tests (title, test_date, centre_id) VALUES
    ('Baran test', current_date, '${brn}'), ('Kota test', current_date, '${kta}'), ('Every centre', current_date, NULL)
    RETURNING id, title`);
  const every = tests.find((t) => t.title === 'Every centre').id;
  await rows(db, `INSERT INTO public.weekly_test_scores (test_id, student_id) VALUES
    ('${every}', '${P.STU_B1}'), ('${every}', '${P.STU_K}')`);
  if (with49) await db.exec(MIGRATION_49);
  return { db, brn, kta };
}

describe('migration 49: each centre has its own weekly report', () => {
  it('a centre report counts only its own students, sessions and tests', async () => {
    const { db, kta } = await freshDb();
    const { r: data } = await one(service(db, 'SELECT public.weekly_report_data_for_centre($1) AS r', [kta]));
    assert.equal(data.centre.code, 'KTA');
    assert.equal(data.summary.active_students, 1);
    assert.equal(data.summary.students_with_entries, 1);
    assert.equal(Number(data.summary.accuracy), 50);
    assert.deepEqual(data.students.map((s) => s.code), ['STUK']);
    assert.deepEqual(data.milestones.map((m) => m.code), ['STUK']);
    assert.deepEqual(data.needs_attention, []);
    assert.equal(data.sessions.length, 1, 'a session with no Kota students is left out');
    assert.deepEqual([data.sessions[0].present, data.sessions[0].absent], [1, 0]);
    assert.deepEqual(data.weekly_tests.map((t) => [t.title, t.scores]).sort(),
      [['Every centre', 1], ['Kota test', 0]]);
  });

  it('only the service role can read a centre report or the recipients', async () => {
    const { db, kta } = await freshDb();
    for (const uid of [P.HEAD_K, P.VICE_K, P.TCH_K, P.STU_K, P.OWNER]) {
      assert.equal((await q(db, uid, 'SELECT public.weekly_report_data_for_centre($1)', [kta])).ok, false, uid);
      assert.equal((await q(db, uid, 'SELECT * FROM public.weekly_report_recipients()')).ok, false, uid);
      assert.equal((await q(db, uid, 'SELECT * FROM public.staff_report_emails')).ok, false, uid);
      assert.equal((await q(db, uid, 'SELECT public.account_centre_active($1)', [uid])).ok, false, uid);
    }
    assert.equal((await q(db, '', 'SELECT * FROM public.weekly_report_recipients()', [], 'anon')).ok, false);
  });

  it('heads and vice heads save their own address; nobody else can', async () => {
    const { db, kta } = await freshDb();
    assert.equal((await one(q(db, P.HEAD_K, "SELECT public.set_my_report_email(' Head@Kota.example ') AS e"))).e,
      'head@kota.example');
    await one(q(db, P.VICE_K, "SELECT public.set_my_report_email('vice@kota.example')"));
    assert.equal((await one(q(db, P.VICE_K, 'SELECT public.my_report_email() AS e'))).e, 'vice@kota.example');
    assert.equal((await one(q(db, P.TCH_K, 'SELECT public.my_report_email() AS e'))).e, null);

    for (const uid of [P.TCH_K, P.STU_K, P.OWNER]) {
      const r = await q(db, uid, "SELECT public.set_my_report_email('x@example.com')");
      assert.equal(r.ok, false, uid);
      assert.match(r.error, /centre head or vice head/);
    }
    assert.match((await q(db, P.HEAD_K, "SELECT public.set_my_report_email('not-an-email')")).error, /valid email/);
    assert.match((await q(db, P.HEAD_K, "SELECT public.set_my_report_email('headk@trendz.local')")).error, /real inbox/);
    assert.equal((await q(db, P.HEAD_K, 'INSERT INTO public.staff_report_emails VALUES ($1, $2)',
      [P.HEAD_B, 'evil@example.com'])).ok, false, 'no direct writes, not even for yourself');

    await one(q(db, P.HEAD_B, "SELECT public.set_my_report_email('head@baran.example')"));
    const list = (await service(db, 'SELECT centre_code, emails FROM public.weekly_report_recipients()')).rows;
    assert.deepEqual(list, [
      { centre_code: 'BRN', emails: ['head@baran.example'] },
      { centre_code: 'KTA', emails: ['head@kota.example', 'vice@kota.example'] },
    ]);

    // Empty clears it; a suspended centre and an inactive head drop out.
    await one(q(db, P.VICE_K, "SELECT public.set_my_report_email('')"));
    await rows(db, 'UPDATE public.profiles SET active = false WHERE id = $1', [P.HEAD_B]);
    let after = (await service(db, 'SELECT centre_code, emails FROM public.weekly_report_recipients()')).rows;
    assert.deepEqual(after, [{ centre_code: 'KTA', emails: ['head@kota.example'] }]);
    await rows(db, "UPDATE public.centres SET status = 'suspended' WHERE id = $1", [kta]);
    after = (await service(db, 'SELECT * FROM public.weekly_report_recipients()')).rows;
    assert.deepEqual(after, []);
  });

  it('report_log allows one scheduled send per week for the network and for each centre', async () => {
    const { db, brn, kta } = await freshDb();
    const ins = (centre) => service(db,
      "INSERT INTO public.report_log (week_start, kind, status, centre_id) VALUES (current_date, 'cron', 'sending', $1)",
      [centre]);
    assert.ok((await ins(null)).ok);
    assert.ok((await ins(brn)).ok);
    assert.ok((await ins(kta)).ok);
    assert.equal((await ins(null)).ok, false, 'the network report once');
    assert.equal((await ins(kta)).ok, false, 'each centre once');
  });
});

describe('migration 49: suspended and archived centres', () => {
  it('a suspended centre’s teacher is no longer a teacher, and the status says why', async () => {
    const { db, kta } = await freshDb();
    const status = async (uid) => (await one(q(db, uid, 'SELECT public.my_centre_status() AS s'))).s;
    assert.equal((await one(q(db, P.TCH_K, 'SELECT public.is_teacher() AS t'))).t, true);
    assert.equal(await status(P.TCH_K), 'active');

    await rows(db, "UPDATE public.centres SET status = 'suspended' WHERE id = $1", [kta]);
    assert.equal((await one(q(db, P.TCH_K, 'SELECT public.is_teacher() AS t'))).t, false);
    assert.equal((await one(q(db, P.TCH_B, 'SELECT public.is_teacher($1) AS t', [P.TCH_K]))).t, false);
    assert.equal((await one(q(db, P.TCH_B, 'SELECT public.is_teacher() AS t'))).t, true, 'Baran is not affected');
    assert.equal(await status(P.TCH_K), 'suspended');
    assert.equal(await status(P.STU_K), 'suspended');
    assert.equal(await status(P.VICE_K), 'suspended');
    assert.equal(await status(P.STU_B1), 'active');
    assert.equal(await status(P.OWNER), 'active', 'owners are never blocked');
    assert.equal((await q(db, P.VICE_K, "SELECT public.set_my_report_email('v@kota.example')")).ok, false);

    await rows(db, "UPDATE public.centres SET status = 'archived' WHERE id = $1", [kta]);
    assert.equal(await status(P.STU_K), 'archived');
    assert.equal((await one(q(db, '', 'SELECT public.my_centre_status() AS s'))).s, null, 'signed out');
  });

  it('the rollback restores is_teacher() and the network cron index', async () => {
    const { db, kta } = await freshDb();
    await one(q(db, P.HEAD_K, "SELECT public.set_my_report_email('head@kota.example')"));
    await one(service(db,
      "INSERT INTO public.report_log (week_start, kind, status, centre_id) VALUES (current_date, 'cron', 'sent', $1)", [kta]));
    await db.exec(ROLLBACK_49);
    await rows(db, "UPDATE public.centres SET status = 'suspended' WHERE id = $1", [kta]);
    assert.equal((await one(q(db, P.TCH_K, 'SELECT public.is_teacher() AS t'))).t, true, 'old behaviour');
    for (const fn of ['weekly_report_recipients()', 'my_centre_status()', 'my_report_email()']) {
      assert.equal((await q(db, P.HEAD_K, `SELECT public.${fn}`)).ok, false, fn);
    }
    const [{ n }] = await rows(db, 'SELECT count(*)::int AS n FROM public.staff_report_emails');
    assert.equal(n, 1, 'no data dropped');
    const net = () => service(db,
      "INSERT INTO public.report_log (week_start, kind, status) VALUES (current_date, 'cron', 'sending')");
    assert.ok((await net()).ok, 'a centre row does not block the network report');
    assert.equal((await net()).ok, false, 'one network report a week again');
  });
});

describe('step 5e helpers', () => {
  it('centreReportTargets keeps centres with real addresses only', () => {
    assert.deepEqual(centreReportTargets([
      { centre_id: 'a', centre_code: 'BRN', centre_name: 'Baran', emails: ['X@Example.com', 'x@example.com', 'h@trendz.local'] },
      { centre_id: 'b', centre_code: 'KTA', centre_name: 'Kota', emails: ['h@trendz.local', 'bad', 'a,b@c.d'] },
      { centre_id: null, emails: ['y@example.com'] },
    ]), [{ centreId: 'a', code: 'BRN', name: 'Baran', emails: ['x@example.com'] }]);
    assert.deepEqual(centreReportTargets(null), []);
  });

  it('isCallerCentreBlocked blocks only centre people of a closed or hidden centre', () => {
    const active = { status: 'active' };
    assert.equal(isCallerCentreBlocked({ role: 'teacher', centre_id: 'c' }, active), false);
    assert.equal(isCallerCentreBlocked({ role: 'teacher', centre_id: 'c' }, { status: 'suspended' }), true);
    assert.equal(isCallerCentreBlocked({ role: 'student', centre_id: 'c' }, null), true, 'archived is hidden');
    assert.equal(isCallerCentreBlocked({ role: 'admin', network_role: 'owner', centre_id: 'c' }, null), false);
    assert.equal(isCallerCentreBlocked({ role: 'student', centre_id: null }, null), false);
  });

  it('isCentreStatusBlocked and validateReportEmail', async () => {
    const { isCentreStatusBlocked } = await import('../js/auth.js');
    assert.equal(isCentreStatusBlocked('suspended'), true);
    assert.equal(isCentreStatusBlocked('archived'), true);
    assert.equal(isCentreStatusBlocked('active'), false);
    assert.equal(isCentreStatusBlocked(null), false);
    const src = read('js/centre.js');
    assert.match(src, /export function validateReportEmail/);
    assert.match(src, /rpc\('set_my_report_email', \{ p_email: check\.value \}\)/);
  });

  it('a centre email names the centre and leaves out the network backup section', () => {
    const base = { week_start: '2026-11-22', week_end: '2026-11-28', summary: {}, students: [] };
    const network = buildWeeklyEmail(base);
    const centre = buildWeeklyEmail({ ...base, centre: { name: 'Kota Centre', code: 'KTA' } });
    assert.match(centre.subject, /weekly report, Kota Centre:/);
    assert.doesNotMatch(network.subject, /Kota/);
    assert.match(network.text, /BACKUP/);
    assert.doesNotMatch(centre.text, /BACKUP|Score-sheet mirror/);
    assert.doesNotMatch(centre.html, /Score-sheet mirror|>Backup</);
    assert.match(network.html, />Backup</);
  });
});
