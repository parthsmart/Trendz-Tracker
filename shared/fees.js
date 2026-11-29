/**
 * Trendz Tracker - UPI fees: pure helpers shared by the pages, the API and tests (shared/fees.js)
 *
 * No DOM, no network. The database (migration NN_upi_fees.sql) is the real gate; these
 * helpers give the same answers in the browser so forms can explain problems early.
 */

export const DEFAULT_ANNUAL_FEE = 1200;
export const UTR_PATTERN = /^[0-9]{12}$/;
export const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;
export const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
export const MAX_NOTIFY_EMAILS = 5;
export const CLAIM_MAX_AGE_DAYS = 120;
export const FEE_STATUS_LABELS = Object.freeze({
  due: 'Due',
  pending: 'Pending check',
  paid: 'Paid',
  rejected: 'Rejected',
});

/** Removes spaces and dashes people copy from bank apps. */
export function normalizeUtr(raw) {
  return String(raw ?? '').replace(/[\s-]/g, '');
}

/** { ok, utr, error } for a typed UTR / UPI reference number. */
export function validateUtr(raw) {
  const utr = normalizeUtr(raw);
  if (!utr) return { ok: false, utr, error: 'Enter the 12-digit UTR / UPI reference number.' };
  if (!/^[0-9]+$/.test(utr)) return { ok: false, utr, error: 'The UTR has numbers only (no letters).' };
  if (!UTR_PATTERN.test(utr)) return { ok: false, utr, error: `The UTR must be exactly 12 digits (you typed ${utr.length}).` };
  return { ok: true, utr, error: '' };
}

export function isValidUpiId(raw) {
  return UPI_ID_PATTERN.test(String(raw ?? '').trim());
}

/** Lower-cases, trims, removes blanks and repeats. */
export function normalizeEmails(list) {
  const raw = Array.isArray(list) ? list : String(list ?? '').split(/[\s,;]+/);
  return [...new Set(raw.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))].sort();
}

/** { ok, emails, error } for the owner's notification email list. */
export function validateNotifyEmails(list) {
  const emails = normalizeEmails(list);
  const bad = emails.find((e) => !EMAIL_PATTERN.test(e) || e.length > 254);
  if (bad) return { ok: false, emails, error: 'One of the notification emails is not a valid address.' };
  if (emails.length > MAX_NOTIFY_EMAILS) return { ok: false, emails, error: `Add at most ${MAX_NOTIFY_EMAILS} notification emails.` };
  return { ok: true, emails, error: '' };
}

// Encodes a UPI query value. '@' stays readable because some UPI apps refuse '%40'
// inside pa; everything else that is not plain is percent-encoded.
function upiEncode(value) {
  return encodeURIComponent(String(value)).replace(/%40/g, '@');
}

/**
 * upi://pay link for a fee: opens GPay / PhonePe / Paytm on phones and is the text of
 * the QR code. Throws when the payee is not set up.
 */
export function buildUpiLink({ payeeUpi, payeeName, amount, studentCode }) {
  const pa = String(payeeUpi ?? '').trim();
  if (!isValidUpiId(pa)) throw new Error('The fee UPI ID has not been set up yet.');
  const pn = String(payeeName ?? '').trim().replace(/\s+/g, ' ');
  if (!pn) throw new Error('The fee payee name has not been set up yet.');
  const am = Number(amount);
  if (!Number.isFinite(am) || am <= 0) throw new Error('The fee amount has not been set up yet.');
  const code = String(studentCode ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '');
  const tn = code ? `Trendz fee ${code}` : 'Trendz fee';
  return `upi://pay?pa=${upiEncode(pa)}&pn=${upiEncode(pn)}&am=${am.toFixed(2)}&cu=INR&tn=${upiEncode(tn)}`;
}

function parseDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

const pad = (n) => String(n).padStart(2, '0');

/** YYYY-MM-DD one year on, clamped to the month end (2028-02-29 -> 2029-02-28), like Postgres. */
export function addOneYear(iso) {
  const p = parseDate(iso);
  if (!p) throw new Error('Expected a YYYY-MM-DD date.');
  const y = p.y + 1;
  const last = new Date(Date.UTC(y, p.m, 0)).getUTCDate();
  return `${y}-${pad(p.m)}-${pad(Math.min(p.d, last))}`;
}

/**
 * Paid-until date after approving a claim: one year from the payment date, or from
 * the current paid-until date when the student renews early. Mirrors fee_decide().
 */
export function nextPaidUntil(paidOn, currentPaidUntil = null) {
  const start = currentPaidUntil && currentPaidUntil > paidOn ? currentPaidUntil : paidOn;
  return { periodStart: start, paidUntil: addOneYear(start) };
}

/** Today's date in India as YYYY-MM-DD. */
export function istToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(iso, days) {
  const p = parseDate(iso);
  if (!p) return iso;
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return d.toISOString().slice(0, 10);
}

/** { ok, error } for the "date you paid" field. */
export function validatePaidOn(iso, today = istToday()) {
  if (!parseDate(iso)) return { ok: false, error: 'Choose the date you paid.' };
  if (iso > today) return { ok: false, error: 'The payment date cannot be in the future.' };
  if (iso < addDays(today, -CLAIM_MAX_AGE_DAYS)) return { ok: false, error: `Use a payment from the last ${CLAIM_MAX_AGE_DAYS} days.` };
  return { ok: true, error: '' };
}

/**
 * Fee status of one student.
 * input: { paidUntil, pending, lastStatus, lastRejectReason } (an overview row, or
 * built from the student's own claims with statusFromClaims()).
 * Returns { key: 'paid' | 'pending' | 'rejected' | 'due', paidUntil, renewalPending, reason }.
 */
export function feeStatus({ paidUntil = null, pending = false, lastStatus = null, lastRejectReason = null } = {}, today = istToday()) {
  if (paidUntil && paidUntil >= today) {
    return { key: 'paid', paidUntil, renewalPending: Boolean(pending), reason: '' };
  }
  if (pending) return { key: 'pending', paidUntil, renewalPending: false, reason: '' };
  if (lastStatus === 'rejected') return { key: 'rejected', paidUntil, renewalPending: false, reason: lastRejectReason || '' };
  return { key: 'due', paidUntil, renewalPending: false, reason: '' };
}

/** Same facts from a list of claims (newest first or any order). */
export function statusFromClaims(claims, today = istToday()) {
  const list = [...(claims || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const approved = list.filter((c) => c.status === 'approved' && c.paid_until).map((c) => c.paid_until).sort();
  const last = list[0] || null;
  return feeStatus({
    paidUntil: approved.length ? approved[approved.length - 1] : null,
    pending: list.some((c) => c.status === 'pending'),
    lastStatus: last?.status || null,
    lastRejectReason: last?.reject_reason || null,
  }, today);
}

/** "12 Oct 2026" for a YYYY-MM-DD date. */
export function formatFeeDate(iso) {
  const p = parseDate(iso);
  if (!p) return iso ? String(iso) : '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${p.d} ${months[p.m - 1]} ${p.y}`;
}

/** "₹1,200" in Indian grouping. */
export function formatRupees(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** Short label for a status object from feeStatus(). */
export function feeStatusLabel(st) {
  if (!st) return '';
  if (st.key === 'paid') return `Paid until ${formatFeeDate(st.paidUntil)}`;
  if (st.key === 'rejected') return st.reason ? `Rejected: ${st.reason}` : 'Rejected';
  return FEE_STATUS_LABELS[st.key] || st.key;
}
