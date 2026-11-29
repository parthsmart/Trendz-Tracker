/**
 * Trendz Tracker - student / parent "Fees" page (js/feesPage.js)
 *
 * Shows the fee status (Due, Pending check, Paid until, Rejected), the UPI QR code and a
 * "Pay with UPI app" link built in the browser, and the "I've paid" form (12-digit UTR,
 * payment date, optional screenshot). The centre confirms each payment by hand; practice
 * is never locked because of fees.
 */

import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { loadMyClaims, loadPublicSettings, submitClaim, validateProofFile } from './feesData.js';
import { qrSvg } from './feesQr.js';
import {
  buildUpiLink,
  feeStatusLabel,
  formatFeeDate,
  formatRupees,
  istToday,
  addDays,
  statusFromClaims,
  validatePaidOn,
  validateUtr,
  CLAIM_MAX_AGE_DAYS,
} from '../shared/fees.js';
import { isOwnerProfile } from '../shared/featureFlags.js';
import { esc, FEE_STYLE } from './feesUi.js';

const state = { profile: null, settings: null, claims: [], busy: false };

/** Status chip markup for a status object from feeStatus(). Exported for tests. */
export function statusChipHtml(st) {
  return `<span class="fee-chip fee-chip-${esc(st.key)}">${esc(feeStatusLabel(st))}</span>`;
}

function statusCardHtml(st, amount) {
  let line = '';
  if (st.key === 'paid') line = st.renewalPending ? 'Thank you! Your renewal payment is waiting for the centre to check it.' : 'Thank you! Your fee is paid.';
  else if (st.key === 'pending') line = 'We have your payment details. Your payment is confirmed after the centre checks it.';
  else if (st.key === 'rejected') line = 'The centre could not confirm your last payment. Please check the reason, then pay or send the details again.';
  else line = 'The yearly fee is due. You can still practise as normal.';
  return `<section class="card fee-card" aria-labelledby="fee-status-h">
    <div class="card-body">
      <div class="fee-status">
        <div><h2 id="fee-status-h" style="margin:0 0 4px;font-size:var(--text-base)">Fee status</h2>${statusChipHtml(st)}</div>
        <div style="text-align:right"><div class="fee-amount">${esc(formatRupees(amount))}</div><div class="fee-note">per year</div></div>
      </div>
      <p class="fee-note" style="margin-top:10px">${esc(line)}</p>
    </div></section>`;
}

function payCardHtml(settings, link) {
  return `<section class="card fee-card" aria-labelledby="fee-pay-h">
    <div class="card-header"><h2 id="fee-pay-h" class="card-title" style="font-size:var(--text-base)">1. Pay with UPI</h2></div>
    <div class="card-body fee-pay">
      <div class="fee-qr">${qrSvg(link)}</div>
      <div class="fee-payee">
        <div><div class="fee-note">Pay to</div><b>${esc(settings.payee_name)}</b></div>
        <div class="fee-upi"><span id="fee-upi-id">${esc(settings.payee_upi)}</span>
          <button type="button" class="btn btn-outline btn-sm" id="fee-copy-upi">Copy UPI ID</button></div>
        <div><div class="fee-note">Amount</div><b>${esc(formatRupees(settings.annual_amount))}</b></div>
        <a class="btn btn-primary fee-btn-pay" id="fee-pay-link" href="${esc(link)}" rel="noopener">📲 Pay with UPI app</a>
        <p class="fee-note">On a phone, the button opens Google Pay, PhonePe, Paytm or your bank app. On a computer, scan the QR code with your phone. If an app refuses the button, scan the QR or pay the UPI ID by hand.</p>
      </div>
    </div></section>`;
}

function formHtml({ disabled, previewNote }) {
  const today = istToday();
  return `<section class="card fee-card" aria-labelledby="fee-form-h">
    <div class="card-header"><h2 id="fee-form-h" class="card-title" style="font-size:var(--text-base)">2. Tell us you've paid</h2></div>
    <div class="card-body">
      ${previewNote ? `<div class="alert banner-info" style="margin-bottom:12px">${esc(previewNote)}</div>` : ''}
      <form class="fee-form" id="fee-form" novalidate>
        <div class="form-group">
          <label class="form-label" for="fee-utr">UTR / UPI reference number (12 digits)</label>
          <input class="form-input" id="fee-utr" name="utr" inputmode="numeric" autocomplete="off" maxlength="16" placeholder="e.g. 412345678901" required ${disabled ? 'disabled' : ''} aria-describedby="fee-utr-help fee-utr-err" />
          <div class="fee-note" id="fee-utr-help">Find it in your UPI app under the payment details ("UPI Ref No." or "UTR").</div>
          <div class="fee-field-error" id="fee-utr-err" role="alert"></div>
        </div>
        <div class="fee-row2">
          <div class="form-group">
            <label class="form-label" for="fee-date">Date you paid</label>
            <input class="form-input" type="date" id="fee-date" name="paid_on" value="${today}" max="${today}" min="${addDays(today, -CLAIM_MAX_AGE_DAYS)}" required ${disabled ? 'disabled' : ''} aria-describedby="fee-date-err" />
            <div class="fee-field-error" id="fee-date-err" role="alert"></div>
          </div>
          <div class="form-group">
            <label class="form-label" for="fee-shot">Screenshot (optional)</label>
            <input class="form-input" type="file" id="fee-shot" name="shot" accept="image/*" ${disabled ? 'disabled' : ''} aria-describedby="fee-shot-err" />
            <div class="fee-field-error" id="fee-shot-err" role="alert"></div>
          </div>
        </div>
        <p class="fee-note">Your payment is confirmed after the centre checks it.</p>
        <div><button type="submit" class="btn btn-primary" id="fee-submit" ${disabled ? 'disabled' : ''}>I've paid</button></div>
      </form>
    </div></section>`;
}

function historyHtml(claims) {
  if (!claims.length) return '';
  const items = claims.map((c) => {
    let what = c.status === 'approved' ? `Approved · paid until ${formatFeeDate(c.paid_until)}` : c.status === 'rejected' ? `Rejected${c.reject_reason ? `: ${c.reject_reason}` : ''}` : 'Pending check';
    return `<li><span>${esc(formatRupees(c.amount))} · paid ${esc(formatFeeDate(c.paid_on))} · UTR <span class="num">${esc(c.utr)}</span></span><span>${esc(what)}</span></li>`;
  }).join('');
  return `<section class="card fee-card" aria-labelledby="fee-hist-h">
    <div class="card-header"><h2 id="fee-hist-h" class="card-title" style="font-size:var(--text-base)">Your payments</h2></div>
    <div class="card-body"><ul class="fee-history">${items}</ul></div></section>`;
}

/** Whole page body. Exported for tests. */
export function pageHtml({ settings, claims, profile, today = istToday() }) {
  const st = statusFromClaims(claims, today);
  const owner = isOwnerProfile(profile) && profile.role !== 'student';
  if (!settings?.configured) {
    return `${statusCardHtml(st, settings?.annual_amount)}
      <div class="alert banner-info"><div>Online fee payment is not set up yet. Your centre will share the details soon.${owner ? ' <a href="/pages/fee-settings.html">Add your UPI ID in Fee settings</a>.' : ''}</div></div>${historyHtml(claims)}`;
  }
  let link = '';
  try {
    link = buildUpiLink({ payeeUpi: settings.payee_upi, payeeName: settings.payee_name, amount: settings.annual_amount, studentCode: profile?.student_code });
  } catch (e) {
    return `<div class="alert alert-error">${esc(e.message)}</div>`;
  }
  const hasPending = claims.some((c) => c.status === 'pending');
  const isStudent = profile?.role === 'student';
  const form = hasPending
    ? `<div class="alert banner-info fee-card">We have your payment details. Your payment is confirmed after the centre checks it.</div>`
    : formHtml({ disabled: !isStudent, previewNote: isStudent ? '' : 'Preview: students and parents fill this in. Staff accounts cannot send it.' });
  return `${statusCardHtml(st, settings.annual_amount)}${payCardHtml(settings, link)}${form}${historyHtml(claims)}`;
}

function setFieldError(id, msg) {
  const el = document.getElementById(id);
  if (el) el.textContent = msg || '';
}

async function onSubmit(e) {
  e.preventDefault();
  if (state.busy) return;
  const utr = document.getElementById('fee-utr')?.value;
  const paidOn = document.getElementById('fee-date')?.value;
  const file = document.getElementById('fee-shot')?.files?.[0] || null;
  const u = validateUtr(utr);
  const d = validatePaidOn(paidOn);
  const f = validateProofFile(file);
  setFieldError('fee-utr-err', u.ok ? '' : u.error);
  setFieldError('fee-date-err', d.ok ? '' : d.error);
  setFieldError('fee-shot-err', f);
  if (!u.ok) return document.getElementById('fee-utr')?.focus();
  if (!d.ok || f) return;
  const btn = document.getElementById('fee-submit');
  state.busy = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
  }
  try {
    await submitClaim({ utr: u.utr, paidOn, file, userId: state.profile.id });
    showToast('success', 'Thank you! The centre will check your payment soon.');
    await load();
  } catch (err) {
    const msg = err?.message || 'Could not send. Please try again.';
    if (/UTR/i.test(msg)) setFieldError('fee-utr-err', msg);
    else showToast('error', msg);
    if (btn) {
      btn.disabled = false;
      btn.textContent = "I've paid";
    }
  } finally {
    state.busy = false;
  }
}

function render() {
  const root = document.getElementById('fee-root');
  if (!root) return;
  root.innerHTML = pageHtml({ settings: state.settings, claims: state.claims, profile: state.profile });
  document.getElementById('fee-form')?.addEventListener('submit', onSubmit);
  document.getElementById('fee-utr')?.addEventListener('input', () => setFieldError('fee-utr-err', ''));
  document.getElementById('fee-copy-upi')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.settings.payee_upi);
      showToast('success', 'UPI ID copied.');
    } catch {
      showToast('info', `UPI ID: ${state.settings.payee_upi}`);
    }
  });
}

async function load() {
  const err = document.getElementById('fee-error');
  try {
    const [settings, claims] = await Promise.all([loadPublicSettings(), loadMyClaims()]);
    state.settings = settings;
    state.claims = claims;
    if (err) err.hidden = true;
    render();
  } catch (e) {
    if (err) {
      err.textContent = e?.message || 'Could not load your fees.';
      err.hidden = false;
    }
    const root = document.getElementById('fee-root');
    if (root) root.innerHTML = '';
  }
}

export async function initFeesPage() {
  const profile = await requireAuth(['student', 'admin']);
  if (!profile) return;
  state.profile = profile;
  const style = document.createElement('style');
  style.textContent = FEE_STYLE;
  document.head.appendChild(style);
  await load();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initFeesPage();
  });
}
