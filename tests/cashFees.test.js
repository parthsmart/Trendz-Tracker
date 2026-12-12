/**
 * Migration 66: fees paid in cash, recorded by heads (and owner / directors).
 * On PGlite after 56_upi_fees: who may record, centre limits, paid-until maths,
 * the pending-UPI guard, lists opened to heads, audit, rollback.
 * Plus the page helpers in js/feePayments.js.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { addOneYear } from '../shared/fees.js';
import { canRecordCash, claimPaidBy, exportRows } from '../js/feePayments.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SQL_56 = read('supabase/migrations/56_upi_fees.sql');
const SQL_66 = read('supabase/migrations/66_cash_fees.sql');
const ROLLBACK_66 = read('supabase/rollbacks/66_cash_fees_rollback.sql');

const OWNER = '11111111-1111-4111-8111-111111111111';
const HEAD = '22222222-2222-4222-8222-222222222222';
const TEACHER = '33333333-3333-4333-8333-333333333333';
const STU = '44444444-4444-4444-8444-444444444444';
const STU2 = '55555555-5555-4555-8555-555555555555';
const STU_K = '66666666-6666-4666-8666-666666666666';
const VICE = '77777777-7777-4777-8777-777777777777';
const NORTH = 'eeeeeeee-0000-4000-8000-000000000001';
const KOTA = 'eeeeeeee-0000-4000-8000-000000000002';

async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.centres (id uuid PRIMARY KEY, name text);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, full_name text, student_code text, level text,
      centre_id uuid, active boolean NOT NULL DEFAULT true, deleted_at timestamptz);
    CREATE TABLE public.role_audit (id bigserial PRIMARY KEY, actor_id uuid, actor_role text, target_id uuid, centre_id uuid,
      action text, before jsonb, after jsonb, at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION public.my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT role FROM public.profiles WHERE id = auth.uid() AND active $$;
    CREATE FUNCTION public.my_centre() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT centre_id FROM public.profiles WHERE id = auth.uid() AND active $$;
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
    CREATE FUNCTION public.is_network_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'director', 'admin'), false) $$;
    CREATE FUNCTION public.is_centre_admin(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT public.is_network_admin() OR (public.my_role() IN ('centre_head', 'vice_centre_head') AND public.my_centre() = p) $$;
    CREATE FUNCTION public.profile_centre(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT centre_id FROM public.profiles WHERE id = p $$;
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE((SELECT state = 'everyone' OR (state = 'owner_only' AND public.is_owner()) FROM public.feature_flags WHERE key = p_key), true) $$;
    INSERT INTO public.centres VALUES ('${NORTH}', 'North'), ('${KOTA}', 'Kota');
    INSERT INTO public.profiles (id, role, full_name, student_code, centre_id) VALUES
      ('${OWNER}', 'owner', 'Olive', NULL, NULL), ('${HEAD}', 'centre_head', 'Hari', NULL, '${NORTH}'),
      ('${VICE}', 'vice_centre_head', 'Vani', NULL, '${NORTH}'),
      ('${TEACHER}', 'teacher', 'Tara', NULL, '${NORTH}'), ('${STU}', 'student', 'Sam', 'BAR_01', '${NORTH}'),
      ('${STU2}', 'student', 'Ria', 'BAR_02', '${NORTH}'), ('${STU_K}', 'student', 'Kiran', 'KTA_01', '${KOTA}');
  `);
  await db.exec(SQL_56);
  await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'fees'`);
  await db.exec(SQL_66);
  return db;
}

async function as(db, uid, fn) {
  await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE; SET app.uid = '';`);
  }
}
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const today = async (db) => (await one(db, `SELECT public.fee_today()::text d`)).d;
const record = `SELECT public.fee_record_cash($1, $2, $3::date, $4) r`;

describe('66_cash_fees migration', () => {
  let db;
  before(async () => {
    db = await makeDb();
  });

  it('applies twice and keeps UPI rules for UPI rows', async () => {
    await db.exec(SQL_66);
    await assert.rejects(db.query(`INSERT INTO public.fee_payments (student_id, amount, utr, paid_on) VALUES ($1, 100, '123', CURRENT_DATE)`, [STU]), /check/i);
    await assert.rejects(db.query(`INSERT INTO public.fee_payments (student_id, amount, utr, paid_on) VALUES ($1, 100, NULL, CURRENT_DATE)`, [STU]), /check/i);
    await assert.rejects(db.query(`INSERT INTO public.fee_payments (student_id, amount, utr, paid_on, method) VALUES ($1, 100, '412345678901', CURRENT_DATE, 'cash')`, [STU]), /check/i);
  });

  it('a head records cash for their centre; paid-until moves one year; audited', async () => {
    const d = await today(db);
    const r = (await as(db, HEAD, () => one(db, record, [STU, 1200, d, ' R-101 ']))).r;
    assert.equal(r.method, 'cash');
    assert.equal(r.status, 'approved');
    assert.equal(r.paid_until, addOneYear(d));
    const row = await one(db, `SELECT utr, receipt_no, recorded_by, decided_by FROM public.fee_payments WHERE id = $1`, [r.id]);
    assert.deepEqual([row.utr, row.receipt_no, row.recorded_by, row.decided_by], [null, 'R-101', HEAD, HEAD]);
    const audit = await one(db, `SELECT actor_role, centre_id, after FROM public.role_audit WHERE action = 'fee_cash' ORDER BY id DESC LIMIT 1`);
    assert.equal(audit.actor_role, 'centre_head');
    assert.equal(audit.centre_id, NORTH);
    assert.equal(audit.after.receipt_no, 'R-101');

    // Paying again early carries on from the current paid-until date.
    const r2 = (await as(db, VICE, () => one(db, record, [STU, 1200, d, null]))).r;
    assert.equal(r2.paid_until, addOneYear(addOneYear(d)));
  });

  it('refuses other centres, teachers, students and bad input', async () => {
    const d = await today(db);
    await assert.rejects(as(db, HEAD, () => db.query(record, [STU_K, 1200, d, null])), /your centre/);
    await assert.rejects(as(db, TEACHER, () => db.query(record, [STU2, 1200, d, null])), /owner, a director or a centre head/);
    await assert.rejects(as(db, STU, () => db.query(record, [STU, 1200, d, null])), /owner, a director or a centre head/);
    await assert.rejects(as(db, HEAD, () => db.query(record, [TEACHER, 1200, d, null])), /Student not found/);
    await assert.rejects(as(db, HEAD, () => db.query(record, [STU2, 0, d, null])), /amount/);
    await assert.rejects(as(db, HEAD, () => db.query(record, [STU2, 1200, '2099-01-01', null])), /future/);
    await assert.rejects(as(db, HEAD, () => db.query(record, [STU2, 1200, d, 'x'.repeat(41)])), /too long/);
    // Owners may record for any centre.
    const r = (await as(db, OWNER, () => one(db, record, [STU_K, 900, d, null]))).r;
    assert.equal(r.method, 'cash');
  });

  it('waits for a pending UPI claim to be decided first', async () => {
    const d = await today(db);
    await as(db, STU2, () => db.query(`SELECT public.fee_submit_claim('412345678909', $1::date)`, [d]));
    await assert.rejects(as(db, HEAD, () => db.query(record, [STU2, 1200, d, null])), /waiting for a check/);
  });

  it('heads see only their centre in the lists; method and receipt are listed', async () => {
    const list = (await as(db, HEAD, () => db.query(`SELECT * FROM public.fee_payments_list('all')`))).rows;
    assert.ok(list.length >= 3);
    assert.ok(list.every((r) => r.centre_id === NORTH));
    assert.ok(list.some((r) => r.method === 'cash' && r.receipt_no === 'R-101'));
    assert.ok(list.some((r) => r.method === 'upi'));
    const ov = (await as(db, HEAD, () => db.query(`SELECT * FROM public.fee_overview()`))).rows;
    assert.deepEqual(ov.map((r) => r.student_code).sort(), ['BAR_01', 'BAR_02']);
    const ownerOv = (await as(db, OWNER, () => db.query(`SELECT * FROM public.fee_overview()`))).rows;
    assert.equal(ownerOv.length, 3);
    // Heads still cannot approve UPI claims.
    const pending = list.find((r) => r.status === 'pending');
    await assert.rejects(as(db, HEAD, () => db.query(`SELECT public.fee_decide($1, true)`, [pending.id])), /owner or a director/);
    await assert.rejects(as(db, TEACHER, () => db.query(`SELECT * FROM public.fee_overview()`)), /owner, a director or a centre head/);
  });

  it('rollback puts back owner-only lists and removes cash recording, keeping cash rows', async () => {
    const db2 = await makeDb();
    const d = await today(db2);
    await as(db2, HEAD, () => db2.query(record, [STU, 1200, d, null]));
    await db2.exec(ROLLBACK_66);
    await assert.rejects(as(db2, HEAD, () => db2.query(`SELECT * FROM public.fee_overview()`)), /owner or a director/);
    const n = await one(db2, `SELECT count(*)::int n FROM public.fee_payments WHERE method = 'cash'`);
    assert.equal(n.n, 1);
    const fn = await one(db2, `SELECT count(*)::int n FROM pg_proc WHERE proname IN ('fee_record_cash', 'fee_staff_centre')`);
    assert.equal(fn.n, 0);
  });
});

describe('cash fees on the Fee payments page (js/feePayments.js)', () => {
  it('who may record cash', () => {
    assert.equal(canRecordCash({ role: 'admin' }), true);
    assert.equal(canRecordCash({ role: 'centre_head' }), true);
    assert.equal(canRecordCash({ role: 'vice_centre_head' }), true);
    assert.equal(canRecordCash({ role: 'teacher' }), false);
    assert.equal(canRecordCash(null), false);
  });

  it('describes how a claim was paid', () => {
    assert.equal(claimPaidBy({ method: 'cash', receipt_no: 'R-1' }), 'Cash · receipt R-1');
    assert.equal(claimPaidBy({ method: 'cash' }), 'Cash');
    assert.equal(claimPaidBy({ utr: '412345678901' }), 'UTR 412345678901');
  });

  it('exports cash rows with method and receipt', () => {
    const rows = exportRows('all', { claims: [{ student_name: 'Sam', student_code: 'BAR_01', amount: 1200, method: 'cash', receipt_no: 'R-1', utr: null, paid_on: '2026-12-12', status: 'approved' }], overview: [] });
    assert.equal(rows[0].method, 'cash');
    assert.equal(rows[0].receipt, 'R-1');
    assert.equal(rows[0].utr, '');
  });
});
