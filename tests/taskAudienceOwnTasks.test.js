/**
 * Migration 81 on PGlite: daily tasks for ticked levels and students, own tasks of the
 * top levels, and the rollback. The day's plan is the real _todo_status_on_internal().
 */
import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { resolveAndValidateDailyTask } from '../api/_dailyTasks.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SQL = read('supabase/migrations/81_task_audience_own_tasks.sql');
const ROLLBACK = read('supabase/rollbacks/81_task_audience_own_tasks_rollback.sql');
const PLAN = read('supabase/owner_phase19_followup_fixes.sql')
  .match(/CREATE OR REPLACE FUNCTION public\._todo_status_on_internal[\s\S]*?\n\$\$;/)[0];

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [OWNER, TEACHER, L1A, L1B, MASTER, FAR, GRAND] = [1, 2, 3, 4, 5, 6, 7].map(id);
const [BAR, KOT, CAT, ROUND] = [101, 102, 201, 202].map(id);

let db;
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function as(uid, fn) {
  await db.exec(`SELECT set_config('app.uid', '${uid}', false); SET ROLE authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('app.uid', '', false);`);
  }
}
const save = (uid, task, recipients = null, taskId = null) => as(uid, async () => (await q(
  'SELECT public.save_daily_task_atomic($1, $2, $3) AS r',
  [taskId, { title: 'T', section: 'basics', category_id: CAT, ...task }, recipients],
))[0].r.id);
const plan = async (student) => (await q('SELECT task_id FROM public._todo_status_on_internal($1)', [student])).map((r) => r.task_id);
const reads = async (uid) => as(uid, async () => (await q('SELECT id FROM public.daily_tasks')).map((r) => r.id));
const rpc = (uid, call, params = []) => as(uid, async () => (await q(`SELECT public.${call} AS r`, params))[0].r);

before(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, level text, centre_id uuid, active boolean DEFAULT true);
    CREATE TABLE public.categories (id uuid PRIMARY KEY, name text, section text, active boolean DEFAULT true);
    CREATE TABLE public.teacher_student_assignments (teacher_id uuid, student_id uuid);
    CREATE TABLE public.daily_tasks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, section text, category_id uuid, level text, activity_key text,
      flash_digits smallint, flash_count int, flash_speed_ms int, flash_mode text, required_count int DEFAULT 1,
      duration_seconds int, sort_order int, active boolean DEFAULT true, created_by uuid, created_at timestamptz DEFAULT now(),
      target_scope text NOT NULL DEFAULT 'all', centre_id uuid);
    CREATE TABLE public.daily_task_recipients (task_id uuid REFERENCES public.daily_tasks(id), student_id uuid, PRIMARY KEY (task_id, student_id));
    CREATE TABLE public.results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, category_id uuid, correct int, total int,
      entry_date date, created_at timestamptz DEFAULT now(), student_round_id uuid, source text DEFAULT 'manual');
    CREATE TABLE public.activity_results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_type text, correct int,
      total int, created_at timestamptz DEFAULT now(), settings jsonb DEFAULT '{}');
    CREATE TABLE public.drill_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_type text, result_row_id uuid,
      result_id uuid, settings jsonb DEFAULT '{}', started_at timestamptz DEFAULT now());
    CREATE TABLE public.rollout_boundaries (feature text PRIMARY KEY, status text, activated_at timestamptz);
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT state = 'everyone' FROM public.feature_flags WHERE key = k $$;
    CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
    CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT COALESCE((SELECT role = 'owner' FROM public.profiles WHERE id = auth.uid()), false) $$;
    CREATE FUNCTION public.is_teacher(u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT COALESCE((SELECT role = 'teacher' FROM public.profiles WHERE id = u), false) $$;
    CREATE FUNCTION public.has_teacher_permission(u uuid, p text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    CREATE FUNCTION public.is_teacher_assigned_to_student(t uuid, s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.teacher_student_assignments WHERE teacher_id = t AND student_id = s) $$;
    CREATE FUNCTION public.student_level(u uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT level FROM public.profiles WHERE id = u $$;
    CREATE FUNCTION public.content_centre_visible(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT c IS NULL OR c = (SELECT centre_id FROM public.profiles WHERE id = auth.uid()) $$;
    CREATE FUNCTION public.is_daily_task_recipient(p_task_id uuid, p_student_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT false $$;
    -- Only the recipient check of the live flash_start().
    CREATE FUNCTION public.flash_start(p jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
    DECLARE v_task public.daily_tasks;
    BEGIN
      SELECT * INTO v_task FROM public.daily_tasks WHERE id = (p->>'todo_task_id')::uuid;
      IF NOT EXISTS (SELECT 1 FROM public.daily_task_recipients WHERE task_id = v_task.id AND student_id = auth.uid()) THEN
        RETURN 'refused';
      END IF;
      RETURN 'started';
    END $$;
    ALTER TABLE public.daily_tasks ENABLE ROW LEVEL SECURITY;
    CREATE POLICY daily_tasks_read_policy ON public.daily_tasks FOR SELECT TO authenticated USING (is_admin());
    GRANT SELECT ON public.daily_tasks, public.profiles TO authenticated;
    INSERT INTO public.profiles VALUES ('${OWNER}', 'owner', NULL, NULL), ('${TEACHER}', 'teacher', NULL, '${BAR}'),
      ('${L1A}', 'student', 'Level 1', '${BAR}'), ('${L1B}', 'student', 'Level 1', '${BAR}'), ('${MASTER}', 'student', 'Master', '${BAR}'),
      ('${FAR}', 'student', 'Level 1', '${KOT}'), ('${GRAND}', 'student', 'Grandmaster', '${KOT}');
    INSERT INTO public.teacher_student_assignments VALUES ('${TEACHER}', '${L1A}');
    INSERT INTO public.categories VALUES ('${CAT}', '2d2r', 'basics'), ('${ROUND}', 'Paper A', 'round');
    INSERT INTO public.rollout_boundaries VALUES ('phase19_authoritative_todo', 'active', '2020-01-01');
  `);
  await db.exec(PLAN);
  await db.exec(SQL);
  await db.exec(SQL); // safe to run twice
});

describe('migration 81: levels and students', () => {
  it('gives a task to ticked levels and named students together', async () => {
    const task = await save(OWNER, { levels: ['Level 1'] }, [MASTER]);
    for (const s of [L1A, L1B, MASTER, FAR]) assert.ok((await plan(s)).includes(task), s);
    assert.ok(!(await plan(GRAND)).includes(task));
    assert.ok((await reads(L1A)).includes(task));
    assert.ok(!(await reads(GRAND)).includes(task));
    assert.ok((await reads(TEACHER)).includes(task), 'teachers still see level tasks');
  });

  it('follows a student who changes level', async () => {
    const task = await save(OWNER, { levels: ['Level 2'] });
    assert.ok(!(await plan(L1B)).includes(task));
    await db.exec(`UPDATE public.profiles SET level = 'Level 2' WHERE id = '${L1B}'`);
    assert.ok((await plan(L1B)).includes(task));
    await db.exec(`UPDATE public.profiles SET level = 'Level 1' WHERE id = '${L1B}'`);
  });

  it('a task of one centre stays in it', async () => {
    const task = await save(OWNER, { levels: ['Level 1'] });
    await db.exec(`UPDATE public.daily_tasks SET centre_id = '${BAR}' WHERE id = '${task}'`);
    assert.ok((await plan(L1A)).includes(task));
    assert.ok(!(await plan(FAR)).includes(task));
  });

  it('all students and the old single level still work', async () => {
    const all = await save(OWNER, {});
    const one = await save(OWNER, { level: 'Master' });
    assert.ok((await plan(GRAND)).includes(all));
    assert.ok((await plan(MASTER)).includes(one));
    assert.ok(!(await plan(L1A)).includes(one));
  });

  it('refuses unknown levels, staff as recipients, and levels or strangers from a teacher', async () => {
    await assert.rejects(save(OWNER, { levels: ['Level 9'] }), /Unknown level/);
    await assert.rejects(save(OWNER, {}, [TEACHER]), /only be given to students/);
    await assert.rejects(save(TEACHER, { levels: ['Level 1'] }), /not whole levels/);
    await assert.rejects(save(TEACHER, {}, [L1B]), /assigned to you/);
    const own = await save(TEACHER, {}, [L1A]);
    assert.ok((await plan(L1A)).includes(own));
    assert.ok(!(await plan(L1B)).includes(own));
  });

  it('an owner edit that does not name the audience keeps it; one that does replaces it', async () => {
    const task = await save(TEACHER, {}, [L1A]);
    await save(OWNER, { title: 'Renamed' }, null, task);
    assert.ok(!(await plan(L1B)).includes(task), 'not opened to everyone');
    assert.ok((await plan(L1A)).includes(task));
    await save(OWNER, { levels: [] }, [], task);
    assert.ok((await plan(GRAND)).includes(task), 'now for all students');
  });

  it('Flash Anzan and the practice API accept a ticked level', async () => {
    const task = await save(OWNER, { section: 'flash', category_id: null, levels: ['Master'] });
    assert.equal(await rpc(MASTER, 'flash_start($1)', [{ todo_task_id: task }]), 'started');
    assert.equal(await rpc(L1A, 'flash_start($1)', [{ todo_task_id: task }]), 'refused');

    const row = { id: task, section: 'flash', active: true, target_scope: 'targeted', levels: ['Master'], level: null, centre_id: null };
    const client = { from: (t) => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: t === 'daily_tasks' ? row : null, error: null }) };
      return chain;
    } };
    assert.equal((await resolveAndValidateDailyTask(client, task, { id: MASTER, level: 'Master', role: 'student' }, 'flash')).ok, true);
    assert.equal((await resolveAndValidateDailyTask(client, task, { id: L1A, level: 'Level 1', role: 'student' }, 'flash')).statusCode, 403);
  });
});

describe('migration 81: own tasks', () => {
  const add = (uid, task) => rpc(uid, 'add_own_task($1)', [task]);

  it('only the top levels may add', async () => {
    await assert.rejects(add(L1A, { section: 'basics' }), /Only Graduate/);
    await assert.rejects(add(OWNER, { section: 'basics' }), /Only Graduate/);
    assert.equal((await add(MASTER, { section: 'basics', category_id: CAT, required_count: 2 })).length, 1);
  });

  it('counts any matching practice of today, and stays out of the plan and the streak', async () => {
    const before = (await plan(MASTER)).length;
    await db.exec(`INSERT INTO public.results (student_id, category_id, correct, total, entry_date) VALUES
      ('${MASTER}', '${CAT}', 5, 6, public.today_ist()), ('${MASTER}', '${CAT}', 5, 6, public.today_ist() - 1)`);
    assert.deepEqual((await rpc(MASTER, 'my_own_tasks()')).map((t) => [t.done_count, t.done]), [[1, false]]);
    await db.exec(`INSERT INTO public.activity_results (student_id, activity_type, correct, total, settings) VALUES
      ('${MASTER}', 'flash_anzan', 1, 1, '{"digits": 2, "count": 10, "speed_ms": 1000, "mode": "add"}')`);
    const tasks = await add(MASTER, { section: 'flash', flash_digits: 2 });
    assert.equal(tasks[1].done, true);
    assert.equal((await add(MASTER, { section: 'flash', flash_digits: 3 }))[2].done, false);
    assert.equal((await plan(MASTER)).length, before);
  });

  it('checks the activity and the limit, and hides instead of deleting', async () => {
    await assert.rejects(add(GRAND, { section: 'basics', category_id: ROUND }), /not available/);
    await assert.rejects(add(GRAND, { section: 'dance' }), /check constraint/);
    await assert.rejects(add(GRAND, { section: 'elements', activity_key: '<b>x' }), /check constraint/);
    let tasks;
    for (let i = 0; i < 10; i += 1) tasks = await add(GRAND, { section: 'basics' });
    await assert.rejects(add(GRAND, { section: 'basics' }), /up to 10/);
    assert.equal((await rpc(MASTER, 'remove_own_task($1)', [tasks[0].id])).length, 3, 'not a classmate\'s');
    assert.equal((await rpc(GRAND, 'remove_own_task($1)', [tasks[0].id])).length, 9);
    assert.equal((await q('SELECT count(*)::int n FROM public.student_own_tasks WHERE student_id = $1', [GRAND]))[0].n, 10);
  });

  it('students read only their own rows and cannot write the table', async () => {
    const seen = await as(MASTER, () => q('SELECT DISTINCT student_id FROM public.student_own_tasks'));
    assert.deepEqual(seen, [{ student_id: MASTER }]);
    await assert.rejects(as(MASTER, () => q('DELETE FROM public.student_own_tasks')), /permission denied/);
  });

  it('the switch closes it', async () => {
    await db.exec(`UPDATE public.feature_flags SET state = 'off' WHERE key = 'own_tasks'`);
    assert.deepEqual(await rpc(MASTER, 'my_own_tasks()'), []);
    await assert.rejects(add(MASTER, { section: 'basics' }), /Only Graduate/);
    await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'own_tasks'`);
  });
});

describe('migration 81: rollback', () => {
  it('keeps every level task for the students who have it now', async () => {
    const task = await save(OWNER, { levels: ['Master'] });
    await db.exec(ROLLBACK);
    assert.ok((await plan(MASTER)).includes(task));
    assert.ok(!(await plan(L1A)).includes(task));
    await db.exec(SQL); // and forward again
    assert.ok((await plan(MASTER)).includes(task));
  });
});
