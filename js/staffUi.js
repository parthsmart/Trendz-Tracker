/**
 * Teacher / admin visual touches (js/staffUi.js). Visual only: adds small decorations to
 * content the page scripts render, and keeps adding them as tables and lists re-render.
 *  - student name links in tables get an initial avatar
 *  - destructive row buttons (Deactivate, Delete, Remove) get a red style; Activate gets green
 *  - Settings entries get an icon tile
 */

import { uiIcon, iconizeLeadingEmoji } from './icons.js';

export const STAFF_PAGE_ICONS = Object.freeze({
  'todos.html': '☑️', 'targets.html': '🎯', 'categories.html': '🗂️', 'resources.html': '📁',
  'homework.html': '📚', 'student-access.html': '🔐', 'competition.html': '🏁', 'rounds.html': '🔁',
  'live-classes.html': '🎥', 'announcements.html': '📣', 'monthly-report.html': '📊', 'teachers.html': '🧑‍🏫', 'network.html': '🏢', 'feature-switches.html': '🎛️', 'fee-payments.html': '💳', 'fee-settings.html': '💳', 'centre.html': '🏫',
  'import.html': '📥', 'backup.html': '💾', 'notifications.html': '🔔',
});

const DANGER = /^(deactivate|delete|remove|reject|unassign|revoke)\b/i;
const POSITIVE = /^(activate|restore|verify|✓ verify)\b/i;

/** First letter of a display name, for the avatar. Exported for tests. */
export function initialFor(name) {
  const clean = String(name || '').replace(/\(.*?\)/g, '').trim();
  return (clean.match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase();
}

function decorate(root) {
  root.querySelectorAll(STACK_TABLES).forEach(labelStackTable);
  root.querySelectorAll('td .student-name-link:not([data-sf-av])').forEach((a) => {
    a.dataset.sfAv = '1';
    a.insertAdjacentHTML('afterbegin', `<span class="sf-av" aria-hidden="true">${initialFor(a.textContent)}</span>`);
  });
  root.querySelectorAll('button.btn:not([data-sf-tone])').forEach((b) => {
    const t = b.textContent.trim();
    b.dataset.sfTone = DANGER.test(t) ? 'danger' : POSITIVE.test(t) ? 'positive' : '';
  });
  root.querySelectorAll('.settings-entry-link:not([data-sf-ic])').forEach((a) => {
    a.dataset.sfIc = '1';
    const icon = STAFF_PAGE_ICONS[(a.getAttribute('href') || '').split('/').pop()] || '⚙️';
    a.insertAdjacentHTML('afterbegin', `<span class="sf-entry-ic" aria-hidden="true">${uiIcon(icon)}</span>`);
  });
  // Interface icons: emoji in icon slots and at the start of labels become line icons (js/icons.js).
  // Reward and status emoji in running text are left as they are.
  root.querySelectorAll(ICON_SLOTS).forEach((el) => iconizeLeadingEmoji(el, { whole: true, size: 20 }));
  root.querySelectorAll(ICON_LEADS).forEach((el) => iconizeLeadingEmoji(el, { size: 16 }));
}

const ICON_SLOTS = [
  '.sf-tile .ic', '.pn-av', '.pn-link > span[aria-hidden="true"]:first-child', '.pn-alert > span[aria-hidden="true"]:first-child',
  '[role="tab"] > span[aria-hidden="true"]:first-child', '[role="menuitem"] > span[aria-hidden="true"]:first-child',
  '.sf-hero .emblem b',
].map((s) => `${s}:not([data-ui-iconized])`).join(', ');
const ICON_LEADS = ['.pn-kpi .lbl', '.sf-hero .facts > span', '.btn'].map((s) => `${s}:not([data-ui-iconized])`).join(', ');

// Wide tables that become one card per row on phones (css/staffPages.css .sf-stack).
const STACK_TABLES = '#students-table, #review-table, #attendance-marks-table, #overview-table';

/** Labels each cell with its column name so a phone can show rows as cards. Exported for tests. */
export function labelStackTable(table) {
  if (!table) return;
  table.classList.add('sf-stack');
  const heads = [...(table.tHead?.rows?.[0]?.cells || [])].filter((th) => !th.hidden).map((th) => th.textContent.replace(/\s+/g, ' ').replace(/[↕↑↓▲▼]/g, '').trim().replace(/\s[iⓘ]$/, ''));
  for (const tr of table.tBodies?.[0]?.rows || []) {
    const first = tr.cells[0];
    const hasSel = Boolean(first && first.querySelector('input[type="checkbox"]') && !first.textContent.trim());
    const titleIndex = hasSel ? 1 : 0;
    [...tr.cells].forEach((td, i) => {
      if (td.dataset.sfLabelled) return;
      td.dataset.sfLabelled = '1';
      if (td.colSpan > 1) { td.classList.add('sf-wide'); return; }
      if (hasSel && i === 0) td.classList.add('sf-sel');
      else if (i === titleIndex) td.classList.add('sf-title');
      else if (i === tr.cells.length - 1 && (!heads[i] || /^actions?$/i.test(heads[i]))) td.classList.add('sf-actions');
      else if (heads[i]) td.setAttribute('data-label', heads[i]);
    });
  }
}

/** Decorates the page now and whenever its content changes. Safe to call more than once. */
export function enhanceStaffUi() {
  if (typeof document === 'undefined') return;
  const main = document.querySelector('.main-content') || document.body;
  if (main.dataset.sfUi) return;
  main.dataset.sfUi = '1';
  decorate(main);
  if (typeof MutationObserver === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; decorate(main); });
  }).observe(main, { childList: true, subtree: true });
}
