/**
 * Migration 59: move a student to another teacher or centre.
 *
 *  - move_student() on PGlite after migrations 30, 32, 33 and 36: who may move,
 *    teacher must be in the target centre, old teachers lose the student,
 *    history stays, audit rows, login ID unchanged, rollback;
 *  - the pure helpers in js/moveStudent.js.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { planMove, teachersFor } from '../js/moveStudent.js';


const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MIGRATION_30 = read('supabase/migrations/30_multi_centre_schema.sql');
const MIGRATION_32 = read('supabase/migrations/32_multi_centre_data.sql');
const MIGRATION_33 = read('supabase/migrations/33_centres_guard.sql');
const MIGRATION_36 = read('supabase/migrations/36_centre_head_panel.sql');
const MIGRATION_59 = read('supabase/migrations/59_move_students.sql');
const ROLLBACK_59 = read('supabase/rollbacks/59_move_students_rollback.sql');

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
  CREATE TABLE public.results (id serial PRIMARY KEY, student_id uuid, score int);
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
  INSERT INTO public.results (student_id, score) VALUES
    ('${P.STU_B1}', 10), ('${P.STU_B2}', 20), ('${P.STU_K}', 30);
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

/** Runs as the database owner with no signed-in person (like the service role). */
async function rows(db, sql, params = []) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
  return (await db.query(sql, params)).rows;
}

const call = (db, fn, args) => {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  return attempt(db, `SELECT public.${fn}(${list}) AS r`, args);
};

/**
 * Migrations 30, 32, 33, 35; centres BRN (default) and KTA.
 * BRN: head HEAD_B, teachers VICE_B and TCH_B, students STU_B1 / STU_B2.
 * KTA: head HEAD_K, teacher TCH_K, student STU_K.
 */
async function freshDb() {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(MIGRATION_30);
  await db.exec(MIGRATION_32);
  await db.exec(MIGRATION_33);
  await db.exec(MIGRATION_36);
  await db.exec(MIGRATION_59);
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
  return { db, brn, kta };
}

async function withVice(ctx) {
  await as(ctx.db, P.HEAD_B);
  const r = await call(ctx.db, 'set_person_role', [P.VICE_B, 'vice_centre_head', ctx.brn]);
  assert.equal(r.ok, true, r.error);
  return ctx;
}

const assignments = async (db, student) =>
  (await rows(db, 'SELECT teacher_id FROM public.teacher_student_assignments WHERE student_id = $1 ORDER BY teacher_id', [student]))
    .map((r) => r.teacher_id);

async function seedAssignments(db) {
  await rows(db, `INSERT INTO public.teacher_student_assignments (teacher_id, student_id) VALUES
    ($1, $3), ($2, $3)`, [P.TCH_B, P.VICE_B, P.STU_B1]);
}

describe('migration 59: move_student, change teacher', () => {
  it('a head moves a student to one teacher; other teachers lose them and the audit says so', async () => {
    const { db } = await freshDb();
    await seedAssignments(db);
    await as(db, P.HEAD_B);
    const r = await call(db, 'move_student', [P.STU_B1, P.TCH_B, null]);
    assert.equal(r.ok, true, r.error);
    assert.equal(r.rows[0].r.moved_centre, false);
    assert.deepEqual(r.rows[0].r.removed_teacher_ids, [P.VICE_B]);
    assert.deepEqual(await assignments(db, P.STU_B1), [P.TCH_B]);
    const audit = await rows(db, "SELECT teacher_id, action, details->>'via' AS via FROM public.teacher_audit_log ORDER BY action");
    assert.deepEqual(audit.map((a) => [a.teacher_id, a.action, a.via]), [[P.VICE_B, 'unassign_students', 'move_student']]);
  });

  it('a new teacher gets an assign_students audit row; no teacher clears all', async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    let r = await call(db, 'move_student', [P.STU_B2, P.TCH_B, null]);
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(await assignments(db, P.STU_B2), [P.TCH_B]);
    await as(db, P.HEAD_B);
    r = await call(db, 'move_student', [P.STU_B2, null, null]);
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(await assignments(db, P.STU_B2), []);
    const audit = await rows(db, 'SELECT action FROM public.teacher_audit_log ORDER BY created_at, action');
    assert.deepEqual(audit.map((a) => a.action).sort(), ['assign_students', 'unassign_students']);
  });

  it('a vice head may change teachers too', async () => {
    const ctx = await withVice(await freshDb());
    await as(ctx.db, P.VICE_B);
    const r = await call(ctx.db, 'move_student', [P.STU_B1, P.TCH_B, null]);
    assert.equal(r.ok, true, r.error);
  });

  it("a head cannot pick another centre's teacher or touch another centre's student", async () => {
    const { db } = await freshDb();
    await as(db, P.HEAD_B);
    let r = await call(db, 'move_student', [P.STU_B1, P.TCH_K, null]);
    assert.equal(r.ok, false);
    assert.match(r.error, /not in the centre/);
    r = await call(db, 'move_student', [P.STU_K, P.TCH_B, null]);
    assert.equal(r.ok, false);
    assert.match(r.error, /own centre/);
  });

  it('teachers and students cannot move anyone; staff cannot be moved with it', async () => {
    const { db } = await freshDb();
    for (const who of [P.TCH_B, P.STU_B2]) {
      await as(db, who);
      const r = await call(db, 'move_student', [P.STU_B1, P.TCH_B, null]);
      assert.equal(r.ok, false, `${who} should be refused`);
    }
    await as(db, P.HEAD_B);
    const r = await call(db, 'move_student', [P.TCH_B, null, null]);
    assert.equal(r.ok, false);
    assert.match(r.error, /Student not found/);
  });

  it('an inactive teacher cannot be chosen', async () => {
    const { db } = await freshDb();
    await rows(db, 'UPDATE public.profiles SET active = false WHERE id = $1', [P.TCH_B]);
    await as(db, P.HEAD_B);
    const r = await call(db, 'move_student', [P.STU_B1, P.TCH_B, null]);
    assert.equal(r.ok, false);
    assert.match(r.error, /active teacher/);
  });
});

describe('migration 59: move_student, change centre', () => {
  it('a head cannot move a student to another centre', async () => {
    const { db, kta } = await freshDb();
    await as(db, P.HEAD_B);
    const r = await call(db, 'move_student', [P.STU_B1, null, kta]);
    assert.equal(r.ok, false);
    assert.match(r.error, /owner or a director/);
  });

  it('a director moves a student with a new teacher; ID and results stay, old teachers lose them, transfer audited', async () => {
    const { db, kta } = await freshDb();
    await seedAssignments(db);
    const [before] = await rows(db, 'SELECT student_code, level FROM public.profiles WHERE id = $1', [P.STU_B1]);
    await as(db, P.DIRECTOR);
    const r = await call(db, 'move_student', [P.STU_B1, P.TCH_K, kta]);
    assert.equal(r.ok, true, r.error);
    assert.equal(r.rows[0].r.moved_centre, true);
    const [after] = await rows(db, 'SELECT student_code, level, centre_id, role FROM public.profiles WHERE id = $1', [P.STU_B1]);
    assert.equal(after.centre_id, kta);
    assert.equal(after.role, 'student');
    assert.equal(after.student_code, before.student_code);
    assert.equal(after.level, before.level);
    assert.deepEqual(await assignments(db, P.STU_B1), [P.TCH_K]);
    const [res] = await rows(db, 'SELECT count(*)::int AS n FROM public.results WHERE student_id = $1', [P.STU_B1]);
    assert.equal(res.n, 1);
    const audit = await rows(db, "SELECT after->>'centre_id' AS to FROM public.role_audit WHERE target_id = $1 AND action = 'transfer' AND actor_id = $2", [P.STU_B1, P.DIRECTOR]);
    assert.deepEqual(audit.map((a) => a.to), [kta]);
    // The Kota head now manages them, the Baran head no longer does.
    await as(db, P.HEAD_K);
    assert.equal((await call(db, 'move_student', [P.STU_B1, null, null])).ok, true);
    await as(db, P.HEAD_B);
    assert.equal((await call(db, 'move_student', [P.STU_B1, P.TCH_B, null])).ok, false);
  });

  it('the teacher must belong to the new centre', async () => {
    const { db, kta } = await freshDb();
    await as(db, P.OWNER);
    const r = await call(db, 'move_student', [P.STU_B1, P.TCH_B, kta]);
    assert.equal(r.ok, false);
    assert.match(r.error, /not in the centre/);
    const [p] = await rows(db, 'SELECT centre_id FROM public.profiles WHERE id = $1', [P.STU_B1]);
    assert.notEqual(p.centre_id, kta, 'nothing moved');
  });

  it('a suspended centre is refused', async () => {
    const { db, kta } = await freshDb();
    await as(db, P.OWNER);
    const s = await attempt(db, "UPDATE public.centres SET status = 'suspended' WHERE id = $1", [kta]);
    assert.equal(s.ok, true, s.error);
    const r = await call(db, 'move_student', [P.STU_B1, null, kta]);
    assert.equal(r.ok, false);
    assert.match(r.error, /not active/);
  });

  it('anon cannot call it; rollback removes it', async () => {
    const { db } = await freshDb();
    await as(db, null, 'anon');
    const r = await call(db, 'move_student', [P.STU_B1, null, null]);
    assert.equal(r.ok, false);
    await db.exec('RESET ROLE');
    await db.exec(ROLLBACK_59);
    const [{ n }] = await rows(db, "SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'move_student'");
    assert.equal(n, 0);
    await db.exec(MIGRATION_59);
    await db.exec(MIGRATION_59);
  });
});

describe('js/moveStudent.js helpers', () => {
  const teachers = [
    { id: 't1', full_name: 'Zara', role: 'teacher', centre_id: 'c1', active: true },
    { id: 't2', full_name: 'Amit', role: 'teacher', centre_id: 'c1', active: true },
    { id: 't3', full_name: 'Old', role: 'teacher', centre_id: 'c1', active: false },
    { id: 't4', full_name: 'Kota', role: 'teacher', centre_id: 'c2', active: true },
  ];
  const centres = [{ id: 'c1', name: 'Baran' }, { id: 'c2', name: 'Kota' }];
  const student = { id: 's1', full_name: 'Asha' };

  it('teachersFor lists active teachers of one centre by name', () => {
    assert.deepEqual(teachersFor(teachers, 'c1').map((t) => t.id), ['t2', 't1']);
    assert.deepEqual(teachersFor(teachers, 'c2').map((t) => t.id), ['t4']);
  });

  it('planMove: same teacher is no change; a new teacher is', () => {
    const base = { student, fromCentre: 'c1', teachers, centres, currentTeacherIds: ['t1'] };
    assert.equal(planMove({ ...base, teacherId: 't1' }).changed, false);
    const p = planMove({ ...base, teacherId: 't2' });
    assert.equal(p.changed, true);
    assert.equal(p.summary, 'Asha teacher: Amit.');
    assert.equal(planMove({ ...base, teacherId: null }).summary, 'Asha no teacher yet.');
  });

  it('planMove: centre moves need permission and a teacher from that centre', () => {
    const base = { student, fromCentre: 'c1', toCentre: 'c2', teachers, centres, currentTeacherIds: ['t1'] };
    assert.match(planMove({ ...base, teacherId: 't4' }).error, /owner or a director/);
    assert.match(planMove({ ...base, teacherId: 't1', canChangeCentre: true }).error, /not in the centre/);
    const p = planMove({ ...base, teacherId: 't4', canChangeCentre: true });
    assert.equal(p.movedCentre, true);
    assert.equal(p.summary, 'Asha moves to Kota, teacher: Kota.');
  });
});
