/**
 * Trendz Tracker - UPI fee emails (api/_feeEmail.js)
 *
 * Served at POST /api/fee-notify (vercel.json rewrites it to /api/weekly-report?fees=1,
 * so no extra serverless function is needed).
 *
 *   { kind: 'claim', id }    the student who sent the claim (or an owner / director) asks
 *                            for the owner's notification addresses to be emailed. Sent
 *                            once per claim (notified_at is set atomically first).
 *   { kind: 'receipt', id }  an owner / director asks for a receipt to the student, after
 *                            approving, when the student's login email is a real address.
 *
 * The email never contains an approve link: approving happens signed in on Fee payments.
 * Uses Gmail when it is set up (api/_gmail.js), else Resend (RESEND_API_KEY); the weekly
 * report does the same. With Resend the sender is FEE_FROM_EMAIL, else REPORT_FROM_EMAIL,
 * else Resend's test sender.
 * Never logs or returns keys, addresses or student details.
 */

import { escapeHtml } from './_reportEmail.js';
import { getGmailConfig, sendViaGmail } from './_gmail.js';

const RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Trendz Tracker <onboarding@resend.dev>';
const DEFAULT_SITE = 'https://trendz-tracker.vercel.app';
const PLACEHOLDER = /^(your[-_]|<|changeme|todo|xxx)/i;

/** { gmail } or { apiKey }, with from and siteUrl; null when no email service is set up. */
export function getFeeEmailConfig(env = process.env) {
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  const gmail = getGmailConfig(env);
  if (!gmail && (!apiKey || PLACEHOLDER.test(apiKey))) return null;
  const from = gmail?.from || [env.FEE_FROM_EMAIL, env.REPORT_FROM_EMAIL].map((v) => String(v || '').trim()).find((v) => v && !PLACEHOLDER.test(v)) || DEFAULT_FROM;
  let siteUrl = String(env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(siteUrl)) siteUrl = DEFAULT_SITE;
  return gmail ? { gmail, from, siteUrl } : { apiKey, from, siteUrl };
}

function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return String(iso || '—');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
}
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

/** Email to the owner's notification addresses about a new claim. */
export function buildClaimEmail({ student, centre, claim, siteUrl }) {
  const link = `${siteUrl}/pages/fee-payments.html`;
  const name = student?.full_name || 'A student';
  const code = student?.student_code || '';
  const rows = [
    ['Student', `${name}${code ? ` (${code})` : ''}`],
    ['Centre', centre?.name || '—'],
    ['Amount', rupees(claim.amount)],
    ['UTR / UPI ref', claim.utr],
    ['Paid on', formatDate(claim.paid_on)],
    ['Screenshot', claim.screenshot_path ? 'Attached in the app' : 'None'],
  ];
  const subject = `Fee payment to check: ${name}${code ? ` (${code})` : ''} · ${rupees(claim.amount)}`;
  const text = [
    'A family says they have paid the Trendz fee by UPI.',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Check the UTR in your bank or UPI app, then approve or reject it after signing in:',
    link,
  ].join('\n');
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:520px">
  <h2 style="font-size:18px;margin:0 0 12px">Fee payment to check</h2>
  <p style="margin:0 0 12px">A family says they have paid the Trendz fee by UPI.</p>
  <table style="border-collapse:collapse;font-size:14px;margin-bottom:16px">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#475569">${escapeHtml(k)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(v)}</td></tr>`)
    .join('')}</table>
  <p style="margin:0 0 16px">Check the UTR in your bank or UPI app, then sign in to approve or reject it.</p>
  <a href="${escapeHtml(link)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Open Fee payments</a>
</div>`;
  return { subject, text, html };
}

/** Receipt to the student after approval. */
export function buildReceiptEmail({ student, claim }) {
  const name = student?.full_name || 'Student';
  const subject = `Trendz fee received · paid until ${formatDate(claim.paid_until)}`;
  const text = [
    `Hello ${name},`,
    '',
    `We have received your Trendz fee of ${rupees(claim.amount)} (UTR ${claim.utr}, paid ${formatDate(claim.paid_on)}).`,
    `Your fee is paid until ${formatDate(claim.paid_until)}.`,
    '',
    'Thank you!',
  ].join('\n');
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:520px">
  <p>Hello ${escapeHtml(name)},</p>
  <p>We have received your Trendz fee of <b>${escapeHtml(rupees(claim.amount))}</b> (UTR ${escapeHtml(claim.utr)}, paid ${escapeHtml(formatDate(claim.paid_on))}).</p>
  <p>Your fee is paid until <b>${escapeHtml(formatDate(claim.paid_until))}</b>.</p>
  <p>Thank you!</p></div>`;
  return { subject, text, html };
}

/** A login email that can receive mail (student logins are usually code@trendz.local). */
export function isDeliverableEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) && !/\.(local|test|invalid|example)$/.test(e);
}

export async function sendViaResend({ apiKey, from, to, subject, html, text }, fetchImpl = fetch) {
  const res = await fetchImpl(RESEND_API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html, text }),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j?.name) detail += ` ${String(j.name).slice(0, 60)}`;
    } catch {
      /* ignore */
    }
    throw new Error(`Email provider error (${detail})`);
  }
  return true;
}

function sendMail(config, mail, { fetchImpl, gmailImpl }) {
  if (config.gmail) return gmailImpl({ gmail: config.gmail, ...mail });
  return sendViaResend({ apiKey: config.apiKey, from: config.from, ...mail }, fetchImpl);
}

/** Error text for the caller, without the key or password. */
function safeError(err, config) {
  const secret = config.gmail?.pass || config.apiKey;
  return String(err.message || 'Email failed.').replaceAll(secret, '[hidden]');
}

function bad(status, error) {
  return { status, body: { sent: false, error } };
}

/**
 * Handles one /api/fee-notify request. deps: { db (service-role client), user (verified
 * auth user), config, fetchImpl, gmailImpl }. Returns { status, body }. Exported for tests.
 */
export async function handleFeeNotify({ body, db, user, config, fetchImpl = fetch, gmailImpl = sendViaGmail }) {
  const kind = body?.kind;
  const id = String(body?.id || '');
  if (!['claim', 'receipt'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) return bad(400, 'Bad request.');

  const { data: caller } = await db.from('profiles').select('id, role, active, deleted_at').eq('id', user.id).maybeSingle();
  if (!caller || !caller.active || caller.deleted_at) return bad(403, 'Forbidden.');
  const isNetwork = ['owner', 'director', 'admin'].includes(caller.role);

  const { data: claim } = await db.from('fee_payments')
    .select('id, student_id, amount, utr, paid_on, screenshot_path, status, paid_until, notified_at, receipt_sent_at')
    .eq('id', id).maybeSingle();
  if (!claim) return bad(404, 'Not found.');

  if (kind === 'claim') {
    if (!(claim.student_id === caller.id || isNetwork)) return bad(403, 'Forbidden.');
    if (claim.status !== 'pending') return { status: 200, body: { sent: false, reason: 'not_pending' } };
    if (!config) return { status: 200, body: { sent: false, reason: 'email_not_configured' } };
    const { data: rec } = await db.from('fee_notify_emails').select('emails').eq('id', 1).maybeSingle();
    const to = (rec?.emails || []).filter(isDeliverableEmail);
    if (!to.length) return { status: 200, body: { sent: false, reason: 'no_recipients' } };
    // Claim the send first so a double click or replay cannot email twice.
    const { data: marked } = await db.from('fee_payments').update({ notified_at: new Date().toISOString() })
      .eq('id', id).is('notified_at', null).select('id');
    if (!marked?.length) return { status: 200, body: { sent: false, reason: 'already_sent' } };
    const { data: student } = await db.from('profiles').select('full_name, student_code, centre_id').eq('id', claim.student_id).maybeSingle();
    let centre = null;
    if (student?.centre_id) ({ data: centre } = await db.from('centres').select('name').eq('id', student.centre_id).maybeSingle());
    const mail = buildClaimEmail({ student, centre, claim, siteUrl: config.siteUrl });
    try {
      await sendMail(config, { to, ...mail }, { fetchImpl, gmailImpl });
    } catch (err) {
      await db.from('fee_payments').update({ notified_at: null }).eq('id', id);
      return { status: 502, body: { sent: false, error: safeError(err, config) } };
    }
    return { status: 200, body: { sent: true } };
  }

  // receipt
  if (!isNetwork) return bad(403, 'Forbidden.');
  if (claim.status !== 'approved') return { status: 200, body: { sent: false, reason: 'not_approved' } };
  if (!config) return { status: 200, body: { sent: false, reason: 'email_not_configured' } };
  const { data: authUser } = await db.auth.admin.getUserById(claim.student_id);
  const email = authUser?.user?.email;
  if (!isDeliverableEmail(email)) return { status: 200, body: { sent: false, reason: 'no_student_email' } };
  const { data: marked } = await db.from('fee_payments').update({ receipt_sent_at: new Date().toISOString() })
    .eq('id', id).is('receipt_sent_at', null).select('id');
  if (!marked?.length) return { status: 200, body: { sent: false, reason: 'already_sent' } };
  const { data: student } = await db.from('profiles').select('full_name').eq('id', claim.student_id).maybeSingle();
  try {
    await sendMail(config, { to: [email], ...buildReceiptEmail({ student, claim }) }, { fetchImpl, gmailImpl });
  } catch (err) {
    await db.from('fee_payments').update({ receipt_sent_at: null }).eq('id', id);
    return { status: 502, body: { sent: false, error: safeError(err, config) } };
  }
  return { status: 200, body: { sent: true } };
}
