/**
 * Migration 58: simple login IDs (BAR_01, BAR_T01, TZ_01).
 *
 *  - the migration on PGlite: renumbering, old IDs kept, login lookup, counters,
 *    padding past 99, skipping taken IDs, running twice, rollback, grants;
 *  - shared/userCodes.js (demo mode and form hints);
 *  - api/_userCodes.js and resolveLoginEmail() in js/auth.js with fake clients.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { formatUserCode, isSimpleUserCode, nextFreeUserCode, userCodePrefix } from '../shared/userCodes.js';
import { loginEmailForCode, nextUserCode } from '../api/_userCodes.js';
import { resolveLoginEmail, loginIdCandidates } from '../js/auth.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MIGRATION_58 = read('supabase/migrations/58_simple_user_ids.sql');
const ROLLBACK_58 = read('supabase/rollbacks/58_simple_user_ids_rollback.sql');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const BAR = id(900);
const KTA = id(901);

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);

  CREATE TABLE public.centres (
    id uuid PRIMARY KEY,
    code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,8}$'),
    is_default boolean NOT NULL DEFAULT false
  );
  CREATE TABLE public.profiles (
    id uuid PRIMARY KEY,
    student_code text UNIQUE NOT NULL,
    full_name text,
    role text NOT NULL,
    level text,
    centre_id uuid REFERENCES public.centres (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz
  );
  GRANT SELECT ON public.profiles TO anon, authenticated;
  CREATE TABLE public.teacher_permissions (
    teacher_id uuid PRIMARY KEY REFERENCES public.profiles (id),
    can_view_students boolean NOT NULL DEFAULT true,
    can_schedule_live_classes boolean NOT NULL DEFAULT false
  );

  INSERT INTO public.centres (id, code, is_default) VALUES ('${BAR}', 'BAR', true), ('${KTA}', 'KTA', false);
`;

/** People like production: messy IDs, staff, a deleted student, an owner without a centre. */
const PEOPLE = [
  // [n, old code, role, centre, minutes after start, deleted, auth email]
  [1, 'ADMIN01', 'owner', null, 0, false],
  [2, 'STU101', 'student', BAR, 1, false],
  [3, '9001453902', 'centre_head', BAR, 2, false],
  [4, 'TEST02', 'student', BAR, 3, true],
  [5, 'STUD_04', 'student', BAR, 4, false],
  [6, 'TEACH_01', 'vice_centre_head', BAR, 5, false],
  [7, 'TCH01', 'teacher', BAR, 6, false],
  [8, 'BARAN_1', 'student', BAR, 7, false],
  [9, 'KOTA-1', 'student', KTA, 8, false],
  [10, 'REAL-MAIL', 'director', null, 9, false, 'someone@example.com'],
  [11, 'BAR_03', 'student', BAR, 10, false], // an old ID that looks like a new one
  [12, 'TEACH_02', 'student', BAR, 11, false], // a teacher added as a student by mistake
  [13, 'TEACH_03', 'student', KTA, 12, false], // same pattern in another centre: left alone
];

async function freshDb({ withMigration = true } = {}) {
  const db = new PGlite();
  await db.exec(BASE);
  for (const [n, code, role, centre, minutes, deleted, email] of PEOPLE) {
    await db.query(
      `INSERT INTO public.profiles (id, student_code, full_name, role, centre_id, created_at, deleted_at)
       VALUES ($1, $2, $3, $4, $5, timestamptz '2026-01-01 10:00+00' + make_interval(mins => $6::int),
               CASE WHEN $7::boolean THEN now() END)`,
      [id(n), code, `Person ${n}`, role, centre, minutes, deleted],
    );
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [id(n), email || `${code.toLowerCase()}@trendz.local`]);
  }
  if (withMigration) await db.exec(MIGRATION_58);
  return db;
}

async function codes(db) {
  const { rows } = await db.query('SELECT id, student_code, legacy_code FROM public.profiles ORDER BY created_at');
  return Object.fromEntries(rows.map((r) => [r.legacy_code, r.student_code]));
}

async function one(db, sql, params = []) {
  const { rows } = await db.query(sql, params);
  return Object.values(rows[0])[0];
}

describe('migration 58: new IDs for everyone already here', () => {
  it('renumbers by join date: students BAR_nn, centre staff BAR_Tnn, owners and directors TZ_nn', async () => {
    const db = await freshDb();
    assert.deepEqual(await codes(db), {
      ADMIN01: 'TZ_01',
      STU101: 'BAR_01',
      '9001453902': 'BAR_T01',
      TEST02: 'BAR_02', // deleted people get one too, so a restore still works
      STUD_04: 'BAR_04', // BAR_03 is someone's old ID, so it is skipped
      TEACH_01: 'BAR_T02',
      TCH01: 'BAR_T03',
      BARAN_1: 'BAR_05',
      'KOTA-1': 'KTA_01', // every centre counts on its own
      'REAL-MAIL': 'TZ_02',
      BAR_03: 'BAR_06',
      TEACH_02: 'BAR_T04', // now a teacher, so a staff ID
      TEACH_03: 'KTA_02',
    });
    const { rows } = await db.query('SELECT prefix, last_seq FROM public.user_code_counters ORDER BY prefix');
    assert.deepEqual(rows, [
      { prefix: 'BAR_', last_seq: 6 },
      { prefix: 'BAR_T', last_seq: 4 },
      { prefix: 'KTA_', last_seq: 2 },
      { prefix: 'TZ_', last_seq: 2 },
    ]);
  });

  it('TEACH_02/03/04 at Baran become teachers with default permissions; others are untouched', async () => {
    const db = await freshDb();
    const { rows } = await db.query(
      `SELECT p.id, p.role, p.level, (t.teacher_id IS NOT NULL) AS has_perms, t.can_schedule_live_classes
         FROM public.profiles p LEFT JOIN public.teacher_permissions t ON t.teacher_id = p.id
        WHERE p.id IN ($1, $2)`, [id(12), id(13)]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.deepEqual(byId[id(12)], { id: id(12), role: 'teacher', level: 'Teacher', has_perms: true, can_schedule_live_classes: false });
    assert.equal(byId[id(13)].role, 'student', 'only Baran');
    assert.equal(byId[id(13)].has_perms, false);
  });

  it('running it again changes nothing', async () => {
    const db = await freshDb();
    const before = await codes(db);
    await db.exec(MIGRATION_58);
    assert.deepEqual(await codes(db), before);
    assert.equal(await one(db, "SELECT last_seq FROM public.user_code_counters WHERE prefix = 'BAR_'"), 6);
  });

  it('does not touch sign-in emails', async () => {
    const db = await freshDb();
    assert.equal(await one(db, `SELECT email FROM auth.users WHERE id = '${id(5)}'`), 'stud_04@trendz.local');
  });
});

describe('migration 58: next_user_code', () => {
  it('continues each list, pads to two digits and grows past 99', async () => {
    const db = await freshDb();
    assert.equal(await one(db, `SELECT public.next_user_code('student', '${BAR}')`), 'BAR_07');
    assert.equal(await one(db, `SELECT public.next_user_code('teacher', '${BAR}')`), 'BAR_T05');
    assert.equal(await one(db, `SELECT public.next_user_code('director', NULL)`), 'TZ_03');
    assert.equal(await one(db, `SELECT public.next_user_code('owner', '${BAR}')`), 'TZ_04', 'network roles ignore the centre');
    assert.equal(await one(db, `SELECT public.next_user_code('student', NULL)`), 'BAR_08', 'no centre = the default centre');
    await db.exec("UPDATE public.user_code_counters SET last_seq = 98 WHERE prefix = 'BAR_'");
    assert.equal(await one(db, `SELECT public.next_user_code('student', '${BAR}')`), 'BAR_99');
    assert.equal(await one(db, `SELECT public.next_user_code('student', '${BAR}')`), 'BAR_100');
  });

  it('a new centre starts at 01 and an ID moving centre keeps its ID', async () => {
    const db = await freshDb();
    await db.exec(`INSERT INTO public.centres (id, code) VALUES ('${id(902)}', 'JPR')`);
    assert.equal(await one(db, `SELECT public.next_user_code('student', '${id(902)}')`), 'JPR_01');
    await db.exec(`UPDATE public.profiles SET centre_id = '${id(902)}' WHERE id = '${id(2)}'`);
    assert.equal(await one(db, `SELECT student_code FROM public.profiles WHERE id = '${id(2)}'`), 'BAR_01');
  });

  it('never hands out an ID that is already someone\'s current or old ID', async () => {
    const db = await freshDb();
    await db.exec(`UPDATE public.profiles SET legacy_code = 'BAR_07' WHERE id = '${id(7)}'`);
    await db.exec(`INSERT INTO public.profiles (id, student_code, role, centre_id) VALUES ('${id(50)}', 'BAR_08', 'student', '${BAR}')`);
    assert.equal(await one(db, `SELECT public.next_user_code('student', '${BAR}')`), 'BAR_09');
  });

  it('only the service role may take numbers', async () => {
    const db = await freshDb();
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`SET ROLE ${role}`);
      await assert.rejects(db.query(`SELECT public.next_user_code('student', '${BAR}')`), /permission denied/);
      await assert.rejects(db.query('SELECT * FROM public.user_code_counters'), /permission denied/);
      await db.exec('RESET ROLE');
    }
    await db.exec('SET ROLE service_role');
    assert.equal(await one(db, `SELECT public.next_user_code('student', '${BAR}')`), 'BAR_07');
    await db.exec('RESET ROLE');
  });
});

describe('migration 58: login_email_for', () => {
  it('old and new IDs give the same sign-in email, in any letter case', async () => {
    const db = await freshDb();
    await db.exec('SET ROLE anon');
    assert.equal(await one(db, "SELECT public.login_email_for('BAR_04')"), 'stud_04@trendz.local');
    assert.equal(await one(db, "SELECT public.login_email_for(' stud_04 ')"), 'stud_04@trendz.local');
    assert.equal(await one(db, "SELECT public.login_email_for('bar_t01')"), '9001453902@trendz.local');
    assert.equal(await one(db, "SELECT public.login_email_for('9001453902')"), '9001453902@trendz.local');
    await db.exec('RESET ROLE');
  });

  it('a new ID wins over someone else\'s identical old ID', async () => {
    const db = await freshDb();
    // BAR_03 was an old ID of person 11; nobody holds BAR_03 as a new ID (it was skipped).
    assert.equal(await one(db, "SELECT public.login_email_for('BAR_03')"), 'bar_03@trendz.local');
    // Force a clash to check the order: person 2 now holds BAR_03 as their new ID.
    await db.exec(`UPDATE public.profiles SET student_code = 'BAR_03' WHERE id = '${id(2)}'`);
    assert.equal(await one(db, "SELECT public.login_email_for('BAR_03')"), 'stu101@trendz.local');
  });

  it('never reveals a real email address and finds nothing for unknown IDs', async () => {
    const db = await freshDb();
    await db.exec('SET ROLE anon');
    assert.equal(await one(db, "SELECT public.login_email_for('TZ_02')"), null);
    assert.equal(await one(db, "SELECT public.login_email_for('REAL-MAIL')"), null);
    assert.equal(await one(db, "SELECT public.login_email_for('NOPE_99')"), null);
    assert.equal(await one(db, "SELECT public.login_email_for('')"), null);
    await db.exec('RESET ROLE');
  });
});

describe('rollback 58', () => {
  it('gives old IDs back and keeps the IDs of people added after 58', async () => {
    const db = await freshDb();
    const newCode = await one(db, `SELECT public.next_user_code('student', '${BAR}')`);
    await db.query("INSERT INTO public.profiles (id, student_code, role, centre_id) VALUES ($1, $2, 'student', $3)", [id(60), newCode, BAR]);
    await db.exec(ROLLBACK_58);
    const { rows } = await db.query('SELECT id, student_code, legacy_code FROM public.profiles ORDER BY created_at');
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    for (const [n, code] of PEOPLE) assert.equal(byId[id(n)].student_code, code);
    assert.equal(byId[id(60)].student_code, 'BAR_07');
    assert.ok(rows.every((r) => r.legacy_code === null));
  });
});

describe('shared/userCodes.js', () => {
  it('prefixes and formatting match the database', () => {
    assert.equal(userCodePrefix('student', 'bar'), 'BAR_');
    assert.equal(userCodePrefix('teacher', 'BAR'), 'BAR_T');
    assert.equal(userCodePrefix('centre_head', 'KTA'), 'KTA_T');
    assert.equal(userCodePrefix('owner', 'BAR'), 'TZ_');
    assert.equal(formatUserCode('BAR_', 1), 'BAR_01');
    assert.equal(formatUserCode('BAR_T', 42), 'BAR_T42');
    assert.equal(formatUserCode('BAR_', 100), 'BAR_100');
  });

  it('demo mode picks the next free ID', () => {
    assert.equal(nextFreeUserCode('BAR_', []), 'BAR_01');
    assert.equal(nextFreeUserCode('BAR_', ['STU101', 'BAR_01', 'bar_09', 'BAR_T12']), 'BAR_10');
    assert.equal(nextFreeUserCode('BAR_T', ['BAR_01', 'BAR_T01']), 'BAR_T02');
  });

  it('recognises the new format only', () => {
    for (const ok of ['BAR_01', 'BAR_T01', 'TZ_01', 'BAR_100']) assert.equal(isSimpleUserCode(ok), true, ok);
    for (const bad of ['STU101', 'BARAN_1', 'BAR_1', '9001453902', 'BAR_TX1', '']) assert.equal(isSimpleUserCode(bad), false, bad);
  });
});

describe('api/_userCodes.js', () => {
  const admin = (result) => ({ calls: [], rpc(fn, args) { this.calls.push({ fn, args }); return Promise.resolve(result); } });

  it('asks the database for the next ID', async () => {
    const a = admin({ data: 'BAR_07', error: null });
    assert.equal(await nextUserCode(a, 'student', BAR), 'BAR_07');
    assert.deepEqual(a.calls, [{ fn: 'next_user_code', args: { p_role: 'student', p_centre: BAR } }]);
    assert.equal(loginEmailForCode('BAR_07'), 'bar_07@trendz.local');
  });

  it('refuses errors and odd answers instead of making a bad login', async () => {
    await assert.rejects(nextUserCode(admin({ data: null, error: { message: 'boom' } }), 'student'), /Could not make a login ID/);
    await assert.rejects(nextUserCode(admin({ data: 'STU101', error: null }), 'student'), /Could not make a login ID/);
  });
});

describe('resolveLoginEmail (js/auth.js)', () => {
  const client = (result) => ({ calls: [], rpc(fn, args) { this.calls.push({ fn, args }); return typeof result === 'function' ? result() : Promise.resolve(result); } });

  it('uses the database answer for an old or new ID', async () => {
    const c = client({ data: 'stud_04@trendz.local', error: null });
    assert.equal(await resolveLoginEmail(c, 'BAR_04'), 'stud_04@trendz.local');
    assert.deepEqual(c.calls, [{ fn: 'login_email_for', args: { p_login: 'BAR_04' } }]);
  });

  it('falls back to the typed ID when the lookup is missing, fails or finds nothing', async () => {
    assert.equal(await resolveLoginEmail(client({ data: null, error: null }), 'BAR_04'), 'bar_04@trendz.local');
    assert.equal(await resolveLoginEmail(client({ data: null, error: { message: 'function not found' } }), 'STU101'), 'stu101@trendz.local');
    assert.equal(await resolveLoginEmail(client(() => Promise.reject(new Error('offline'))), 'STU101'), 'stu101@trendz.local');
    assert.equal(await resolveLoginEmail(client({ data: 'x@evil.example', error: null }), 'STU101'), 'stu101@trendz.local');
  });

  it('an email is used as typed, without a lookup', async () => {
    const c = client({ data: 'other@trendz.local', error: null });
    assert.equal(await resolveLoginEmail(c, 'Admin@Example.com'), 'admin@example.com');
    assert.equal(c.calls.length, 0);
  });
});

describe('forgiving login IDs (loginIdCandidates, js/auth.js)', () => {
  it('tries the typed ID first, then the tidy BAR_01 form', () => {
    assert.deepEqual(loginIdCandidates('bar01'), ['bar01', 'BAR_01']);
    assert.deepEqual(loginIdCandidates(' bar 1 '), ['bar 1', 'BAR_01']);
    assert.deepEqual(loginIdCandidates('Bar-100'), ['Bar-100', 'BAR_100']);
    assert.deepEqual(loginIdCandidates('bart2'), ['bart2', 'BAR_T02']);
    assert.deepEqual(loginIdCandidates('tz1'), ['tz1', 'TZ_01']);
    assert.deepEqual(loginIdCandidates('stud04'), ['stud04', 'STUD_04']);
  });

  it('adds nothing when the typed ID is already tidy or is not an ID shape', () => {
    assert.deepEqual(loginIdCandidates('BAR_01'), ['BAR_01']);
    assert.deepEqual(loginIdCandidates('bar_01'), ['bar_01']);
    assert.deepEqual(loginIdCandidates('admin'), ['admin']);
    assert.deepEqual(loginIdCandidates(''), []);
  });

  it('a mistyped ID still finds the account through the tidy form', async () => {
    const calls = [];
    const c = { rpc(fn, args) { calls.push(args.p_login); return Promise.resolve({ data: args.p_login === 'BAR_01' ? 'stud_01@trendz.local' : null, error: null }); } };
    assert.equal(await resolveLoginEmail(c, 'bar01'), 'stud_01@trendz.local');
    assert.deepEqual(calls, ['bar01', 'BAR_01']);
  });

  it('stops after a lookup error instead of trying more forms', async () => {
    const calls = [];
    const c = { rpc(fn, args) { calls.push(args.p_login); return Promise.resolve({ data: null, error: { message: 'function not found' } }); } };
    assert.equal(await resolveLoginEmail(c, 'bar01'), 'bar01@trendz.local');
    assert.deepEqual(calls, ['bar01']);
  });
});
