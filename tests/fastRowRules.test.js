/**
 * Fast row rules (migration 77): everyone must see exactly the rows they saw before,
 * and the role checks must run once per query, not once per row.
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NEW = read('supabase/migrations/77_fast_row_rules.sql');
const OLD = read('supabase/rollbacks/77_fast_row_rules_rollback.sql');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TABLES = ['results', 'activity_results', 'student_xp_events', 'simple_practice_results', 'drill_sessions', 'student_rounds', 'attendance'];
// 1 admin; 2-5 teachers (all permissions, only marks attendance, none, switched off); 11-20 students; 99 unknown.
const PEOPLE = { admin: 1, teacher: 2, attendanceTeacher: 3, plainTeacher: 4, offTeacher: 5, student: 11, otherStudent: 15, unknown: 99 };

const BASE = `
  CREATE ROLE authenticated;
  CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
  CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, active boolean, deleted_at timestamptz);
  CREATE TABLE public.teacher_student_assignments (teacher_id uuid, student_id uuid);
  CREATE TABLE public.teacher_permissions (teacher_id uuid, name text);
  CREATE SEQUENCE public.admin_checks; GRANT ALL ON SEQUENCE public.admin_checks TO authenticated;
  CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$ BEGIN
    PERFORM nextval('public.admin_checks');
    RETURN EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'owner' AND active); END $$;
  CREATE FUNCTION public.is_teacher(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT COALESCE((SELECT role = 'teacher' AND active FROM public.profiles WHERE id = p), false) $$;
  CREATE FUNCTION public.has_teacher_permission(p uuid, n text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (SELECT 1 FROM public.teacher_permissions WHERE teacher_id = p AND name = n) $$;
  CREATE FUNCTION public.is_teacher_assigned_to_student(t uuid, s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (SELECT 1 FROM public.teacher_student_assignments WHERE teacher_id = t AND student_id = s) $$;
  INSERT INTO public.profiles VALUES ('${id(1)}', 'owner', true, NULL), ('${id(2)}', 'teacher', true, NULL),
    ('${id(3)}', 'teacher', true, NULL), ('${id(4)}', 'teacher', true, NULL), ('${id(5)}', 'teacher', false, NULL);
  INSERT INTO public.profiles SELECT ('00000000-0000-4000-8000-' || lpad(s::text, 12, '0'))::uuid, 'student', true,
    CASE WHEN s = 20 THEN now() END FROM generate_series(11, 20) s;
  INSERT INTO public.teacher_student_assignments SELECT t.id, s.id FROM public.profiles t, public.profiles s
    WHERE t.role = 'teacher' AND s.role = 'student' AND right(s.id::text, 1) IN ('1', '2', '3', '0');
  INSERT INTO public.teacher_permissions SELECT t, n FROM unnest(ARRAY['${id(2)}', '${id(5)}']::uuid[]) t,
    unnest(ARRAY['view_students', 'review_scores', 'generate_reports', 'mark_attendance']) n;
  INSERT INTO public.teacher_permissions VALUES ('${id(3)}', 'mark_attendance');
  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  CREATE POLICY profiles_select_policy ON public.profiles FOR SELECT TO authenticated USING (false);
  ${TABLES.map((t) => `CREATE TABLE public.${t} (n integer, student_id uuid);
    INSERT INTO public.${t} SELECT g, ('00000000-0000-4000-8000-' || lpad((11 + g % 10)::text, 12, '0'))::uuid FROM generate_series(1, 200) g;
    ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`).join('\n')}
  ${[...NEW.matchAll(/ALTER POLICY (\w+) ON public\.(\w+)/g)].filter((m) => m[2] !== 'profiles')
    .map((m) => `CREATE POLICY ${m[1]} ON public.${m[2]} FOR SELECT TO authenticated USING (false);`).join('\n')}
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
`;

describe('fast row rules (migration 77)', () => {
  let db;
  const as = (n, fn) => db.transaction(async (tx) => {
    await tx.exec(`SELECT set_config('app.uid', '${n ? id(n) : ''}', true); SET LOCAL ROLE authenticated;`);
    return fn(tx);
  });
  const visible = async () => {
    const out = {};
    for (const [who, n] of [...Object.entries(PEOPLE), ['signedOut', 0]]) {
      out[who] = await as(n, async (tx) => {
        const seen = {};
        for (const t of [...TABLES, 'profiles']) {
          const key = t === 'profiles' ? 'id::text' : 'n';
          seen[t] = (await tx.query(`SELECT ${key} AS k FROM public.${t} ORDER BY 1`)).rows.map((r) => r.k);
        }
        return seen;
      });
    }
    return out;
  };
  const adminChecks = async () => {
    await db.exec(`SELECT setval('public.admin_checks', 1, false)`);
    await as(PEOPLE.admin, (tx) => tx.query('SELECT count(*) FROM public.results'));
    const r = (await db.query('SELECT last_value, is_called FROM public.admin_checks')).rows[0];
    return r.is_called ? Number(r.last_value) : 0;
  };

  before(async () => {
    db = new PGlite();
    await db.exec(BASE);
  });

  it('everyone sees the same rows before and after, and after a rollback', async () => {
    await db.exec(OLD);
    const old = await visible();
    // The comparison only means something if the people differ.
    assert.equal(old.admin.results.length, 200);
    assert.equal(old.teacher.results.length, 80);
    assert.equal(old.student.results.length, 20);
    assert.equal(old.attendanceTeacher.results.length, 0);
    assert.equal(old.attendanceTeacher.attendance.length, 80);
    assert.equal(old.offTeacher.results.length, 0);
    assert.equal(old.signedOut.results.length, 0);
    await db.exec(NEW);
    assert.deepEqual(await visible(), old);
    await db.exec(OLD);
    assert.deepEqual(await visible(), old);
  });

  it('asks for the role once per query instead of once per row', async () => {
    await db.exec(OLD);
    assert.equal(await adminChecks(), 200);
    await db.exec(NEW);
    assert.equal(await adminChecks(), 1);
  });
});
