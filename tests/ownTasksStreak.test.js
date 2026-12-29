/**
 * Migration 84 on PGlite: own tasks only for Grandmaster, and a finished one makes the day
 * count for the streak. The day's log is the real _sync_daily_todo_log() with its triggers.
 */
import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
/** One function's CREATE statement out of a file. */
function functionFrom(sql, name) {
  const at = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.ok(at >= 0, name);
  const tag = sql.slice(at).match(/AS (\$\w*\$)/)[1];
  const open = sql.indexOf(tag, at);
  return `${sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length)};`;
}
const M81 = read('supabase/migrations/81_task_audience_own_tasks.sql');
const SQL = read('supabase/migrations/84_own_tasks_grandmaster_streak.sql');
const ROLLBACK = read('supabase/rollbacks/84_own_tasks_grandmaster_streak_rollback.sql');
const PATCH = read('supabase/staging_streak_consolidation_patch.sql');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [OWNER, MASTER, GRAD, GRAND, GRAND2, GRAND3] = [1, 2, 3, 4, 5, 6].map(id);
const [ADD, MUL] = [201, 202].map(id);

let db;
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function rpc(uid, call, params = []) {
  await db.exec(`SELECT set_config('app.uid', '${uid}', false); SET ROLE authenticated;`);
  try {
    return (await q(`SELECT public.${call} AS r`, params))[0].r;
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('app.uid', '', false);`);
  }
}
const add = (uid, task) => rpc(uid, 'add_own_task($1)', [task]);
const setToday = (day) => db.exec(`SELECT set_config('app.today', '${day}', false)`);
const practise = (uid, cat, day) => q('INSERT INTO public.results (student_id, category_id, correct, total, entry_date) VALUES ($1, $2, 5, 6, $3)', [uid, cat, day]);
const streak = async (uid) => (await q('SELECT * FROM public.streak_calc($1)', [uid]))[0];

before(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_setting('app.today')::date $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, level text, centre_id uuid, active boolean DEFAULT true);
    CREATE TABLE public.categories (id uuid PRIMARY KEY, name text, section text, active boolean DEFAULT true);
    CREATE TABLE public.daily_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, category_id uuid);
    CREATE TABLE public.results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, category_id uuid, correct int, total int,
      entry_date date, created_at timestamptz DEFAULT now(), student_round_id uuid);
    CREATE TABLE public.activity_results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_type text, correct int,
      total int, created_at timestamptz DEFAULT now(), settings jsonb DEFAULT '{}');
    CREATE TABLE public.competition_settings (key text PRIMARY KEY, value text);
    INSERT INTO public.competition_settings VALUES ('todo_streak_start', '2026-10-15');
    CREATE TABLE public.daily_todo_log (student_id uuid, day date, tasks_total int, tasks_done int, all_done boolean,
      finalized_at timestamptz, plan_snapshot jsonb, PRIMARY KEY (student_id, day));
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT state = 'everyone' FROM public.feature_flags WHERE key = k $$;
    CREATE FUNCTION public.feature_allowed_for(k text, u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT state = 'everyone' FROM public.feature_flags WHERE key = k $$;
    CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION public.is_practising_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${OWNER}' $$;
    -- The teacher's plan: every task of the table, done by practice in its category.
    CREATE FUNCTION public._todo_plan_snapshot(p_student uuid, p_day date) RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT COALESCE(jsonb_agg(jsonb_build_object('category_id', category_id)), '[]') FROM public.daily_tasks $$;
    CREATE FUNCTION public._todo_evaluate_plan(p_student uuid, p_day date, p_plan jsonb) RETURNS TABLE (done boolean) LANGUAGE sql STABLE AS $$
      SELECT EXISTS (SELECT 1 FROM public.results r WHERE r.student_id = p_student AND r.entry_date = p_day AND r.category_id = (t ->> 'category_id')::uuid)
        FROM jsonb_array_elements(p_plan) t $$;
    CREATE FUNCTION public._todo_status_on_internal(p_student uuid, p_day date) RETURNS TABLE (done boolean) LANGUAGE sql STABLE AS $$
      SELECT * FROM public._todo_evaluate_plan(p_student, p_day, public._todo_plan_snapshot(p_student, p_day)) $$;
    INSERT INTO public.profiles VALUES ('${OWNER}', 'owner', NULL), ('${MASTER}', 'student', 'Master'), ('${GRAD}', 'student', 'Graduate'),
      ('${GRAND}', 'student', 'Grandmaster'), ('${GRAND2}', 'student', 'Grandmaster'), ('${GRAND3}', 'student', 'Grandmaster');
    INSERT INTO public.categories VALUES ('${ADD}', 'Add', 'basics'), ('${MUL}', 'Multiply', 'basics');
    INSERT INTO public.daily_tasks (title, category_id) VALUES ('Teacher task', '${MUL}');
    ${functionFrom(PATCH, '_sync_daily_todo_log')}
    ${functionFrom(PATCH, '_sync_daily_todo_log_on_result')}
    CREATE TRIGGER trg_sync_daily_todo_log_results AFTER INSERT OR DELETE OR UPDATE ON public.results
      FOR EACH ROW EXECUTE FUNCTION public._sync_daily_todo_log_on_result();
    ${functionFrom(read('supabase/migrations/70_staff_practice.sql'), 'streak_day_counts')}
    ${functionFrom(read('supabase/migrations/74_fast_reads.sql'), 'streak_calc')}
  `);
  await setToday('2026-12-01');
  await db.exec(M81.slice(M81.indexOf('-- 2. Own tasks ---'), M81.lastIndexOf('COMMIT;')));
  // Before the change: a Master and a Grandmaster each have an own task, finished on 1 December.
  await add(MASTER, { section: 'basics', category_id: ADD });
  await add(GRAND3, { section: 'basics', category_id: ADD });
  await practise(MASTER, ADD, '2026-12-01');
  await practise(GRAND3, ADD, '2026-12-01');
  await setToday('2026-12-02');
  await practise(GRAND3, ADD, '2026-12-02');
  await db.exec(SQL);
  await db.exec(SQL); // safe to run twice
});

describe('migration 84: only Grandmaster', () => {
  it('refuses Graduate and Master, and hides what they had without deleting it', async () => {
    await assert.rejects(add(GRAD, { section: 'basics' }), /Only Grandmaster/);
    await assert.rejects(add(MASTER, { section: 'basics' }), /Only Grandmaster/);
    assert.deepEqual(await rpc(MASTER, 'my_own_tasks()'), []);
    assert.equal((await q('SELECT count(*)::int n FROM public.student_own_tasks WHERE student_id = $1 AND removed_at IS NULL', [MASTER]))[0].n, 1);
    await practise(MASTER, ADD, '2026-12-02');
    assert.equal((await streak(MASTER)).current_streak, 0);
  });

  it('today is worked out when the migration runs; days before it stay as they were', async () => {
    assert.deepEqual(await streak(GRAND3), { current_streak: 1, best_streak: 1, shields: 0, active_today: true });
  });

  it('the helpers cannot be called from the browser', async () => {
    await assert.rejects(rpc(GRAND, 'own_task_done_today($1)', [GRAND]), /permission denied/);
    await assert.rejects(rpc(GRAND, 'can_choose_own_tasks($1)', [GRAND]), /permission denied/);
  });
});

describe('migration 84: the streak', () => {
  it('a finished own task makes the day count without the teacher\'s tasks', async () => {
    await add(GRAND, { section: 'basics', category_id: ADD, required_count: 2 });
    await practise(GRAND, ADD, '2026-12-02');
    assert.equal((await streak(GRAND)).active_today, false, 'half done');
    await practise(GRAND, ADD, '2026-12-02');
    assert.equal((await rpc(GRAND, 'my_own_tasks()'))[0].done, true);
    assert.deepEqual(await streak(GRAND), { current_streak: 1, best_streak: 1, shields: 0, active_today: true });
    const [log] = await q('SELECT all_done, own_done FROM public.daily_todo_log WHERE student_id = $1', [GRAND]);
    assert.deepEqual(log, { all_done: false, own_done: true }, 'the teacher\'s tasks still show as open');
  });

  it('an unfinished own task does not break a day with the teacher\'s tasks done', async () => {
    await setToday('2026-12-03');
    await practise(GRAND, MUL, '2026-12-03');
    assert.equal((await rpc(GRAND, 'my_own_tasks()'))[0].done, false);
    assert.equal((await streak(GRAND)).current_streak, 2);
  });

  it('removing a finished task keeps the day, today and later', async () => {
    await setToday('2026-12-04');
    await practise(GRAND, ADD, '2026-12-04');
    await practise(GRAND, ADD, '2026-12-04');
    const [task] = await rpc(GRAND, 'my_own_tasks()');
    await rpc(GRAND, 'remove_own_task($1)', [task.id]);
    await db.exec(`UPDATE public.student_own_tasks SET removed_at = '2026-12-04 12:00+05:30' WHERE id = '${task.id}'`); // the test's own calendar
    await db.exec(`UPDATE public.daily_todo_log SET tasks_done = tasks_done WHERE day = '2026-12-04'`);
    assert.equal((await streak(GRAND)).current_streak, 3);
    await setToday('2026-12-05');
    await practise(GRAND, ADD, '2026-12-05');
    await practise(GRAND, ADD, '2026-12-05');
    assert.deepEqual(await streak(GRAND), { current_streak: 3, best_streak: 3, shields: 0, active_today: false }, 'the removed task no longer counts');
  });

  it('a task added after the practice counts today, never for a past day', async () => {
    await practise(GRAND2, ADD, '2026-12-04');
    await practise(GRAND2, ADD, '2026-12-05');
    assert.equal((await streak(GRAND2)).current_streak, 0);
    await add(GRAND2, { section: 'basics', category_id: ADD });
    assert.equal((await streak(GRAND2)).current_streak, 1);
    await practise(GRAND2, ADD, '2026-12-04'); // a late entry for yesterday
    assert.equal((await streak(GRAND2)).current_streak, 1);
  });

  it('a past day survives a level change', async () => {
    await setToday('2026-12-06');
    await db.exec(`UPDATE public.profiles SET level = 'Master' WHERE id = '${GRAND2}'`);
    assert.equal((await streak(GRAND2)).current_streak, 1);
    await practise(GRAND2, ADD, '2026-12-06');
    assert.equal((await streak(GRAND2)).active_today, false);
  });

  it('the switch closes it', async () => {
    await db.exec(`UPDATE public.feature_flags SET state = 'off' WHERE key = 'own_tasks'`);
    await practise(GRAND3, ADD, '2026-12-06');
    assert.equal((await streak(GRAND3)).active_today, false);
    await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'own_tasks'`);
  });

  it('the rollback brings back the old rule', async () => {
    await db.exec(ROLLBACK);
    await practise(GRAND3, ADD, '2026-12-06');
    assert.equal((await streak(GRAND3)).active_today, false);
    assert.equal((await rpc(MASTER, 'my_own_tasks()')).length, 1);
    await db.exec(SQL); // and forward again
    assert.equal((await streak(GRAND3)).active_today, true);
  });
});
