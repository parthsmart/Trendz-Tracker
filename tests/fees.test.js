/**
 * UPI fees: UTR / UPI link / date helpers, page helpers, the fee email endpoint, and the
 * 56_upi_fees migration (permissions, duplicate UTRs, paid-until maths, audit) on PGlite.
 * All UPI IDs and emails here are made-up test values.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

import {
  addDays,
  addOneYear,
  buildUpiLink,
  feeStatus,
  feeStatusLabel,
  nextPaidUntil,
  statusFromClaims,
  validateNotifyEmails,
  validatePaidOn,
  validateUtr,
} from '../shared/fees.js';
import { exportRows, overviewForView } from '../js/feePayments.js';
import { feeBannerHtml } from '../js/feeBanner.js';
import { qrSvg } from '../js/feesQr.js';
import { buildClaimEmail, getFeeEmailConfig, handleFeeNotify, isDeliverableEmail } from '../api/_feeEmail.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIG_DIR = path.join(ROOT, 'supabase/migrations');
const MIGRATION = fs.readdirSync(MIG_DIR).find((f) => /^\d+_upi_fees\.sql$/.test(f));
const SQL = fs.readFileSync(path.join(MIG_DIR, MIGRATION), 'utf8');

const TEST_UPI = 'test.payee@okbank';

describe('UTR validation', () => {
  it('accepts 12 digits, also with spaces or dashes', () => {
    assert.deepEqual(validateUtr('412345678901'), { ok: true, utr: '412345678901', error: '' });
    assert.equal(validateUtr(' 4123 4567-8901 ').utr, '412345678901');
    assert.equal(validateUtr(' 4123 4567-8901 ').ok, true);
  });
  it('rejects empty, letters, short and long', () => {
    assert.equal(validateUtr('').ok, false);
    assert.match(validateUtr('41234567890A').error, /numbers only/);
    assert.match(validateUtr('12345').error, /exactly 12 digits \(you typed 5\)/);
    assert.equal(validateUtr('1234567890123').ok, false);
  });
});

describe('UPI link builder', () => {
  it('builds the upi://pay link with amount, currency and note', () => {
    const link = buildUpiLink({ payeeUpi: TEST_UPI, payeeName: 'Test Payee', amount: 1200, studentCode: 'TZ-101' });
    assert.equal(link, 'upi://pay?pa=test.payee@okbank&pn=Test%20Payee&am=1200.00&cu=INR&tn=Trendz%20fee%20TZ-101');
  });
  it('strips odd characters from the student code and encodes the name', () => {
    const link = buildUpiLink({ payeeUpi: TEST_UPI, payeeName: 'A & B', amount: '999.5', studentCode: 'x&y=z' });
    assert.match(link, /pn=A%20%26%20B&/);
    assert.match(link, /am=999\.50&/);
    assert.match(link, /tn=Trendz%20fee%20xyz$/);
  });
  it('throws when not set up', () => {
    assert.throws(() => buildUpiLink({ payeeUpi: '', payeeName: 'X', amount: 1200 }), /UPI ID/);
    assert.throws(() => buildUpiLink({ payeeUpi: 'not-an-id', payeeName: 'X', amount: 1200 }), /UPI ID/);
    assert.throws(() => buildUpiLink({ payeeUpi: TEST_UPI, payeeName: ' ', amount: 1200 }), /payee name/);
    assert.throws(() => buildUpiLink({ payeeUpi: TEST_UPI, payeeName: 'X', amount: 0 }), /amount/);
  });
  it('makes an SVG QR code', () => {
    const svg = qrSvg(buildUpiLink({ payeeUpi: TEST_UPI, payeeName: 'X', amount: 1200 }));
    assert.match(svg, /^<svg role="img" aria-label="UPI QR code" /);
    assert.match(svg, /<\/svg>$/);
  });
});

describe('paid-until maths and status', () => {
  it('adds one year, clamping 29 Feb', () => {
    assert.equal(addOneYear('2026-11-29'), '2027-11-29');
    assert.equal(addOneYear('2028-02-29'), '2029-02-28');
    assert.equal(addOneYear('2026-12-31'), '2027-12-31');
  });
  it('renewing early extends from the current paid-until date', () => {
    assert.deepEqual(nextPaidUntil('2026-11-01'), { periodStart: '2026-11-01', paidUntil: '2027-11-01' });
    assert.deepEqual(nextPaidUntil('2027-10-01', '2027-11-01'), { periodStart: '2027-11-01', paidUntil: '2028-11-01' });
    assert.deepEqual(nextPaidUntil('2028-01-05', '2027-11-01'), { periodStart: '2028-01-05', paidUntil: '2029-01-05' });
  });
  it('payment date must be within the last 120 days', () => {
    const today = '2026-11-29';
    assert.equal(validatePaidOn(today, today).ok, true);
    assert.equal(validatePaidOn('2026-11-30', today).ok, false);
    assert.equal(validatePaidOn(addDays(today, -120), today).ok, true);
    assert.equal(validatePaidOn(addDays(today, -121), today).ok, false);
    assert.equal(validatePaidOn('', today).ok, false);
  });
  it('status: paid, pending, rejected, due', () => {
    const today = '2026-11-29';
    assert.equal(feeStatus({ paidUntil: '2026-11-29' }, today).key, 'paid');
    assert.equal(feeStatus({ paidUntil: '2026-11-28' }, today).key, 'due');
    assert.equal(feeStatus({ pending: true }, today).key, 'pending');
    assert.equal(feeStatus({ paidUntil: '2027-01-01', pending: true }, today).renewalPending, true);
    const rej = feeStatus({ lastStatus: 'rejected', lastRejectReason: 'UTR not found' }, today);
    assert.equal(feeStatusLabel(rej), 'Rejected: UTR not found');
    assert.equal(feeStatusLabel(feeStatus({ paidUntil: '2027-11-29' }, today)), 'Paid until 29 Nov 2027');
    const st = statusFromClaims([
      { status: 'approved', paid_until: '2027-11-01', created_at: '2026-11-01' },
      { status: 'rejected', reject_reason: 'x', created_at: '2026-11-20' },
    ], today);
    assert.equal(st.key, 'paid');
  });
  it('notification emails: lower-cased, de-duplicated, at most 5', () => {
    assert.deepEqual(validateNotifyEmails('A@Example.com, a@example.com\nb@example.org').emails, ['a@example.com', 'b@example.org']);
    assert.equal(validateNotifyEmails('nope').ok, false);
    assert.equal(validateNotifyEmails(['1@x.co', '2@x.co', '3@x.co', '4@x.co', '5@x.co', '6@x.co']).ok, false);
  });
});

describe('Fee payments page helpers', () => {
  const today = '2026-11-29';
  const overview = [
    { student_name: 'Paid', student_code: 'P1', paid_until: '2027-01-01' },
    { student_name: 'Due', student_code: 'D1' },
    { student_name: 'Rej', student_code: 'R1', last_status: 'rejected', last_reject_reason: 'wrong' },
    { student_name: 'Wait', student_code: 'W1', pending_id: 'x' },
  ];
  it('filters due (with rejected) and paid', () => {
    assert.deepEqual(overviewForView(overview, 'due', today).map((r) => r.student_code), ['D1', 'R1']);
    assert.deepEqual(overviewForView(overview, 'paid', today).map((r) => r.student_code), ['P1']);
  });
  it('export rows for claims and overview', () => {
    const claims = [{ student_name: 'S', student_code: 'C', amount: 1200, utr: '412345678901', paid_on: '2026-11-20', status: 'pending', created_at: 't' }];
    assert.equal(exportRows('pending', { claims, overview }, today)[0].utr, '412345678901');
    assert.equal(exportRows('paid', { claims, overview }, today)[0].status, 'Paid until 1 Jan 2027');
  });
  it('banner only for due or rejected', () => {
    assert.equal(feeBannerHtml({ key: 'paid' }, 1200), '');
    assert.equal(feeBannerHtml({ key: 'pending' }, 1200), '');
    assert.match(feeBannerHtml({ key: 'due' }, 1200), /₹1,200/);
    assert.match(feeBannerHtml({ key: 'rejected' }, 1200), /could not confirm/);
  });
});

// ---------------------------------------------------------------------------
// Email endpoint, with a fake service-role client
// ---------------------------------------------------------------------------
function fakeDb({ caller, claim, emails = [], student, centre, authEmail }) {
  const writes = [];
  const table = (name) => {
    const q = { filters: {}, patch: null };
    const api = {
      select: () => api,
      eq: (k, v) => ((q.filters[k] = v), api),
      is: (k, v) => ((q.filters[`${k}__is`] = v), api),
      update: (patch) => ((q.patch = patch), api),
      maybeSingle: async () => {
        if (name === 'profiles') return { data: q.filters.id === caller?.id ? caller : student };
        if (name === 'fee_payments') return { data: claim };
        if (name === 'fee_notify_emails') return { data: { emails } };
        if (name === 'centres') return { data: centre };
        return { data: null };
      },
      then: (resolve) => {
        // update(...).eq(...).is(...).select(...) awaited directly
        writes.push({ name, patch: q.patch, filters: q.filters });
        const field = Object.keys(q.patch || {})[0];
        const ok = !(field && q.filters[`${field}__is`] === null && claim[field]);
        if (ok && field) claim[field] = q.patch[field];
        resolve({ data: ok ? [{ id: claim.id }] : [] });
      },
    };
    return api;
  };
  return {
    writes,
    from: table,
    auth: { admin: { getUserById: async () => ({ data: { user: { email: authEmail } } }) } },
  };
}

describe('fee email endpoint', () => {
  const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
  const CLAIM_ID = 'cccccccc-0000-4000-8000-000000000001';
  const config = { apiKey: 're_test_key', from: 'Trendz <fees@example.com>', siteUrl: 'https://trendz-tracker.vercel.app' };
  const baseClaim = () => ({ id: CLAIM_ID, student_id: STUDENT_ID, amount: 1200, utr: '412345678901', paid_on: '2026-11-20', status: 'pending', notified_at: null });
  const student = { full_name: 'Sam <b>', student_code: 'TZ101', centre_id: 'c1' };

  it('reads config without leaking a missing key', () => {
    assert.equal(getFeeEmailConfig({}), null);
    assert.equal(getFeeEmailConfig({ RESEND_API_KEY: 'your_key' }), null);
    assert.equal(getFeeEmailConfig({ RESEND_API_KEY: 're_x' }).from, 'Trendz Tracker <onboarding@resend.dev>');
    assert.equal(getFeeEmailConfig({ RESEND_API_KEY: 're_x', REPORT_FROM_EMAIL: 'R <r@example.com>', FEE_FROM_EMAIL: 'F <f@example.com>' }).from, 'F <f@example.com>');
  });

  it('claim email has the details and no approve link', () => {
    const mail = buildClaimEmail({ student, centre: { name: 'North' }, claim: baseClaim(), siteUrl: config.siteUrl });
    assert.match(mail.text, /Sam <b> \(TZ101\)/);
    assert.match(mail.text, /North/);
    assert.match(mail.text, /₹1,200/);
    assert.match(mail.text, /412345678901/);
    assert.match(mail.text, /20 Nov 2026/);
    assert.match(mail.html, /Sam &lt;b&gt;/);
    assert.match(mail.html, /\/pages\/fee-payments\.html"/);
    assert.doesNotMatch(mail.html + mail.text, /approve\?|token=|fee_decide/i);
  });

  it('sends once to the notification addresses when the student asks', async () => {
    const claim = baseClaim();
    const db = fakeDb({ caller: { id: STUDENT_ID, role: 'student', active: true }, claim, emails: ['dad@example.com', 'x@trendz.local'], student, centre: { name: 'North' } });
    const sent = [];
    const fetchImpl = async (url, opts) => (sent.push(JSON.parse(opts.body)), { ok: true });
    const out = await handleFeeNotify({ body: { kind: 'claim', id: CLAIM_ID }, db, user: { id: STUDENT_ID }, config, fetchImpl });
    assert.deepEqual(out, { status: 200, body: { sent: true } });
    assert.deepEqual(sent[0].to, ['dad@example.com']);
    const again = await handleFeeNotify({ body: { kind: 'claim', id: CLAIM_ID }, db, user: { id: STUDENT_ID }, config, fetchImpl });
    assert.equal(again.body.reason, 'already_sent');
    assert.equal(sent.length, 1);
  });

  it('goes through Gmail when that is set up, and hides the password on failure', async () => {
    const claim = baseClaim();
    const caller = { id: STUDENT_ID, role: 'student', active: true };
    const db = fakeDb({ caller, claim, emails: ['dad@example.com'], student });
    const gmail = { user: 'sender@example.com', pass: 'secretpassword' };
    const args = { body: { kind: 'claim', id: CLAIM_ID }, db, user: caller, config: { ...config, apiKey: undefined, gmail }, fetchImpl: async () => assert.fail('no Resend') };
    const failed = await handleFeeNotify({ ...args, gmailImpl: async () => { throw new Error('bad secretpassword'); } });
    assert.equal(failed.status, 502);
    assert.doesNotMatch(JSON.stringify(failed), /secretpassword/);
    const sent = [];
    const out = await handleFeeNotify({ ...args, gmailImpl: async (mail) => sent.push(mail) });
    assert.deepEqual(out.body, { sent: true });
    assert.deepEqual(sent[0].to, ['dad@example.com']);
    assert.equal(sent[0].gmail, gmail);
  });

  it('refuses another student, and receipts from students', async () => {
    const other = '99999999-9999-4999-8999-999999999999';
    const db = fakeDb({ caller: { id: other, role: 'student', active: true }, claim: baseClaim(), emails: ['dad@example.com'], student });
    const out = await handleFeeNotify({ body: { kind: 'claim', id: CLAIM_ID }, db, user: { id: other }, config, fetchImpl: async () => assert.fail('no send') });
    assert.equal(out.status, 403);
    const r = await handleFeeNotify({ body: { kind: 'receipt', id: CLAIM_ID }, db, user: { id: other }, config, fetchImpl: async () => assert.fail('no send') });
    assert.equal(r.status, 403);
    assert.equal((await handleFeeNotify({ body: { kind: 'x', id: CLAIM_ID }, db, user: { id: other }, config })).status, 400);
  });

  it('no email when the key or addresses are missing; provider errors hide the key', async () => {
    const caller = { id: STUDENT_ID, role: 'student', active: true };
    let db = fakeDb({ caller, claim: baseClaim(), emails: ['dad@example.com'], student });
    assert.equal((await handleFeeNotify({ body: { kind: 'claim', id: CLAIM_ID }, db, user: caller, config: null })).body.reason, 'email_not_configured');
    db = fakeDb({ caller, claim: baseClaim(), emails: [], student });
    assert.equal((await handleFeeNotify({ body: { kind: 'claim', id: CLAIM_ID }, db, user: caller, config })).body.reason, 'no_recipients');
    const claim = baseClaim();
    db = fakeDb({ caller, claim, emails: ['dad@example.com'], student });
    const out = await handleFeeNotify({ body: { kind: 'claim', id: CLAIM_ID }, db, user: caller, config, fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ name: 'validation_error' }) }) });
    assert.equal(out.status, 502);
    assert.doesNotMatch(JSON.stringify(out), /re_test_key/);
    assert.equal(claim.notified_at, null, 'send claim is released so it can be retried');
  });

  it('receipt goes only to a real student email after approval', async () => {
    const owner = { id: '11111111-1111-4111-8111-111111111111', role: 'owner', active: true };
    const claim = { ...baseClaim(), status: 'approved', paid_until: '2027-11-20', receipt_sent_at: null };
    let db = fakeDb({ caller: owner, claim, student, authEmail: 'tz101@trendz.local' });
    assert.equal((await handleFeeNotify({ body: { kind: 'receipt', id: CLAIM_ID }, db, user: owner, config })).body.reason, 'no_student_email');
    const sent = [];
    db = fakeDb({ caller: owner, claim, student, authEmail: 'family@example.com' });
    const out = await handleFeeNotify({ body: { kind: 'receipt', id: CLAIM_ID }, db, user: owner, config, fetchImpl: async (u, o) => (sent.push(JSON.parse(o.body)), { ok: true }) });
    assert.equal(out.body.sent, true);
    assert.deepEqual(sent[0].to, ['family@example.com']);
    assert.match(sent[0].subject, /20 Nov 2027/);
    assert.equal(isDeliverableEmail('a@b.local'), false);
  });
});

// ---------------------------------------------------------------------------
// Migration on PGlite
// ---------------------------------------------------------------------------
const OWNER = '11111111-1111-4111-8111-111111111111';
const DIRECTOR = '22222222-2222-4222-8222-222222222222';
const TEACHER = '33333333-3333-4333-8333-333333333333';
const STU = '44444444-4444-4444-8444-444444444444';
const STU2 = '55555555-5555-4555-8555-555555555555';
const CENTRE = 'eeeeeeee-0000-4000-8000-000000000001';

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
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
    CREATE FUNCTION public.is_network_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'director', 'admin'), false) $$;
    CREATE FUNCTION public.profile_centre(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT centre_id FROM public.profiles WHERE id = p $$;
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE((SELECT state = 'everyone' OR (state = 'owner_only' AND public.is_owner()) FROM public.feature_flags WHERE key = p_key), true) $$;
    INSERT INTO public.centres VALUES ('${CENTRE}', 'North');
    INSERT INTO public.profiles (id, role, full_name, student_code, centre_id) VALUES
      ('${OWNER}', 'owner', 'Olive', NULL, NULL), ('${DIRECTOR}', 'director', 'Dee', NULL, NULL),
      ('${TEACHER}', 'teacher', 'Tara', NULL, '${CENTRE}'), ('${STU}', 'student', 'Sam', 'TZ101', '${CENTRE}'),
      ('${STU2}', 'student', 'Ria', 'TZ102', '${CENTRE}');
  `);
  await db.exec(SQL);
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

describe('56_upi_fees migration', () => {
  let db;
  before(async () => {
    db = await makeDb();
    await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'fees'`);
  });

  it('seeds the switches and applies twice', async () => {
    const rows = (await db.query(`SELECT key, state FROM public.feature_flags WHERE key LIKE 'fee%' ORDER BY key`)).rows;
    assert.deepEqual(rows.map((r) => r.key), ['fee_due_banner', 'fees']);
    await db.exec(SQL);
    assert.equal((await one(db, `SELECT state FROM public.feature_flags WHERE key = 'fees'`)).state, 'everyone', 're-run keeps state');
    assert.equal((await one(db, `SELECT annual_amount FROM public.fee_settings WHERE id = 1`)).annual_amount, 1200);
  });

  it('tables are closed to signed-in users and anon', async () => {
    await assert.rejects(as(db, OWNER, () => db.query(`SELECT * FROM public.fee_notify_emails`)), /permission denied/);
    await assert.rejects(as(db, STU, () => db.query(`SELECT * FROM public.fee_payments`)), /permission denied/);
    await assert.rejects(as(db, STU, () => db.query(`UPDATE public.fee_settings SET annual_amount = 1`)), /permission denied/);
    await db.exec(`SET ROLE anon`);
    try {
      await assert.rejects(db.query(`SELECT public.fee_public_settings()`), /permission denied/);
      await assert.rejects(db.query(`SELECT public.fee_submit_claim('412345678901', CURRENT_DATE)`), /permission denied/);
    } finally {
      await db.exec(`RESET ROLE`);
    }
  });

  it('only the owner saves settings; emails are owner-only', async () => {
    const save = `SELECT public.fee_settings_save($1, $2, $3, $4) r`;
    const args = [TEST_UPI, 'Test Payee', 1200, ['Dad@Example.com', 'dad@example.com']];
    await assert.rejects(as(db, DIRECTOR, () => db.query(save, args)), /owner/i);
    await assert.rejects(as(db, STU, () => db.query(save, args)), /owner/i);
    await assert.rejects(as(db, OWNER, () => db.query(save, ['bad id', 'X', 1200, []])), /UPI/);
    await assert.rejects(as(db, OWNER, () => db.query(save, [TEST_UPI, 'X', 0, []])), /amount|fee/i);
    await as(db, OWNER, () => db.query(save, args));

    const ownerView = (await as(db, OWNER, () => one(db, `SELECT public.fee_settings_get() s`))).s;
    assert.deepEqual(ownerView.notify_emails, ['dad@example.com']);
    assert.equal(ownerView.can_edit, true);
    const dirView = (await as(db, DIRECTOR, () => one(db, `SELECT public.fee_settings_get() s`))).s;
    assert.equal(dirView.can_edit, false);
    assert.ok(!dirView.notify_emails || dirView.notify_emails.length === 0, 'director never sees emails');
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.fee_settings_get()`)), /owner|director/i);

    const pub = await as(db, STU, () => one(db, `SELECT * FROM public.fee_public_settings()`));
    assert.equal(pub.payee_upi, TEST_UPI);
    assert.equal(pub.configured, true);
    assert.ok(!('notify_emails' in pub));

    const audit = await one(db, `SELECT after FROM public.role_audit WHERE action = 'fee_settings_update' ORDER BY id DESC LIMIT 1`);
    assert.doesNotMatch(JSON.stringify(audit), /example\.com/, 'audit has no email addresses');
  });

  it('student claims: UTR format, date, one pending, duplicate UTR', async () => {
    const d = await today(db);
    const submit = `SELECT public.fee_submit_claim($1, $2::date) id`;
    await assert.rejects(as(db, STU, () => db.query(submit, ['12345', d])), /12 digits/);
    await assert.rejects(as(db, STU, () => db.query(submit, ['412345678901', addDays(d, 1)])), /date/);
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.fee_submit_claim('412345678901', $1::date, 'someone-else/x.jpg')`, [d])), /screenshot/);
    await assert.rejects(as(db, TEACHER, () => db.query(submit, ['412345678901', d])), /student/);
    const { id } = await as(db, STU, () => one(db, submit, ['4123 4567 8901', d]));
    assert.ok(id);
    await assert.rejects(as(db, STU, () => db.query(submit, ['412345678902', d])), /already have a payment waiting/);
    await assert.rejects(as(db, STU2, () => db.query(submit, ['412345678901', d])), /already been used/);
    const mine = (await as(db, STU, () => db.query(`SELECT * FROM public.fee_my_claims()`))).rows;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].amount, 1200);
    assert.equal((await as(db, STU2, () => db.query(`SELECT * FROM public.fee_my_claims()`))).rows.length, 0, 'students see only their own');
  });

  it('feature switch off blocks new claims', async () => {
    await db.exec(`UPDATE public.feature_flags SET state = 'off' WHERE key = 'fees'`);
    try {
      await assert.rejects(as(db, STU2, () => db.query(`SELECT public.fee_submit_claim('499999999999', public.fee_today())`)), /switched off/);
    } finally {
      await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'fees'`);
    }
  });

  it('only owner / director list and decide; approve sets paid-until; audited', async () => {
    await assert.rejects(as(db, STU, () => db.query(`SELECT * FROM public.fee_payments_list('pending')`)), /owner or a director/);
    await assert.rejects(as(db, TEACHER, () => db.query(`SELECT * FROM public.fee_overview()`)), /owner or a director/);
    const list = (await as(db, DIRECTOR, () => db.query(`SELECT * FROM public.fee_payments_list('pending')`))).rows;
    assert.equal(list.length, 1);
    assert.equal(list[0].centre_name, 'North');
    const id = list[0].id;
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.fee_decide($1, true)`, [id])), /owner or a director/);
    await assert.rejects(as(db, OWNER, () => db.query(`SELECT public.fee_decide($1, false, ' ')`, [id])), /reason/i);

    await as(db, DIRECTOR, () => db.query(`SELECT public.fee_decide($1, true)`, [id]));
    const row = await one(db, `SELECT paid_on::text, paid_until::text, period_start::text, status FROM public.fee_payments WHERE id = $1`, [id]);
    assert.equal(row.status, 'approved');
    assert.equal(row.paid_until, addOneYear(row.paid_on));
    await assert.rejects(as(db, OWNER, () => db.query(`SELECT public.fee_decide($1, true)`, [id])), /already approved/);

    // Early renewal extends from the current paid-until date.
    const d = await today(db);
    const { id: id2 } = await as(db, STU, () => one(db, `SELECT public.fee_submit_claim('400000000002', $1::date) id`, [d]));
    await as(db, OWNER, () => db.query(`SELECT public.fee_decide($1, true)`, [id2]));
    const r2 = await one(db, `SELECT paid_until::text FROM public.fee_payments WHERE id = $1`, [id2]);
    assert.equal(r2.paid_until, addOneYear(row.paid_until));

    // A rejected UTR may be sent again.
    const { id: id3 } = await as(db, STU2, () => one(db, `SELECT public.fee_submit_claim('400000000003', $1::date) id`, [d]));
    await as(db, OWNER, () => db.query(`SELECT public.fee_decide($1, false, 'UTR not found')`, [id3]));
    const ov = (await as(db, OWNER, () => db.query(`SELECT * FROM public.fee_overview()`))).rows;
    const ria = ov.find((r) => r.student_code === 'TZ102');
    assert.equal(ria.last_status, 'rejected');
    assert.equal(ria.last_reject_reason, 'UTR not found');
    assert.ok(await as(db, STU2, () => one(db, `SELECT public.fee_submit_claim('400000000003', $1::date) id`, [d])));

    const audit = (await db.query(`SELECT action, actor_id, target_id FROM public.role_audit WHERE action IN ('fee_approve', 'fee_reject') ORDER BY id`)).rows;
    assert.deepEqual(audit.map((a) => a.action), ['fee_approve', 'fee_approve', 'fee_reject']);
    assert.equal(audit[0].actor_id, DIRECTOR);
    assert.equal(audit[0].target_id, STU);
    const log = (await as(db, DIRECTOR, () => db.query(`SELECT * FROM public.fee_audit_recent(10)`))).rows;
    assert.ok(log.length >= 3);
    await assert.rejects(as(db, STU, () => db.query(`SELECT * FROM public.fee_audit_recent(10)`)), /owner or a director/);
  });
});
