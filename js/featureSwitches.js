/**
 * Trendz Tracker - owner page "Feature switches" (js/featureSwitches.js)
 *
 * A grouped list of every switch in public.feature_flags with a four-way control
 * (Everyone / Beta / Only me / Off). Each change saves at once through feature_flag_set()
 * and offers Undo. Beta first asks which students and centres (js/betaPicker.js). Only the owner can open the page; the database refuses anyone else.
 */

import { requireAuth } from './guard.js';
import { showActionToast, showToast } from './toast.js';
import {
  clearFeatureCache,
  lastFeatureRows,
  loadBetaPicks,
  loadFeatureAudit,
  loadFeatureFlags,
  setFeatureBeta,
  setFeatureState,
} from './featureFlags.js';
import { openBetaPicker, picksText } from './betaPicker.js';
import { FEATURE_REGISTRY, NO_BETA_KEYS, isOwnerProfile } from '../shared/featureFlags.js';

export const STATE_LABELS = Object.freeze({ everyone: 'Everyone', beta: 'Beta', owner_only: 'Only me', off: 'Off' });

// picks: { key: [people and centres in its beta] }, or null when the database has no beta yet.
const state = { rows: [], picks: null, saving: new Set() };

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

function rowHtml(r, picks) {
  const name = `fs-${r.key}`;
  const opts = Object.entries(STATE_LABELS)
    .filter(([value]) => value !== 'beta' || (picks && !NO_BETA_KEYS.includes(r.key)))
    .map(([value, label]) => `<label class="fs-opt fs-${value}${r.state === value ? ' is-on' : ''}">
        <input type="radio" name="${esc(name)}" value="${value}" data-key="${esc(r.key)}"${r.state === value ? ' checked' : ''} />
        <span>${label}</span></label>`)
    .join('');
  const meta = r.updated_by_name ? `<span class="fs-meta">Changed by ${esc(r.updated_by_name)}</span>` : '';
  const beta = r.state === 'beta'
    ? `<span class="fs-beta-who">For ${esc(picksText(picks?.[r.key] || []) || 'nobody')}, and you. <button type="button" class="fs-link" data-beta-edit="${esc(r.key)}">Change</button></span>`
    : '';
  return `<li class="fs-row" data-row="${esc(r.key)}">
      <div class="fs-text"><b>${esc(r.label || r.key)}</b><span>${esc(r.description || '')}</span>${beta}${meta}</div>
      <div class="fs-seg" role="radiogroup" aria-label="${esc(r.label || r.key)}">${opts}</div>
    </li>`;
}

/** Markup of the whole list. Exported for tests. */
export function listHtml(rows, picks = null) {
  return groupRows(rows)
    .map((g) => `<section class="card fs-group" aria-labelledby="fs-g-${esc(g.name.replace(/\W+/g, '-'))}">
        <div class="card-header"><h2 class="card-title" id="fs-g-${esc(g.name.replace(/\W+/g, '-'))}" style="font-size: var(--text-base);">${esc(g.name)}</h2></div>
        <ul class="fs-rows">${g.items.map((r) => rowHtml(r, picks)).join('')}</ul>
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
.fs-beta.is-on span { color: #6D28D9; }
.fs-text .fs-beta-who { color: var(--text-main); font-weight: 600; }
.fs-link { border: 0; background: none; padding: 4px; font: inherit; color: var(--color-primary, #2563EB); text-decoration: underline; cursor: pointer; }
.beta-list { display: grid; gap: 2px; max-height: 190px; overflow-y: auto; }
.beta-list[data-note]:not([data-note=""])::after { content: attr(data-note); color: var(--text-muted); font-size: var(--text-sm); padding: 6px 0; }
.beta-row { display: flex; align-items: center; gap: 10px; min-height: 40px; cursor: pointer; }
.beta-row small { margin-left: auto; color: var(--text-muted); }
.beta-chosen { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; max-height: 120px; overflow-y: auto; }
.beta-chip { border: 1px solid var(--border-hairline, #E2E8F0); border-radius: 999px; background: var(--bg-surface-subtle, #F1F5F9); color: var(--text-main); padding: 6px 12px; font: inherit; font-size: var(--text-sm); cursor: pointer; }
.fs-owner_only.is-on span { color: #B45309; }
.fs-off.is-on span { color: #B91C1C; }
.fs-opt input:focus-visible + span { outline: 2px solid var(--color-primary, #2563EB); outline-offset: 1px; }
.fs-row.is-saving { opacity: .6; }
@media (max-width: 560px) { .fs-seg { width: 100%; } .fs-opt { flex: 1; } .fs-opt span { text-align: center; padding: 8px 6px; } }
`;

function render() {
  const list = document.getElementById('fs-list');
  if (list) list.innerHTML = listHtml(state.rows, state.picks);
}

async function renderHistory() {
  const el = document.getElementById('fs-history');
  if (!el) return;
  const items = await loadFeatureAudit(20);
  if (!items.length) return;
  const label = (k) => state.rows.find((r) => r.key === k)?.label || k;
  el.innerHTML = `<ul style="margin:0;padding-left:18px;font-size:var(--text-sm);">${items
    .map((a) => `<li><b>${esc(label(a.key))}</b>: ${a.before_state === 'beta' && a.after_state === 'beta'
      ? 'the people in the beta changed'
      : `${esc(STATE_LABELS[a.before_state] || a.before_state || '—')} → ${esc(STATE_LABELS[a.after_state] || a.after_state)}`}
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

/** Beta: ask who, then save the people and the position together. */
function editBeta(key) {
  const row = state.rows.find((r) => r.key === key);
  if (!row || state.saving.has(key)) return;
  const before = { state: row.state, picks: state.picks[key] || [] };
  const save = async (picks) => {
    await setFeatureBeta(key, picks);
    state.picks[key] = picks;
    row.state = 'beta';
    render();
    renderHistory();
  };
  openBetaPicker({
    label: row.label || key,
    picks: before.picks,
    onCancel: render,
    onSave: async (picks) => {
      await save(picks);
      showActionToast('success', `${row.label || key}: Beta for ${picksText(picks)}`, 'Undo', async () => {
        try {
          if (before.picks.length) await save(before.picks);
          if (before.state !== 'beta') await change(key, before.state, { undo: false });
          else showToast('info', 'Undone.');
        } catch (err) {
          showToast('error', err?.message || 'Could not undo.');
        }
      }, 6000);
    },
  });
}

async function load() {
  clearFeatureCache();
  const [picks] = await Promise.all([loadBetaPicks().catch(() => null), loadFeatureFlags({ force: true })]);
  state.picks = picks;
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
    if (!input) return;
    if (input.value === 'beta') editBeta(input.dataset.key);
    else change(input.dataset.key, input.value);
  });
  document.getElementById('fs-list')?.addEventListener('click', (e) => {
    const edit = e.target.closest('[data-beta-edit]');
    if (edit) editBeta(edit.dataset.betaEdit);
  });
  await load();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initFeatureSwitchesPage();
  });
}
