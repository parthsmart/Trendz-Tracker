/**
 * Trendz Tracker - UPI fees: data calls for the Fees, Fee payments and Fee settings pages (js/feesData.js)
 *
 * Every call goes through the SECURITY DEFINER RPCs of migration NN_upi_fees.sql, which
 * check the caller's role. In local demo mode (no Supabase) a small localStorage store
 * stands in so the pages can be tried without a database.
 */

import { isSupabaseConfigured } from './config.js';
import { getSupabase } from './supabaseClient.js';
import { DemoDB } from './demoDb.js';
import {
  DEFAULT_ANNUAL_FEE,
  addDays,
  addOneYear,
  isValidUpiId,
  istToday,
  nextPaidUntil,
  validateNotifyEmails,
  validatePaidOn,
  validateUtr,
} from '../shared/fees.js';

export const FEE_PROOF_BUCKET = 'fee-proofs';
export const PROOF_MAX_BYTES = 8 * 1024 * 1024; // before shrinking
const PROOF_MAX_SIDE = 1400;
const DEMO_KEY = 'tt:demo-fees';

// ---------------------------------------------------------------------------
// Demo store (local only)
// ---------------------------------------------------------------------------
function demoRead() {
  try {
    const raw = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null');
    if (raw && raw.settings) return raw;
  } catch {
    /* fall through */
  }
  return { settings: { payee_upi: null, payee_name: null, annual_amount: DEFAULT_ANNUAL_FEE, period: 'yearly' }, emails: [], payments: [], audit: [] };
}
function demoWrite(s) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(s));
  } catch {
    /* demo only */
  }
}
function demoUid() {
  return DemoDB.getDemoAuth?.()?.id || null;
}
function demoRole() {
  const p = DemoDB.getDemoAuth?.() || {};
  return p.network_role || p.role || null;
}
const demoIsOwner = () => ['owner', 'admin'].includes(demoRole());
const demoIsNetwork = () => ['owner', 'admin', 'director'].includes(demoRole());
const demoIsFeeStaff = () => demoIsNetwork() || ['centre_head', 'vice_centre_head'].includes(demoRole());

function denied(msg) {
  return new Error(msg);
}

async function rpc(name, args) {
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The school server is not connected.');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message || 'Something went wrong. Please try again.');
  return data;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
/** { payee_upi, payee_name, annual_amount, period, configured } for payers. */
export async function loadPublicSettings() {
  if (!isSupabaseConfigured()) {
    const s = demoRead().settings;
    return { ...s, configured: Boolean(s.payee_upi && s.payee_name) };
  }
  const rows = await rpc('fee_public_settings');
  const r = Array.isArray(rows) ? rows[0] : rows;
  return r || { payee_upi: null, payee_name: null, annual_amount: DEFAULT_ANNUAL_FEE, period: 'yearly', configured: false };
}

/** Owner / director view of the settings; notify_emails only for the owner. */
export async function loadFeeSettings() {
  if (!isSupabaseConfigured()) {
    if (!demoIsNetwork()) throw denied('Only the owner or a director can open fee settings.');
    const s = demoRead();
    return { ...s.settings, can_edit: demoIsOwner(), notify_emails: demoIsOwner() ? s.emails : null };
  }
  return rpc('fee_settings_get');
}

export async function saveFeeSettings({ payeeUpi, payeeName, annualAmount, notifyEmails }) {
  const upi = String(payeeUpi || '').trim();
  if (upi && !isValidUpiId(upi)) throw new Error('That does not look like a UPI ID (it should look like name@bank).');
  const amount = Number(annualAmount);
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) throw new Error('Enter a yearly fee between 1 and 10,00,000 rupees.');
  const mail = validateNotifyEmails(notifyEmails);
  if (!mail.ok) throw new Error(mail.error);
  if (!isSupabaseConfigured()) {
    if (!demoIsOwner()) throw denied('Only the owner can change fee settings.');
    const s = demoRead();
    s.settings = { ...s.settings, payee_upi: upi || null, payee_name: String(payeeName || '').trim() || null, annual_amount: amount };
    s.emails = mail.emails;
    s.audit.unshift({ at: new Date().toISOString(), actor_name: 'You', action: 'fee_settings_update', after: { annual_amount: amount } });
    demoWrite(s);
    return loadFeeSettings();
  }
  return rpc('fee_settings_save', {
    p_payee_upi: upi || null,
    p_payee_name: String(payeeName || '').trim() || null,
    p_annual_amount: amount,
    p_notify_emails: mail.emails,
  });
}

// ---------------------------------------------------------------------------
// Student side
// ---------------------------------------------------------------------------
export async function loadMyClaims() {
  if (!isSupabaseConfigured()) {
    const uid = demoUid();
    return demoRead().payments.filter((p) => p.student_id === uid).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  const rows = await rpc('fee_my_claims');
  return Array.isArray(rows) ? rows : [];
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('We could not read that screenshot. Please try another one.'));
    };
    img.src = url;
  });
}

/** Shrinks a screenshot to a JPEG of at most PROOF_MAX_SIDE px on the long side. */
export async function shrinkProof(file) {
  const img = await loadImage(file);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, PROOF_MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  if (!blob) throw new Error('We could not prepare that screenshot. Please try another one.');
  return blob;
}

function randomName() {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Returns a problem message for a picked file, or ''. */
export function validateProofFile(file) {
  if (!file) return '';
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || '')) return 'Attach a photo or screenshot (JPG, PNG or WebP).';
  if (file.size > PROOF_MAX_BYTES) return 'That screenshot is too big (8 MB at most).';
  return '';
}

async function uploadProof(file, uid) {
  const supabase = await getSupabase();
  if (!supabase?.storage) throw new Error('Screenshots need a connection to the school server.');
  const blob = await shrinkProof(file);
  const path = `${uid}/${randomName()}.jpg`;
  const { error } = await supabase.storage.from(FEE_PROOF_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('The screenshot could not be uploaded. Try again, or send the form without it.');
  return path;
}

/**
 * Saves an "I've paid" claim. Returns { id, notified }.
 * notified is false when the email could not be sent (the claim is still saved).
 */
export async function submitClaim({ utr, paidOn, file, userId }) {
  const u = validateUtr(utr);
  if (!u.ok) throw new Error(u.error);
  const d = validatePaidOn(paidOn);
  if (!d.ok) throw new Error(d.error);
  const problem = validateProofFile(file);
  if (problem) throw new Error(problem);

  if (!isSupabaseConfigured()) {
    const s = demoRead();
    const uid = demoUid();
    if (demoRole() !== 'student') throw denied('Only a signed-in student can report a fee payment.');
    if (s.payments.some((p) => p.student_id === uid && p.status === 'pending')) throw new Error('You already have a payment waiting to be checked.');
    if (s.payments.some((p) => p.utr === u.utr && p.status !== 'rejected')) throw new Error('This UTR has already been used for a fee payment.');
    const id = `fee-${randomName()}`;
    s.payments.push({ id, student_id: uid, amount: s.settings.annual_amount, utr: u.utr, paid_on: paidOn, screenshot_path: null, status: 'pending', reject_reason: null, period_start: null, paid_until: null, created_at: new Date().toISOString() });
    demoWrite(s);
    return { id, notified: false };
  }

  const path = file ? await uploadProof(file, userId) : null;
  const id = await rpc('fee_submit_claim', { p_utr: u.utr, p_paid_on: paidOn, p_screenshot_path: path });
  const notified = await sendFeeEmail({ kind: 'claim', id }).catch(() => false);
  return { id, notified };
}

/** Asks the server to email about a claim or a decision. Resolves true when sent. */
export async function sendFeeEmail({ kind, id }) {
  if (!isSupabaseConfigured()) return false;
  const supabase = await getSupabase();
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session?.access_token) return false;
  const res = await fetch('/api/fee-notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ kind, id }),
  });
  const json = await res.json().catch(() => null);
  return Boolean(res.ok && json?.sent);
}

// ---------------------------------------------------------------------------
// Owner / director side
// ---------------------------------------------------------------------------
function demoStudentsById() {
  const map = new Map();
  for (const s of DemoDB.getStudents?.() || []) map.set(s.id, s);
  return map;
}

export async function listFeePayments(status = 'pending') {
  if (!isSupabaseConfigured()) {
    if (!demoIsFeeStaff()) throw denied('Only the owner or a director can see fee payments.');
    const students = demoStudentsById();
    return demoRead().payments
      .filter((p) => status === 'all' || p.status === status)
      .map((p) => ({ ...p, student_name: students.get(p.student_id)?.full_name || 'Student', student_code: students.get(p.student_id)?.student_code || '', centre_name: 'Demo centre' }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  const rows = await rpc('fee_payments_list', { p_status: status });
  return Array.isArray(rows) ? rows : [];
}

export async function loadFeeOverview() {
  if (!isSupabaseConfigured()) {
    if (!demoIsFeeStaff()) throw denied('Only the owner or a director can see fee payments.');
    const pays = demoRead().payments;
    return (DemoDB.getStudents?.() || []).filter((s) => s.active !== false).map((s) => {
      const mine = pays.filter((p) => p.student_id === s.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
      const until = mine.filter((p) => p.status === 'approved').map((p) => p.paid_until).sort().pop() || null;
      return {
        student_id: s.id, student_name: s.full_name, student_code: s.student_code, level: s.level, centre_name: 'Demo centre',
        paid_until: until, pending_id: mine.find((p) => p.status === 'pending')?.id || null,
        last_status: mine[0]?.status || null, last_reject_reason: mine[0]?.reject_reason || null,
      };
    });
  }
  const rows = await rpc('fee_overview');
  return Array.isArray(rows) ? rows : [];
}

/** Approve (reason ignored) or reject (reason required). Returns the decided row. */
export async function decideFeePayment(id, approve, reason = '') {
  const why = String(reason || '').trim();
  if (!approve && !why) throw new Error('Please give a reason so the family knows what to fix.');
  if (!isSupabaseConfigured()) {
    if (!demoIsNetwork()) throw denied('Only the owner or a director can approve fee payments.');
    const s = demoRead();
    const p = s.payments.find((x) => x.id === id);
    if (!p) throw new Error('That payment was not found.');
    if (p.status !== 'pending') throw new Error(`That payment was already ${p.status}.`);
    if (approve) {
      const prev = s.payments.filter((x) => x.student_id === p.student_id && x.status === 'approved').map((x) => x.paid_until).sort().pop() || null;
      const next = nextPaidUntil(p.paid_on, prev);
      Object.assign(p, { status: 'approved', period_start: next.periodStart, paid_until: next.paidUntil, reject_reason: null });
    } else {
      Object.assign(p, { status: 'rejected', reject_reason: why.slice(0, 300) });
    }
    p.decided_at = new Date().toISOString();
    s.audit.unshift({ at: p.decided_at, actor_name: 'You', action: approve ? 'fee_approve' : 'fee_reject', student_name: demoStudentsById().get(p.student_id)?.full_name, after: { paid_until: p.paid_until, reason: p.reject_reason } });
    demoWrite(s);
    return p;
  }
  const row = await rpc('fee_decide', { p_id: id, p_approve: Boolean(approve), p_reason: why || null });
  if (approve) sendFeeEmail({ kind: 'receipt', id }).catch(() => {});
  return row;
}

/**
 * Records a fee paid in cash (migration 66: fee_record_cash). Saved as approved straight away.
 * Returns { id, status, method, period_start, paid_until }.
 */
export async function recordCashFee({ studentId, amount, paidOn, receiptNo = '' }) {
  const amt = Number(amount);
  if (!Number.isInteger(amt) || amt < 1 || amt > 1000000) throw new Error('Enter an amount between 1 and 10,00,000 rupees.');
  const day = String(paidOn || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > istToday() || day < addDays(istToday(), -400)) {
    throw new Error('Enter the day the cash was paid (not in the future, at most about a year ago).');
  }
  const receipt = String(receiptNo || '').trim();
  if (receipt.length > 40) throw new Error('The receipt number is too long (40 characters at most).');
  if (!isSupabaseConfigured()) {
    if (!demoIsFeeStaff()) throw denied('Only the owner, a director or a centre head can record fees.');
    const s = demoRead();
    if (s.payments.some((p) => p.student_id === studentId && p.status === 'pending')) {
      throw new Error('This student has a UPI payment waiting for a check. It must be approved or rejected first.');
    }
    const prev = s.payments.filter((x) => x.student_id === studentId && x.status === 'approved').map((x) => x.paid_until).sort().pop() || null;
    const next = nextPaidUntil(paidOn, prev);
    const row = { id: `fee-${randomName()}`, student_id: studentId, amount: amt, utr: null, method: 'cash', receipt_no: receipt || null,
      paid_on: paidOn, screenshot_path: null, status: 'approved', reject_reason: null, period_start: next.periodStart,
      paid_until: next.paidUntil, created_at: new Date().toISOString(), decided_at: new Date().toISOString() };
    s.payments.push(row);
    s.audit.unshift({ at: row.created_at, actor_name: 'You', action: 'fee_cash', student_name: demoStudentsById().get(studentId)?.full_name, after: { paid_until: row.paid_until } });
    demoWrite(s);
    return row;
  }
  return rpc('fee_record_cash', { p_student: studentId, p_amount: amt, p_paid_on: paidOn, p_receipt_no: receipt || null });
}

export async function loadFeeAudit(limit = 30) {
  if (!isSupabaseConfigured()) return demoRead().audit.slice(0, limit);
  const rows = await rpc('fee_audit_recent', { p_limit: limit });
  return Array.isArray(rows) ? rows : [];
}

/** Short-lived link to a screenshot (owner / director, or the student's own). */
export async function proofUrl(path) {
  if (!path || !isSupabaseConfigured()) return null;
  const supabase = await getSupabase();
  const { data, error } = await supabase.storage.from(FEE_PROOF_BUCKET).createSignedUrl(path, 600);
  if (error) return null;
  return data?.signedUrl || null;
}

/** Fills the demo store with a pending and an approved claim (local demo only). */
export function seedDemoFees() {
  if (isSupabaseConfigured()) return;
  const s = demoRead();
  if (s.payments.length) return;
  const students = DemoDB.getStudents?.() || [];
  const today = istToday();
  if (students[1]) s.payments.push({ id: 'fee-demo-1', student_id: students[1].id, amount: s.settings.annual_amount, utr: '412345678901', paid_on: today, screenshot_path: null, status: 'pending', reject_reason: null, period_start: null, paid_until: null, created_at: new Date().toISOString() });
  if (students[2]) s.payments.push({ id: 'fee-demo-2', student_id: students[2].id, amount: s.settings.annual_amount, utr: '412345678902', paid_on: '2026-06-01', screenshot_path: null, status: 'approved', reject_reason: null, period_start: '2026-06-01', paid_until: addOneYear('2026-06-01'), created_at: '2026-06-01T10:00:00.000Z' });
  demoWrite(s);
}
