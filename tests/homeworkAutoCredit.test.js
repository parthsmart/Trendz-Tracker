/**
 * Migration 69: homework ticks itself off from practice the student already did.
 * PGlite with stubs shaped like production (drill_sessions, results, activity_results,
 * homework tables). Checks matching rules, no double credit, dates, switch, rollback.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SQL_69 = read('supabase/migrations/69_homework_auto_credit.sql');
const ROLLBACK_69 = read('supabase/rollbacks/69_homework_auto_credit_rollback.sql');

const OWNER = '11111111-1111-4111-8111-111111111111';
const STU = '44444444-4444-4444-8444-444444444444';
const STU2 = '55555555-5555-4555-8555-555555555555';
const CAT = 'cccccccc-0000-4000-8000-000000000001';
const CAT2 = 'cccccccc-0000-4000-8000-000000000002';

let seq = 0;
const uid = () => `dddddddd-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

async function makeDb({ flag = 'everyone' } = {}) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, level text, active boolean NOT NULL DEFAULT true);
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('owner', 'admin')) $$;
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
        WHEN 'off' THEN false WHEN 'owner_only' THEN public.is_owner() ELSE true END $$;
    CREATE TABLE public.results (id uuid PRIMARY KEY, student_id uuid, category_id uuid);
    CREATE TABLE public.activity_results (id uuid PRIMARY KEY, student_id uuid, activity_type text);
    CREATE TABLE public.drill_sessions (id uuid PRIMARY KEY, student_id uuid, activity_type text, settings jsonb,
      min_seconds numeric, started_at timestamptz, status text, result_id uuid, result_row_id uuid);
    CREATE TABLE public.homework_assignments (id uuid PRIMARY KEY, title text, target_type text, target_level text,
      target_student_id uuid, activity_type text, category_id uuid, settings jsonb DEFAULT '{}'::jsonb,
      duration_seconds int, required_count int, assigned_date date, due_date date, created_at timestamptz DEFAULT now());
    CREATE TABLE public.homework_completions (id bigserial PRIMARY KEY, assignment_id uuid, student_id uuid,
      progress_count int NOT NULL DEFAULT 0 CHECK (progress_count >= 0), status varchar(20) NOT NULL,
      session_id uuid, submission_history jsonb DEFAULT '[]'::jsonb, completed_at timestamptz, updated_at timestamptz,
      CONSTRAINT uq_homework_student_assignment UNIQUE (assignment_id, student_id));
    CREATE TABLE public.homework_bound_sessions (assignment_id uuid, student_id uuid, session_id uuid);
    CREATE FUNCTION public.is_student_homework_recipient(p_assignment uuid, p_student uuid) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.homework_assignments h JOIN public.profiles p ON p.id = p_student
        WHERE h.id = p_assignment AND (h.target_type = 'all' OR (h.target_type = 'student' AND h.target_student_id = p_student)
          OR (h.target_type = 'level' AND h.target_level = p.level))) $$;
    INSERT INTO public.profiles VALUES ('${OWNER}', 'owner', NULL, true), ('${STU}', 'student', 'Level 2', true),
      ('${STU2}', 'student', 'Level 3', true);
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
  `);
  await db.exec(SQL_69);
  await db.exec(`UPDATE public.feature_flags SET state = '${flag}' WHERE key = 'homework_auto'`);
  return db;
}

async function as(db, who, fn) {
  await db.exec(`SET app.uid = '${who}'; SET ROLE authenticated;`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SET app.uid = '';`); }
}
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const credit = (db, who) => as(db, who, () => one(db, `SELECT public.homework_auto_credit() r`)).then((x) => x.r);
const today = async (db) => (await one(db, `SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text d`)).d;

async function homework(db, fields) {
  const id = uid();
  const f = { title: 'HW', target_type: 'all', target_level: null, target_student_id: null, activity_type: 'basics',
    category_id: CAT, settings: {}, duration_seconds: null, required_count: 2, due_date: null, ...fields };
  await db.query(`INSERT INTO public.homework_assignments (id, title, target_type, target_level, target_student_id, activity_type,
      category_id, settings, duration_seconds, required_count, assigned_date, due_date)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date)`,
  [id, f.title, f.target_type, f.target_level, f.target_student_id, f.activity_type, f.category_id, JSON.stringify(f.settings),
    f.duration_seconds, f.required_count, f.assigned_date, f.due_date]);
  return id;
}

async function basicsSession(db, student, { cat = CAT, started, seconds = 120, status = 'submitted', withResult = true, extra = {} } = {}) {
  const id = uid();
  const rid = uid();
  if (withResult) await db.query(`INSERT INTO public.results VALUES ($1, $2, $3)`, [rid, student, cat]);
  await db.query(`INSERT INTO public.drill_sessions VALUES ($1, $2, 'basics', $3, $4, $5::timestamptz, $6, $7, NULL)`,
    [id, student, JSON.stringify({ category_id: cat, duration_seconds: seconds, ...extra }), seconds, started, status, withResult ? rid : null]);
  return id;
}

async function flashSession(db, student, { started, settings }) {
  const id = uid();
  const rid = uid();
  await db.query(`INSERT INTO public.activity_results VALUES ($1, $2, 'flash_anzan')`, [rid, student]);
  await db.query(`INSERT INTO public.drill_sessions VALUES ($1, $2, 'flash_anzan', $3, NULL, $4::timestamptz, 'submitted', $5, NULL)`,
    [id, student, JSON.stringify(settings), started, rid]);
  return id;
}

describe('69_homework_auto_credit', () => {
  let db;
  let d;
  before(async () => {
    db = await makeDb();
    await db.exec(SQL_69);
    d = await today(db);
  });

  it('credits matching Basics practice up to the count, once, and completes the homework', async () => {
    const hw = await homework(db, { assigned_date: d, required_count: 2, duration_seconds: 60 });
    const s1 = await basicsSession(db, STU, { started: `${d}T10:00:00Z` });
    await basicsSession(db, STU, { started: `${d}T10:05:00Z`, cat: CAT2 }); // other category
    await basicsSession(db, STU, { started: `${d}T10:06:00Z`, seconds: 30 }); // too short
    await basicsSession(db, STU, { started: `${d}T10:07:00Z`, status: 'open' }); // not finished
    await basicsSession(db, STU, { started: `${d}T10:08:00Z`, withResult: false }); // no saved result
    let r = await credit(db, STU);
    assert.equal(r.credited, 1);
    let c = await one(db, `SELECT progress_count, status, submission_history h FROM public.homework_completions WHERE assignment_id = $1`, [hw]);
    assert.deepEqual([c.progress_count, c.status], [1, 'in_progress']);
    assert.equal(c.h[0].session_id, s1);
    assert.equal(c.h[0].auto, true);
    // Again: nothing new.
    assert.equal((await credit(db, STU)).credited, 0);
    await basicsSession(db, STU, { started: `${d}T11:00:00Z` });
    await basicsSession(db, STU, { started: `${d}T11:10:00Z` });
    r = await credit(db, STU);
    assert.equal(r.credited, 1);
    assert.deepEqual(r.completed, [hw]);
    c = await one(db, `SELECT progress_count, status, completed_at FROM public.homework_completions WHERE assignment_id = $1`, [hw]);
    assert.deepEqual([c.progress_count, c.status], [2, 'completed']);
    assert.ok(c.completed_at);
  });

  it('never credits one session to two homeworks, or practice before the homework was set', async () => {
    const hwA = await homework(db, { assigned_date: d, category_id: CAT2, required_count: 1, target_type: 'student', target_student_id: STU2 });
    const hwB = await homework(db, { assigned_date: d, category_id: CAT2, required_count: 1, target_type: 'student', target_student_id: STU2 });
    const yesterday = (await one(db, `SELECT ($1::date - 1)::text d`, [d])).d;
    await basicsSession(db, STU2, { cat: CAT2, started: `${yesterday}T05:00:00Z` }); // before assigned date
    const s = await basicsSession(db, STU2, { cat: CAT2, started: `${d}T12:00:00Z` });
    const r = await credit(db, STU2);
    assert.equal(r.credited, 1);
    const rows = (await db.query(`SELECT assignment_id, progress_count FROM public.homework_completions WHERE student_id = $1 ORDER BY assignment_id`, [STU2])).rows;
    assert.equal(rows.length, 1);
    assert.ok([hwA, hwB].includes(rows[0].assignment_id));
    const again = await one(db, `SELECT count(*)::int n FROM public.homework_completions WHERE submission_history::text LIKE $1`, [`%${s}%`]);
    assert.equal(again.n, 1);
  });

  it('skips sessions bound to another homework and homework not meant for the student', async () => {
    const other = await homework(db, { assigned_date: d, required_count: 1, target_type: 'level', target_level: 'Level 9' });
    const mine = await homework(db, { assigned_date: d, required_count: 1, category_id: CAT, target_type: 'student', target_student_id: STU2 });
    const bound = await basicsSession(db, STU2, { started: `${d}T13:00:00Z` });
    await db.query(`INSERT INTO public.homework_bound_sessions VALUES ($1, $2, $3)`, [other, STU2, bound]);
    assert.equal((await credit(db, STU2)).credited, 0);
    const n = await one(db, `SELECT count(*)::int n FROM public.homework_completions WHERE assignment_id IN ($1, $2)`, [other, mine]);
    assert.equal(n.n, 0);
  });

  it('Flash homework matches digits, count, mode and speed', async () => {
    const hw = await homework(db, { assigned_date: d, activity_type: 'flash', category_id: null, required_count: 1,
      target_type: 'student', target_student_id: STU, settings: { digits: 1, count: 20, mode: 'add', speed_ms: 800 } });
    await flashSession(db, STU, { started: `${d}T14:00:00Z`, settings: { digits: 2, count: 20, mode: 'add', speed_ms: 800 } });
    assert.equal((await credit(db, STU)).credited, 0);
    await flashSession(db, STU, { started: `${d}T14:10:00Z`, settings: { digits: 1, count: 20, mode: 'add', speed_ms: 800 } });
    const r = await credit(db, STU);
    assert.equal(r.credited, 1);
    assert.deepEqual(r.completed, [hw]);
  });

  it('does nothing while the switch is Only me, or for staff', async () => {
    const db2 = await makeDb({ flag: 'owner_only' });
    const d2 = await today(db2);
    await homework(db2, { assigned_date: d2, required_count: 1 });
    await basicsSession(db2, STU, { started: `${d2}T10:00:00Z` });
    const r = await credit(db2, STU);
    assert.equal(r.credited, 0);
    assert.equal(r.off, true);
    assert.equal((await credit(db2, OWNER)).credited, 0);
  });

  it('rollback removes the function and the switch', async () => {
    const db2 = await makeDb();
    await db2.exec(ROLLBACK_69);
    const n = await one(db2, `SELECT count(*)::int n FROM pg_proc WHERE proname = 'homework_auto_credit'`);
    assert.equal(n.n, 0);
    assert.equal((await one(db2, `SELECT count(*)::int n FROM public.feature_flags WHERE key = 'homework_auto'`)).n, 0);
  });
});

describe('homework auto-credit on the student side (js/homeworkData.js)', () => {
  it('calls the server once per page and remembers whether it is on', async () => {
    const { autoCreditHomework, isAutoCreditOn, autoCreditHint } = await import('../js/homeworkData.js');
    let calls = 0;
    const fake = { rpc: async (name) => { calls += 1; assert.equal(name, 'homework_auto_credit'); return { data: { credited: 1, completed: [] }, error: null }; } };
    const a = await autoCreditHomework(fake);
    const b = await autoCreditHomework(fake);
    assert.equal(calls, 1);
    assert.equal(a.credited, 1);
    assert.equal(b, a);
    assert.equal(isAutoCreditOn(), true);
    assert.match(autoCreditHint('basics'), /counts automatically/);
    assert.equal(autoCreditHint('paper'), '');
  });
});
