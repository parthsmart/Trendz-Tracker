/**
 * Migration 70: teachers and above practise for themselves; only the Streak board shows them.
 * PGlite with stubs shaped like production. Checks practice access, streak days, no XP,
 * no fair-play reviews, Simple practice, the Streak board (and no other board), the
 * staff_practice switch and the rollback. Also the /api/drill staff action rule.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { staffPracticeRefusal } from '../api/drill.js';
import { isPractisingStaff, PRACTICE_PAGE_ROLES } from '../js/roles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SQL_70 = read('supabase/migrations/70_staff_practice.sql');
const ROLLBACK_70 = read('supabase/rollbacks/70_staff_practice_rollback.sql');

const BAR = 'aaaaaaaa-0000-4000-8000-000000000001';
const KOT = 'aaaaaaaa-0000-4000-8000-000000000002';
const OWNER = '11111111-1111-4111-8111-111111111111';
const TEACH = '22222222-2222-4222-8222-222222222222';
const HEAD = '33333333-3333-4333-8333-333333333333';
const STU = '44444444-4444-4444-8444-444444444444';
const STU2 = '55555555-5555-4555-8555-555555555555';
const OTHER_TEACH = '66666666-6666-4666-8666-666666666666';
const CAT = 'cccccccc-0000-4000-8000-000000000001';

let seq = 0;
const uid = () => `dddddddd-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

// Production bodies (2026-12-16) of the functions migration 70 does not change but uses.
const STREAK_CALC = `
CREATE FUNCTION public.streak_calc(p_student uuid)
 RETURNS TABLE(current_streak integer, best_streak integer, shields integer, active_today boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_today DATE := public.today_ist(); v_days DATE[]; v_start DATE; v_d DATE;
  v_streak INTEGER := 0; v_best INTEGER := 0; v_shields INTEGER := 0; v_counts BOOLEAN; v_today_counts BOOLEAN := false;
BEGIN
  IF p_student IS NULL THEN RETURN QUERY SELECT 0, 0, 0, false; RETURN; END IF;
  SELECT array_agg(DISTINCT dt ORDER BY dt ASC) INTO v_days FROM (
    SELECT (r.entry_date) AS dt FROM public.results r WHERE r.student_id = p_student AND COALESCE(r.total, 0) > 0
    UNION
    SELECT (a.created_at AT TIME ZONE 'Asia/Kolkata')::DATE AS dt FROM public.activity_results a
     WHERE a.student_id = p_student AND COALESCE(a.total, 0) > 0) q;
  IF v_days IS NULL OR array_length(v_days, 1) IS NULL THEN RETURN QUERY SELECT 0, 0, 0, false; RETURN; END IF;
  SELECT min(x) INTO v_start FROM unnest(v_days) AS x;
  FOR v_d IN SELECT g::DATE FROM generate_series(v_start, v_today, interval '1 day') AS g LOOP
    v_counts := public.streak_day_counts(p_student, v_d, (v_d = ANY (v_days)));
    IF v_d = v_today THEN v_today_counts := v_counts; END IF;
    IF v_counts THEN
      v_streak := v_streak + 1; IF v_streak > v_best THEN v_best := v_streak; END IF;
      IF v_streak % 7 = 0 THEN v_shields := 1; END IF;
    ELSIF v_d < v_today THEN
      IF v_shields > 0 THEN v_shields := v_shields - 1; ELSE v_streak := 0; END IF;
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_streak, v_best, v_shields, v_today_counts;
END;
$function$;`;

async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.role', true), '') $$;

    CREATE TABLE public.centres (id uuid PRIMARY KEY, code text);
    INSERT INTO public.centres VALUES ('${BAR}', 'BAR'), ('${KOT}', 'KOT');
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, level text, active boolean NOT NULL DEFAULT true,
      leaderboard_visible boolean NOT NULL DEFAULT true, centre_id uuid, full_name text, student_code text, avatar_path text);
    INSERT INTO public.profiles (id, role, level, centre_id, full_name) VALUES
      ('${OWNER}', 'owner', NULL, NULL, 'Olga Owner'),
      ('${TEACH}', 'teacher', 'Level 2', '${BAR}', 'Tara Teacher'),
      ('${HEAD}', 'centre_head', 'Level 1', '${BAR}', 'Hari Head'),
      ('${STU}', 'student', 'Level 2', '${BAR}', 'Sam Student'),
      ('${STU2}', 'student', 'Level 3', '${BAR}', 'Sia Student'),
      ('${OTHER_TEACH}', 'teacher', 'Level 2', '${KOT}', 'Kavi Teacher');

    CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
    CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('owner', 'director', 'admin')) $$;
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('owner', 'admin')) $$;
    CREATE FUNCTION public.my_centre() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT centre_id FROM public.profiles WHERE id = auth.uid() $$;
    CREATE FUNCTION public.is_teacher(p_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_uid AND role = 'teacher') $$;
    CREATE FUNCTION public.is_teacher_assigned_to_student(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION public.has_teacher_permission(a uuid, b text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION public.is_network_level(p_level text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
      SELECT COALESCE(p_level IN ('Master', 'Grandmaster'), false) $$;
    CREATE FUNCTION public.display_name_for(n text, c text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT split_part(n, ' ', 1) $$;
    CREATE FUNCTION public.avatar_visible(i uuid, p text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT p $$;
    CREATE FUNCTION public.global_leaderboard_enabled() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION public.period_bounds(p text) RETURNS TABLE(d_from date, d_to date) LANGUAGE sql STABLE AS $$
      SELECT public.today_ist() - 6, public.today_ist() $$;
    CREATE FUNCTION public.season_bounds(d date) RETURNS TABLE(s_from date, s_to date) LANGUAGE sql STABLE AS $$ SELECT d - 30, d $$;
    CREATE FUNCTION public.competition_rules() RETURNS TABLE(weekly_test_multiplier numeric, attendance_present_points numeric,
      improved_min_entries integer) LANGUAGE sql STABLE AS $$ SELECT 1::numeric, 5::numeric, 3 $$;

    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
        WHEN 'off' THEN false WHEN 'owner_only' THEN public.is_owner() ELSE true END $$;

    CREATE TABLE public.competition_settings (key text PRIMARY KEY, value text);
    CREATE TABLE public.daily_todo_log (student_id uuid, day date, tasks_total int, all_done boolean, plan_snapshot jsonb);
    -- Every student has one open task today that nobody has done (so a student's today does not count).
    CREATE FUNCTION public._todo_status_on_internal(p_student uuid, p_day date)
      RETURNS TABLE(task_id uuid, done boolean) LANGUAGE sql STABLE AS $$ SELECT gen_random_uuid(), false $$;
    CREATE FUNCTION public.todo_all_done_on(a uuid, d date) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;

    CREATE TABLE public.results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, category_id uuid,
      correct int, total int, time_seconds numeric, verified boolean DEFAULT true, entry_date date DEFAULT CURRENT_DATE,
      source text, note text, fair_play_status text, created_at timestamptz DEFAULT now());
    CREATE TABLE public.activity_results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_type text,
      correct int, total int, settings jsonb, fair_play_status text, created_at timestamptz DEFAULT now());
    CREATE FUNCTION public.practice_days_for(s uuid, f date, t date) RETURNS integer LANGUAGE sql STABLE AS $$
      SELECT count(DISTINCT (created_at AT TIME ZONE 'Asia/Kolkata')::date)::int FROM public.activity_results
       WHERE student_id = s AND total > 0 $$;
    CREATE TABLE public.weekly_tests (id uuid, test_date date);
    CREATE TABLE public.weekly_test_scores (test_id uuid, student_id uuid, correct int, total int);
    CREATE TABLE public.attendance_sessions (id uuid, session_date date);
    CREATE TABLE public.attendance (session_id uuid, student_id uuid, status text);

    CREATE TABLE public.student_xp_events (student_id uuid, source text, source_id text, xp int, day date DEFAULT CURRENT_DATE);
    CREATE FUNCTION public.xp_from_result(r public.results, p_at timestamptz) RETURNS void LANGUAGE sql AS $$
      INSERT INTO public.student_xp_events (student_id, source, source_id, xp) VALUES (r.student_id, 'result', r.id::text, 10) $$;
    CREATE FUNCTION public.xp_from_activity(a public.activity_results, p_at timestamptz) RETURNS void LANGUAGE sql AS $$
      INSERT INTO public.student_xp_events (student_id, source, source_id, xp) VALUES (a.student_id, 'activity', a.id::text, 10) $$;

    CREATE TABLE public.fair_play_reviews (id bigserial PRIMARY KEY, student_id uuid, source_table text, source_id uuid, kind text,
      activity_key text, label text, reasons text[], detail jsonb, status text DEFAULT 'open', decided_at timestamptz,
      decided_by uuid, decision_note text, created_at timestamptz DEFAULT now(), UNIQUE (source_table, source_id));
    CREATE TABLE public.fair_play_audit (review_id bigint, action text, snapshot jsonb);
    CREATE TABLE public.categories (id uuid PRIMARY KEY, section text, name text);
    INSERT INTO public.categories VALUES ('${CAT}', 'basics', 'Addition');
    CREATE FUNCTION public.fair_play_typed_reasons(k text, c int, t int, s numeric) RETURNS text[] LANGUAGE sql AS $$
      SELECT CASE WHEN t >= 100 THEN ARRAY['too_many'] ELSE '{}'::text[] END $$;

    CREATE TABLE public.student_practice_access (scope text, student_id uuid, level text, settings jsonb, updated_at timestamptz);
    INSERT INTO public.student_practice_access VALUES ('level', NULL, 'Level 2',
      '{"basics": {"all": false, "categories": []}, "flash": {"allowed": false}}'::jsonb, now());
    CREATE TABLE public.jmcwc_assignments (student_id uuid);
    CREATE TABLE public.simple_practice_results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_key text,
      source text, correct int, total int, time_seconds int, practiced_on date, created_at timestamptz DEFAULT now());

    -- Pre-70 shapes of the functions 70 replaces (only what the tests touch).
    CREATE FUNCTION public.streak_day_counts(p_student uuid, p_day date, p_has_practice boolean) RETURNS boolean
      LANGUAGE sql STABLE AS $$ SELECT p_has_practice $$;
    CREATE FUNCTION public.trg_xp_results() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    CREATE FUNCTION public.trg_xp_activity_results() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    CREATE FUNCTION public.fair_play_results_before() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    CREATE TRIGGER trg_xp_results AFTER INSERT OR UPDATE OR DELETE ON public.results FOR EACH ROW EXECUTE FUNCTION public.trg_xp_results();
    CREATE TRIGGER trg_xp_activity_results AFTER INSERT OR UPDATE OR DELETE ON public.activity_results FOR EACH ROW EXECUTE FUNCTION public.trg_xp_activity_results();
    CREATE TRIGGER trg_fair_play_results_before BEFORE INSERT OR UPDATE ON public.results FOR EACH ROW EXECUTE FUNCTION public.fair_play_results_before();
    ${STREAK_CALC}
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT INSERT ON public.results TO authenticated;
  `);
  await db.exec(SQL_70);
  return db;
}

async function as(db, who, fn) {
  await db.exec(`SET app.uid = '${who}'; SET ROLE authenticated;`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SET app.uid = '';`); }
}
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const one = async (db, sql, params) => (await rows(db, sql, params))[0];

/** One Flash-style activity row per day for the last `days` days (today included). */
async function practiseDays(db, who, days) {
  for (let i = 0; i < days; i += 1) {
    await db.query(`INSERT INTO public.activity_results (id, student_id, activity_type, correct, total, created_at)
      VALUES ($1, $2, 'flash_anzan', 5, 5, now() - make_interval(days => $3))`, [uid(), who, i]);
  }
}

const board = (db, who, b = 'streak', level = null, scope = 'level') => as(db, who, () =>
  rows(db, `SELECT display_name, value::int AS value, staff_role, student_id, level FROM public.leaderboard($1, 'week', $2, 10, $3)`, [b, level, scope]));

describe('70_staff_practice', () => {
  let db;
  before(async () => {
    db = await makeDb();
    // The switch row starts at 'everyone'.
    assert.equal((await one(db, `SELECT state FROM public.feature_flags WHERE key = 'staff_practice'`)).state, 'everyone');
    await db.exec(`INSERT INTO public.competition_settings VALUES ('todo_streak_start', (CURRENT_DATE - 30)::text)`);
    await practiseDays(db, TEACH, 4);
    await practiseDays(db, OTHER_TEACH, 2);
    await practiseDays(db, OWNER, 1);
    await practiseDays(db, STU, 3);
  });

  it('gives staff full practice access instead of their level preset', async () => {
    const t = await as(db, TEACH, () => one(db, `SELECT public.get_student_effective_access($1) a`, [TEACH]));
    assert.equal(t.a.scope, 'staff');
    assert.equal(t.a.settings.flash.allowed, true);
    assert.equal(t.a.settings.basics.all, true);
    const s = await as(db, STU, () => one(db, `SELECT public.get_student_effective_access($1) a`, [STU]));
    assert.equal(s.a.scope, 'level');
    assert.equal(s.a.settings.flash.allowed, false);
  });

  it('counts every staff practice day for the streak; students still need their tasks', async () => {
    const t = await one(db, `SELECT * FROM public.streak_calc($1)`, [TEACH]);
    assert.equal(t.current_streak, 4);
    // Past student days have no daily_todo_log rows, so they do not count (production rule).
    const s = await one(db, `SELECT * FROM public.streak_calc($1)`, [STU]);
    assert.equal(s.current_streak, 0);
  });

  it('gives staff practice no XP; students still get XP', async () => {
    const staffXp = await one(db, `SELECT count(*)::int n FROM public.student_xp_events WHERE student_id IN ($1, $2, $3)`, [TEACH, OTHER_TEACH, OWNER]);
    assert.equal(staffXp.n, 0);
    const stuXp = await one(db, `SELECT count(*)::int n FROM public.student_xp_events WHERE student_id = $1`, [STU]);
    assert.equal(stuXp.n, 3);
  });

  it('never opens a fair-play review for staff', async () => {
    const id = uid();
    await db.query(`INSERT INTO public.activity_results (id, student_id, activity_type, correct, total) VALUES ($1, $2, 'flash_anzan', 1, 1)`, [id, HEAD]);
    const r = await one(db, `SELECT public.fair_play_open_review($1, 'activity_results', $2, 'flash', 'k', 'Flash', ARRAY['fast']) id`, [HEAD, id]);
    assert.equal(r.id, null);
    assert.equal((await one(db, `SELECT count(*)::int n FROM public.fair_play_reviews`)).n, 0);
    // A typed staff score that looks odd is saved without review.
    await as(db, TEACH, () => db.query(`INSERT INTO public.results (student_id, category_id, correct, total, source)
      VALUES ($1, $2, 100, 100, 'typed')`, [TEACH, CAT]));
    const typed = await one(db, `SELECT fair_play_status FROM public.results WHERE student_id = $1`, [TEACH]);
    assert.equal(typed.fair_play_status, null);
  });

  it('lets staff save Simple practice, and students as before', async () => {
    const t = await as(db, TEACH, () => one(db, `SELECT public.simple_practice_log('table_2', 'online', 9, 10, 60) r`));
    assert.equal(t.r.student_id, TEACH);
    const s = await as(db, STU, () => one(db, `SELECT public.simple_practice_log('table_2', 'online', 9, 10, 60) r`));
    assert.equal(s.r.student_id, STU);
  });

  it('shows staff of the centre (and the owner) on the Streak board, labelled by role', async () => {
    const b = await board(db, STU);
    const names = b.map((r) => r.display_name);
    assert.ok(names.includes('Tara'), 'own centre teacher');
    assert.ok(names.includes('Olga'), 'owner');
    assert.ok(!names.includes('Kavi'), 'other centre teacher');
    const tara = b.find((r) => r.display_name === 'Tara');
    assert.equal(tara.staff_role, 'teacher');
    assert.equal(tara.value, 4);
    assert.equal(tara.level, null);
    // Staff show on every level's board, not only their own level.
    const lvl3 = await board(db, STU2);
    assert.ok(lvl3.some((r) => r.display_name === 'Tara'));
    // Owners see staff rows but get no profile link for them.
    const ownerView = await board(db, OWNER, 'streak', 'all');
    assert.ok(ownerView.some((r) => r.display_name === 'Kavi'));
    assert.ok(ownerView.filter((r) => r.staff_role).every((r) => r.student_id === null));
  });

  it('keeps staff off every other board', async () => {
    const days = await board(db, STU, 'practice_days');
    assert.ok(days.every((r) => r.staff_role === null));
    assert.ok(!days.some((r) => r.display_name === 'Tara'));
  });

  it('hides staff and refuses staff Simple practice when the switch is off', async () => {
    await db.exec(`UPDATE public.feature_flags SET state = 'off' WHERE key = 'staff_practice'`);
    try {
      const b = await board(db, STU);
      assert.ok(!b.some((r) => r.staff_role));
      await assert.rejects(as(db, TEACH, () => db.query(`SELECT public.simple_practice_log('table_2', 'online', 9, 10, 60)`)), /Only active students/);
    } finally {
      await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'staff_practice'`);
    }
  });

  it('is safe to run twice and rolls back cleanly', async () => {
    await db.exec(SQL_70);
    await db.exec(ROLLBACK_70);
    const cols = await rows(db, `SELECT unnest(proargnames) a FROM pg_proc WHERE proname = 'leaderboard'`);
    assert.ok(!cols.some((c) => c.a === 'staff_role'));
    assert.equal((await one(db, `SELECT count(*)::int n FROM public.feature_flags WHERE key = 'staff_practice'`)).n, 0);
    const s = await as(db, TEACH, () => one(db, `SELECT public.get_student_effective_access($1) a`, [TEACH]));
    assert.equal(s.a.scope, 'level');
  });
});

describe('staff practice in the API and pages', () => {
  it('lets teachers and heads run practice rounds only', () => {
    const teacher = { role: 'teacher' };
    assert.equal(staffPracticeRefusal(teacher, 'start', { drill: 'add' }), null);
    assert.equal(staffPracticeRefusal(teacher, 'submit', {}), null);
    assert.equal(staffPracticeRefusal({ role: 'centre_head' }, 'rush_start', {}), null);
    assert.match(staffPracticeRefusal(teacher, 'duel_create', {}), /practice rounds only/);
    assert.match(staffPracticeRefusal(teacher, 'journey_start', {}), /practice rounds only/);
    assert.match(staffPracticeRefusal(teacher, 'start', { challenge: true }), /practice rounds only/);
    assert.match(staffPracticeRefusal(teacher, 'start', { duel_id: 'x' }), /practice rounds only/);
    assert.match(staffPracticeRefusal(teacher, 'start', { homework_id: 'x' }), /practice rounds only/);
  });

  it('never refuses students or owners', () => {
    assert.equal(staffPracticeRefusal({ role: 'student' }, 'duel_create', {}), null);
    assert.equal(staffPracticeRefusal({ role: 'admin' }, 'journey_start', {}), null);
  });

  it('lists the roles that may open practice pages', () => {
    assert.deepEqual([...PRACTICE_PAGE_ROLES].sort(), ['admin', 'centre_head', 'student', 'teacher', 'vice_centre_head']);
    assert.equal(isPractisingStaff({ role: 'vice_centre_head' }), true);
    assert.equal(isPractisingStaff({ role: 'student' }), false);
    assert.equal(isPractisingStaff({ role: 'admin' }), false);
  });
});

describe('staff practice links and Streak board chips', async () => {
  const { resolveRailItems } = await import('../js/appRail.js');
  const { mapLeaderboardRows } = await import('../js/leaderboardView.js');
  const { staffPracticeNavItems } = await import('../js/practiceHub.js');

  it('gives teachers, heads and owners a My practice link', () => {
    for (const profile of [
      { role: 'teacher', permissions: {} },
      { role: 'centre_head' },
      { role: 'vice_centre_head' },
      { role: 'admin', network_role: 'owner' },
    ]) {
      const { byId } = resolveRailItems(profile, '/pages/practice.html');
      const link = [...byId.values()].find((i) => i.href === '/pages/practice.html');
      assert.ok(link, profile.role);
      assert.equal(link.label, 'My practice');
    }
  });

  it('leaves Jr.MCWC off the staff practice list', () => {
    const ids = staffPracticeNavItems().map((i) => i.id);
    assert.ok(ids.includes('student-basics'));
    assert.ok(!ids.includes('student-round-scores'));
  });

  it('labels staff rows on the board', () => {
    const rows = mapLeaderboardRows([
      { rank: 1, display_name: 'Tara', value: 4, staff_role: 'teacher' },
      { rank: 2, display_name: 'Sam', value: 3, staff_role: null, level: 'Level 2' },
    ], { board: 'streak' });
    assert.equal(rows[0].staff_label, 'Teacher');
    assert.equal(rows[1].staff_label, null);
  });
});
