/**
 * Trendz Tracker - owner page "Feature switches" (js/featureSwitches.js)
 *
 * A grouped list of every switch in public.feature_flags with a three-way control
 * (Everyone / Only me / Off). Each change saves at once through feature_flag_set()
 * and offers Undo. Only the owner can open the page; the database refuses anyone else.
 */

import { requireAuth } from './guard.js';
import { showActionToast, showToast } from './toast.js';
import {
  clearFeatureCache,
  lastFeatureRows,
  loadFeatureAudit,
  loadFeatureFlags,
  setFeatureState,
} from './featureFlags.js';
import { FEATURE_REGISTRY, isOwnerProfile } from '../shared/featureFlags.js';

export const STATE_LABELS = Object.freeze({ everyone: 'Everyone', owner_only: 'Only me', off: 'Off' });

const state = { rows: [], saving: new Set() };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

/** Groups rows in sort order; groups appear in the order of their first row. Exported for tests. */
export function groupRows(rows) {
  const list = [...(rows || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.key).localeCompare(String(b.key)));
  const groups = new Map();
  for (const r of list) {
    const g = r.group_name || 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  return [...groups.entries()].map(([name, items]) => ({ name, items }));
}

function rowHtml(r) {
  const name = `fs-${r.key}`;
  const opts = Object.entries(STATE_LABELS)
    .map(([value, label]) => `<label class="fs-opt fs-${value}${r.state === value ? ' is-on' : ''}">
        <input type="radio" name="${esc(name)}" value="${value}" data-key="${esc(r.key)}"${r.state === value ? ' checked' : ''} />
        <span>${label}</span></label>`)
    .join('');
  const meta = r.updated_by_name ? `<span class="fs-meta">Changed by ${esc(r.updated_by_name)}</span>` : '';
  return `<li class="fs-row" data-row="${esc(r.key)}">
      <div class="fs-text"><b>${esc(r.label || r.key)}</b><span>${esc(r.description || '')}</span>${meta}</div>
      <div class="fs-seg" role="radiogroup" aria-label="${esc(r.label || r.key)}">${opts}</div>
    </li>`;
}

/** Markup of the whole list. Exported for tests. */
export function listHtml(rows) {
  return groupRows(rows)
    .map((g) => `<section class="card fs-group" aria-labelledby="fs-g-${esc(g.name.replace(/\W+/g, '-'))}">
        <div class="card-header"><h2 class="card-title" id="fs-g-${esc(g.name.replace(/\W+/g, '-'))}" style="font-size: var(--text-base);">${esc(g.name)}</h2></div>
        <ul class="fs-rows">${g.items.map(rowHtml).join('')}</ul>
      </section>`)
    .join('');
}

const STYLE = `
.fs-group { margin-bottom: var(--space-4); }
.fs-rows { list-style: none; margin: 0; padding: 0; }
.fs-row { display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; padding: 12px 16px; border-top: 1px solid var(--border-hairline, #E2E8F0); flex-wrap: wrap; }
.fs-row:first-child { border-top: 0; }
.fs-text { display: flex; flex-direction: column; gap: 2px; min-width: 200px; flex: 1 1 260px; }
.fs-text span { font-size: var(--text-sm); color: var(--text-muted); }
.fs-text .fs-meta { font-size: var(--text-xs); }
.fs-seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: 12px; background: var(--bg-surface-subtle, #F1F5F9); border: 1px solid var(--border-hairline, #E2E8F0); }
.fs-opt { position: relative; cursor: pointer; }
.fs-opt input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.fs-opt span { display: block; padding: 6px 12px; min-height: 32px; border-radius: 9px; font-size: var(--text-sm); font-weight: 600; color: var(--text-muted); white-space: nowrap; }
.fs-opt.is-on span { background: #fff; box-shadow: 0 1px 3px rgba(15, 23, 42, .12); }
.fs-everyone.is-on span { color: #15803D; }
.fs-owner_only.is-on span { color: #B45309; }
.fs-off.is-on span { color: #B91C1C; }
.fs-opt input:focus-visible + span { outline: 2px solid var(--color-primary, #2563EB); outline-offset: 1px; }
.fs-row.is-saving { opacity: .6; }
@media (max-width: 560px) { .fs-seg { width: 100%; } .fs-opt { flex: 1; } .fs-opt span { text-align: center; padding: 8px 6px; } }
`;

function render() {
  const list = document.getElementById('fs-list');
  if (list) list.innerHTML = listHtml(state.rows);
}

async function renderHistory() {
  const el = document.getElementById('fs-history');
  if (!el) return;
  const items = await loadFeatureAudit(20);
  if (!items.length) return;
  const label = (k) => state.rows.find((r) => r.key === k)?.label || k;
  el.innerHTML = `<ul style="margin:0;padding-left:18px;font-size:var(--text-sm);">${items
    .map((a) => `<li><b>${esc(label(a.key))}</b>: ${esc(STATE_LABELS[a.before_state] || a.before_state || '—')} → ${esc(STATE_LABELS[a.after_state] || a.after_state)}
      <span class="text-muted">· ${esc(a.actor_name || 'Owner')} · ${esc(new Date(a.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }))}</span></li>`)
    .join('')}</ul>`;
}

async function change(key, next, { undo = true } = {}) {
  const row = state.rows.find((r) => r.key === key);
  if (!row || state.saving.has(key) || row.state === next) return;
  const before = row.state;
  row.state = next; // optimistic
  state.saving.add(key);
  render();
  document.querySelector(`[data-row="${CSS.escape(key)}"]`)?.classList.add('is-saving');
  try {
    await setFeatureState(key, next);
    state.saving.delete(key);
    render();
    const msg = `${row.label || key}: ${STATE_LABELS[next]}`;
    if (undo) {
      showActionToast('success', msg, 'Undo', () => change(key, before, { undo: false }), 6000);
    } else {
      showToast('info', `Undone. ${msg}`);
    }
    renderHistory();
  } catch (err) {
    row.state = before;
    state.saving.delete(key);
    render();
    showToast('error', err?.message || 'Could not save the switch.');
  }
}

async function load() {
  clearFeatureCache();
  await loadFeatureFlags({ force: true });
  const rows = lastFeatureRows();
  const err = document.getElementById('fs-error');
  if (!rows) {
    if (err) {
      err.hidden = false;
      err.textContent = 'Could not load the switches. Check the connection and refresh.';
    }
    const list = document.getElementById('fs-list');
    if (list) list.innerHTML = '';
    return;
  }
  const desc = new Map(FEATURE_REGISTRY.map((f) => [f.key, f]));
  state.rows = rows.map((r) => ({ ...r, group_name: r.group_name || desc.get(r.key)?.group || 'Other' }));
  render();
  renderHistory();
}

export async function initFeatureSwitchesPage() {
  const profile = await requireAuth(['admin']);
  if (!profile) return;
  if (!isOwnerProfile(profile)) {
    window.location.replace('/pages/admin.html');
    return;
  }
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  document.getElementById('fs-list')?.addEventListener('change', (e) => {
    const input = e.target.closest('input[type="radio"][data-key]');
    if (input) change(input.dataset.key, input.value);
  });
  await load();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initFeatureSwitchesPage();
  });
}
