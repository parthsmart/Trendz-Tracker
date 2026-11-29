/**
 * Trendz Tracker - owner / director page "Fee payments" (js/feePayments.js)
 *
 * Views: Pending (claims to check), Due, Paid, and All claims. Approve / Reject (with a
 * reason) go through fee_decide(), which audit-logs each decision. Each view exports to
 * CSV or Excel.
 */

import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { buildXlsx } from './xlsx.js';
import { rowsToCsv } from './backupExport.js';
import { decideFeePayment, listFeePayments, loadFeeAudit, loadFeeOverview, proofUrl, seedDemoFees } from './feesData.js';
import { esc, FEE_STYLE } from './feesUi.js';
import { feeStatus, feeStatusLabel, formatFeeDate, formatRupees, istToday } from '../shared/fees.js';
import { isSupabaseConfigured } from './config.js';

export const FEE_VIEWS = Object.freeze([
  { key: 'pending', label: 'Pending' },
  { key: 'due', label: 'Due' },
  { key: 'paid', label: 'Paid' },
  { key: 'all', label: 'All claims' },
]);

const state = { view: 'pending', claims: [], overview: [], busy: new Set(), search: '' };

const STYLE = `
.fp-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.fp-tab { border: 1px solid var(--border-hairline); background: var(--bg-surface); color: var(--text-main); border-radius: 999px; padding: 6px 14px; font-weight: 600; font-size: var(--text-sm); cursor: pointer; min-height: 36px; }
.fp-tab.is-on { background: var(--color-primary); color: var(--text-inverse); border-color: var(--color-primary); }
.fp-tools { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
.fp-tools .form-input { max-width: 260px; }
.fp-list { list-style: none; margin: 0; padding: 0; }
.fp-item { display: grid; grid-template-columns: 1fr auto; gap: 8px 16px; padding: 14px 16px; border-top: 1px solid var(--border-hairline); align-items: center; }
.fp-item:first-child { border-top: 0; }
.fp-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.fp-meta { font-size: var(--text-sm); color: var(--text-muted); display: flex; flex-wrap: wrap; gap: 4px 12px; }
.fp-utr { font-family: var(--font-mono); color: var(--text-main); }
.fp-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.fp-reject { grid-column: 1 / -1; display: flex; gap: 8px; flex-wrap: wrap; }
.fp-reject .form-input { flex: 1 1 220px; }
.fp-count { font-size: var(--text-sm); color: var(--text-muted); }
.fp-log { list-style: none; margin: 0; padding: 0; font-size: var(--text-sm); }
.fp-log li { padding: 6px 0; border-top: 1px solid var(--border-hairline); }
.fp-log li:first-child { border-top: 0; }
@media (max-width: 640px) {
  .fp-item { grid-template-columns: 1fr; }
  .fp-actions { justify-content: stretch; }
  .fp-actions .btn { flex: 1 1 auto; }
  .fp-tools .form-input { max-width: none; flex: 1 1 100%; }
}
`;

/** Overview rows with their status, filtered to a view ('due' includes rejected). Exported for tests. */
export function overviewForView(rows, view, today = istToday()) {
  return (rows || [])
    .map((r) => ({ ...r, st: feeStatus({ paidUntil: r.paid_until, pending: Boolean(r.pending_id), lastStatus: r.last_status, lastRejectReason: r.last_reject_reason }, today) }))
    .filter((r) => (view === 'paid' ? r.st.key === 'paid' : view === 'due' ? r.st.key === 'due' || r.st.key === 'rejected' : true));
}

/** Rows for CSV / Excel of the current view. Exported for tests. */
export function exportRows(view, { claims, overview }, today = istToday()) {
  if (view === 'pending' || view === 'all') {
    return claims.map((c) => ({
      student: c.student_name, code: c.student_code, centre: c.centre_name || '', amount: c.amount, utr: c.utr,
      paid_on: c.paid_on, status: c.status, paid_until: c.paid_until || '', reason: c.reject_reason || '',
      decided_by: c.decided_by_name || '', submitted_at: c.created_at,
    }));
  }
  return overviewForView(overview, view, today).map((r) => ({
    student: r.student_name, code: r.student_code, level: r.level || '', centre: r.centre_name || '',
    status: feeStatusLabel(r.st), paid_until: r.paid_until || '',
  }));
}

function match(row) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  return [row.student_name, row.student_code, row.centre_name, row.utr].some((v) => String(v || '').toLowerCase().includes(q));
}

function claimHtml(c) {
  const busy = state.busy.has(c.id);
  const statusLine = c.status === 'approved'
    ? `<span class="fee-chip fee-chip-paid">Approved · until ${esc(formatFeeDate(c.paid_until))}</span>`
    : c.status === 'rejected'
      ? `<span class="fee-chip fee-chip-rejected">Rejected: ${esc(c.reject_reason || '')}</span>`
      : '<span class="fee-chip fee-chip-pending">Pending check</span>';
  const actions = c.status === 'pending'
    ? `<div class="fp-actions">
        ${c.screenshot_path ? `<button type="button" class="btn btn-outline btn-sm" data-proof="${esc(c.screenshot_path)}">View screenshot</button>` : ''}
        <button type="button" class="btn btn-primary btn-sm" data-approve="${esc(c.id)}" ${busy ? 'disabled' : ''}>Approve</button>
        <button type="button" class="btn btn-outline btn-sm" data-reject-open="${esc(c.id)}" ${busy ? 'disabled' : ''}>Reject</button>
      </div>
      <div class="fp-reject" id="fp-reject-${esc(c.id)}" hidden>
        <label class="sr-only" for="fp-reason-${esc(c.id)}">Reason</label>
        <input class="form-input" id="fp-reason-${esc(c.id)}" maxlength="300" placeholder="Reason, e.g. UTR not found in bank statement" />
        <button type="button" class="btn btn-danger btn-sm" data-reject="${esc(c.id)}">Reject payment</button>
      </div>`
    : `<div class="fp-actions">${c.screenshot_path ? `<button type="button" class="btn btn-outline btn-sm" data-proof="${esc(c.screenshot_path)}">Screenshot</button>` : ''}</div>`;
  return `<li class="fp-item" data-claim="${esc(c.id)}">
    <div class="fp-main">
      <b>${esc(c.student_name)} <span class="num" style="color:var(--text-muted);font-weight:500">${esc(c.student_code)}</span></b>
      <div class="fp-meta"><span>${esc(c.centre_name || 'No centre')}</span><span>${esc(formatRupees(c.amount))}</span>
        <span>UTR <span class="fp-utr">${esc(c.utr)}</span></span><span>Paid ${esc(formatFeeDate(c.paid_on))}</span>
        <span>Sent ${esc(formatFeeDate(String(c.created_at || '').slice(0, 10)))}</span></div>
      <div>${statusLine}</div>
    </div>${actions}</li>`;
}

function studentHtml(r) {
  return `<li class="fp-item"><div class="fp-main">
      <b>${esc(r.student_name)} <span class="num" style="color:var(--text-muted);font-weight:500">${esc(r.student_code)}</span></b>
      <div class="fp-meta"><span>${esc(r.centre_name || 'No centre')}</span>${r.level ? `<span>${esc(r.level)}</span>` : ''}</div>
    </div><div><span class="fee-chip fee-chip-${esc(r.st.key)}">${esc(feeStatusLabel(r.st))}</span></div></li>`;
}

function render() {
  const root = document.getElementById('fp-root');
  const tabs = FEE_VIEWS.map((v) => {
    const n = v.key === 'pending' ? state.claims.filter((c) => c.status === 'pending').length : null;
    return `<button type="button" class="fp-tab${state.view === v.key ? ' is-on' : ''}" data-view="${v.key}" aria-pressed="${state.view === v.key}">${esc(v.label)}${n ? ` (${n})` : ''}</button>`;
  }).join('');
  let items = [];
  let html = '';
  if (state.view === 'pending' || state.view === 'all') {
    items = state.claims.filter((c) => (state.view === 'all' || c.status === 'pending') && match(c));
    html = items.length ? `<ul class="fp-list">${items.map(claimHtml).join('')}</ul>`
      : `<p class="fee-note" style="padding:16px">${state.view === 'pending' ? 'No payments waiting to be checked.' : 'No fee claims yet.'}</p>`;
  } else {
    items = overviewForView(state.overview, state.view).filter(match);
    html = items.length ? `<ul class="fp-list">${items.map(studentHtml).join('')}</ul>` : '<p class="fee-note" style="padding:16px">Nobody here.</p>';
  }
  root.innerHTML = `<div class="fp-tabs" role="group" aria-label="Filter">${tabs}</div>
    <div class="fp-tools">
      <label class="sr-only" for="fp-search">Search</label>
      <input class="form-input" id="fp-search" type="search" placeholder="Search name, code, centre or UTR" value="${esc(state.search)}" />
      <button type="button" class="btn btn-outline btn-sm" id="fp-csv">⬇ CSV</button>
      <button type="button" class="btn btn-outline btn-sm" id="fp-xlsx">⬇ Excel</button>
      <span class="fp-count">${items.length} shown</span>
    </div>
    <section class="card">${html}</section>`;
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportView(kind) {
  const rows = exportRows(state.view, state).filter((r) => match({ student_name: r.student, student_code: r.code, centre_name: r.centre, utr: r.utr }));
  const base = `trendz-fees-${state.view}-${istToday()}`;
  if (kind === 'csv') {
    download(`${base}.csv`, new Blob([`﻿${rowsToCsv(rows)}`], { type: 'text/csv;charset=utf-8' }));
    return;
  }
  const header = rows.length ? Object.keys(rows[0]) : ['student'];
  const bytes = await buildXlsx([{ name: 'Fees', header, rows: rows.map((r) => header.map((h) => (r[h] ?? '') === null ? '' : String(r[h] ?? ''))) }]);
  download(`${base}.xlsx`, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

async function decide(id, approve) {
  if (state.busy.has(id)) return;
  const reason = approve ? '' : (document.getElementById(`fp-reason-${id}`)?.value || '').trim();
  if (!approve && !reason) {
    showToast('error', 'Please give a reason so the family knows what to fix.');
    document.getElementById(`fp-reason-${id}`)?.focus();
    return;
  }
  state.busy.add(id);
  render();
  try {
    const row = await decideFeePayment(id, approve, reason);
    showToast('success', approve ? `Approved. Paid until ${formatFeeDate(row?.paid_until)}.` : 'Payment rejected. The family will see your reason.');
    await reload();
  } catch (err) {
    showToast('error', err?.message || 'Could not save the decision.');
  } finally {
    state.busy.delete(id);
    render();
  }
}

function renderLog(rows) {
  const box = document.getElementById('fp-log');
  if (!box || !rows.length) return;
  const label = { fee_approve: 'approved', fee_reject: 'rejected', fee_settings_update: 'changed fee settings' };
  box.innerHTML = `<ul class="fp-log">${rows.map((r) => {
    const who = r.student_name ? ` ${esc(r.student_name)}${r.student_code ? ` (${esc(r.student_code)})` : ''}` : '';
    const extra = r.action === 'fee_approve' && r.after?.paid_until ? ` · until ${esc(formatFeeDate(r.after.paid_until))}` : r.action === 'fee_reject' && r.after?.reason ? ` · ${esc(r.after.reason)}` : '';
    return `<li><b>${esc(r.actor_name || 'Someone')}</b> ${esc(label[r.action] || r.action)}${who}${extra} <span class="fee-note" style="display:inline">· ${esc(new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }))}</span></li>`;
  }).join('')}</ul>`;
}

async function reload() {
  const [claims, overview] = await Promise.all([listFeePayments('all'), loadFeeOverview()]);
  state.claims = claims;
  state.overview = overview;
  loadFeeAudit(30).then(renderLog).catch(() => {});
}

function wire() {
  const root = document.getElementById('fp-root');
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.view) {
      state.view = t.dataset.view;
      render();
    } else if (t.dataset.approve) {
      decide(t.dataset.approve, true);
    } else if (t.dataset.rejectOpen) {
      const box = document.getElementById(`fp-reject-${t.dataset.rejectOpen}`);
      if (box) {
        box.hidden = !box.hidden;
        if (!box.hidden) box.querySelector('input')?.focus();
      }
    } else if (t.dataset.reject) {
      decide(t.dataset.reject, false);
    } else if (t.dataset.proof) {
      const url = await proofUrl(t.dataset.proof);
      if (url) window.open(url, '_blank', 'noopener');
      else showToast('error', 'Could not open the screenshot.');
    } else if (t.id === 'fp-csv') {
      exportView('csv');
    } else if (t.id === 'fp-xlsx') {
      exportView('xlsx').catch(() => showToast('error', 'Could not make the Excel file.'));
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.id !== 'fp-search') return;
    state.search = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const box = document.getElementById('fp-search');
    box.focus();
    box.setSelectionRange(pos, pos);
  });
}

export async function initFeePaymentsPage() {
  const profile = await requireAuth(['admin']);
  if (!profile) return;
  const style = document.createElement('style');
  style.textContent = FEE_STYLE + STYLE;
  document.head.appendChild(style);
  if (!isSupabaseConfigured()) seedDemoFees();
  wire();
  try {
    await reload();
    render();
  } catch (err) {
    const box = document.getElementById('fp-error');
    box.textContent = err?.message || 'Could not load fee payments.';
    box.hidden = false;
    document.getElementById('fp-root').innerHTML = '';
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initFeePaymentsPage();
  });
}
