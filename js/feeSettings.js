/**
 * Trendz Tracker - owner page "Fee settings" (js/feeSettings.js)
 *
 * The owner types the payee UPI ID, payee name, yearly fee and the notification emails.
 * Directors can open it read-only and never see the emails. The database refuses
 * anyone else (fee_settings_get / fee_settings_save).
 */

import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { loadFeeSettings, saveFeeSettings } from './feesData.js';
import { qrSvg } from './feesQr.js';
import { buildUpiLink, formatRupees, isValidUpiId, validateNotifyEmails, MAX_NOTIFY_EMAILS } from '../shared/fees.js';
import { esc, FEE_STYLE } from './feesUi.js';

const state = { settings: null, saving: false };

function previewHtml(s) {
  let link = '';
  try {
    link = buildUpiLink({ payeeUpi: s.payee_upi, payeeName: s.payee_name, amount: s.annual_amount, studentCode: 'TEST' });
  } catch {
    return '<p class="fee-note">Add the UPI ID and payee name to see the QR code families will scan.</p>';
  }
  return `<div class="fee-pay">
      <div class="fee-qr">${qrSvg(link)}</div>
      <div class="fee-payee">
        <b>What families will see</b>
        <span>${esc(s.payee_name)} · ${esc(s.payee_upi)} · ${esc(formatRupees(s.annual_amount))}</span>
        <p class="fee-note">Scan this with your own phone to check that your name shows up in the UPI app. You do not need to pay.</p>
      </div></div>`;
}

/** Form markup. Exported for tests. */
export function settingsHtml(s) {
  const ro = !s.can_edit;
  const dis = ro ? 'disabled' : '';
  const emails = Array.isArray(s.notify_emails) ? s.notify_emails.join('\n') : '';
  return `<section class="card fee-card"><div class="card-body">
    ${ro ? '<div class="alert banner-info"><div>Only the owner can change these. Notification emails are visible to the owner only.</div></div>' : ''}
    <form class="fee-form" id="fset-form" novalidate>
      <div class="fee-row2">
        <div class="form-group">
          <label class="form-label" for="fset-upi">Payee UPI ID</label>
          <input class="form-input" id="fset-upi" name="upi" autocomplete="off" spellcheck="false" placeholder="yourname@bank" value="${esc(s.payee_upi || '')}" ${dis} />
          <div class="fee-field-error" id="fset-upi-err" role="alert"></div>
        </div>
        <div class="form-group">
          <label class="form-label" for="fset-name">Payee name (as in your bank)</label>
          <input class="form-input" id="fset-name" name="name" maxlength="60" autocomplete="off" value="${esc(s.payee_name || '')}" ${dis} />
        </div>
      </div>
      <div class="fee-row2">
        <div class="form-group">
          <label class="form-label" for="fset-amount">Yearly fee (₹)</label>
          <input class="form-input" id="fset-amount" name="amount" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="${esc(s.annual_amount ?? 1200)}" ${dis} />
        </div>
        <div class="form-group">
          <label class="form-label" for="fset-period">Fee period</label>
          <select class="form-select form-input" id="fset-period" name="period" disabled><option value="yearly" selected>Yearly (one year from the payment date)</option></select>
        </div>
      </div>
      ${ro ? '' : `<div class="form-group">
        <label class="form-label" for="fset-emails">Notification emails (one per line, up to ${MAX_NOTIFY_EMAILS})</label>
        <textarea class="form-textarea form-input" id="fset-emails" name="emails" rows="3" spellcheck="false" placeholder="someone@example.com">${esc(emails)}</textarea>
        <div class="fee-note">Each new "I've paid" form is emailed here with the student, centre, amount and UTR. Students never see these addresses.</div>
        <div class="fee-field-error" id="fset-emails-err" role="alert"></div>
      </div>
      <div><button type="submit" class="btn btn-primary" id="fset-save">Save settings</button></div>`}
    </form></div></section>
    <section class="card fee-card" aria-labelledby="fset-prev-h">
      <div class="card-header"><h2 id="fset-prev-h" class="card-title" style="font-size:var(--text-base)">Check the QR code</h2></div>
      <div class="card-body" id="fset-preview">${previewHtml(s)}</div>
    </section>`;
}

function render() {
  const root = document.getElementById('fset-root');
  root.innerHTML = settingsHtml(state.settings);
  document.getElementById('fset-form')?.addEventListener('submit', onSave);
}

async function onSave(e) {
  e.preventDefault();
  if (state.saving) return;
  const upi = document.getElementById('fset-upi').value.trim();
  const emailsRaw = document.getElementById('fset-emails')?.value || '';
  const upiErr = document.getElementById('fset-upi-err');
  const mailErr = document.getElementById('fset-emails-err');
  upiErr.textContent = upi && !isValidUpiId(upi) ? 'That does not look like a UPI ID (it should look like name@bank).' : '';
  const mail = validateNotifyEmails(emailsRaw);
  mailErr.textContent = mail.ok ? '' : mail.error;
  if (upiErr.textContent || !mail.ok) return;
  const btn = document.getElementById('fset-save');
  state.saving = true;
  btn.disabled = true;
  btn.textContent = 'Saving…';
  try {
    state.settings = await saveFeeSettings({
      payeeUpi: upi,
      payeeName: document.getElementById('fset-name').value,
      annualAmount: Number(document.getElementById('fset-amount').value),
      notifyEmails: mail.emails,
    });
    showToast('success', 'Fee settings saved.');
    render();
  } catch (err) {
    showToast('error', err?.message || 'Could not save. Please try again.');
    btn.disabled = false;
    btn.textContent = 'Save settings';
  } finally {
    state.saving = false;
  }
}

export async function initFeeSettingsPage() {
  const profile = await requireAuth(['admin']);
  if (!profile) return;
  const style = document.createElement('style');
  style.textContent = FEE_STYLE;
  document.head.appendChild(style);
  try {
    state.settings = await loadFeeSettings();
    render();
  } catch (err) {
    const box = document.getElementById('fset-error');
    box.textContent = err?.message || 'Could not load fee settings.';
    box.hidden = false;
    document.getElementById('fset-root').innerHTML = '';
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initFeeSettingsPage();
  });
}
