/**
 * Trendz Tracker — row "Manage" menus for staff panels (js/panelMenu.js)
 *
 * A menu is a native <details class="pn-menu"> (css/panels.css), so it works with
 * keyboard and screen readers without extra code. This module adds the small
 * extras: only one menu open at a time, close on outside click / Escape / after a
 * choice, and open upward when there is no room below (phones have a tab bar).
 */

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Builds the menu HTML. Items are { label, icon, attrs, danger } or '-' for a line.
 * `attrs` is raw attribute text (e.g. 'data-action="edit" data-id="…"'); escape values yourself.
 * Exported for tests.
 */
export function panelMenuHtml(name, items) {
  const body = items
    .filter(Boolean)
    .map((it) => (it === '-'
      ? '<hr />'
      : `<button type="button" role="menuitem" ${it.attrs || ''}${it.danger ? ' class="is-danger"' : ''}><span aria-hidden="true">${it.icon || ''}</span>${esc(it.label)}</button>`))
    .join('');
  return `<details class="pn-menu"><summary aria-label="Manage ${esc(name)}">Manage</summary><div class="pn-menu-pop" role="menu">${body}</div></details>`;
}

/** Wires the menu behaviour once for the page. */
export function setupPanelMenus(root = document.querySelector('.main-content') || document.body) {
  if (typeof document === 'undefined' || !root || root.dataset.pnMenus) return;
  root.dataset.pnMenus = '1';
  root.addEventListener('toggle', (e) => {
    const menu = e.target;
    if (!menu.classList?.contains('pn-menu') || !menu.open) return;
    document.querySelectorAll('.pn-menu[open]').forEach((m) => { if (m !== menu) m.open = false; });
    menu.classList.remove('pn-up');
    const pop = menu.querySelector('.pn-menu-pop');
    const bar = document.getElementById('app-mtabs');
    const barH = bar && getComputedStyle(bar).display !== 'none' ? bar.offsetHeight : 0;
    const rect = menu.getBoundingClientRect();
    const room = window.innerHeight - barH - rect.bottom;
    if (pop && room < pop.offsetHeight + 12 && rect.top > pop.offsetHeight + 12) menu.classList.add('pn-up');
  }, true);
  root.addEventListener('click', (e) => {
    const choice = e.target.closest('.pn-menu-pop button');
    if (choice) choice.closest('.pn-menu').open = false;
  });
  document.addEventListener('click', (e) => {
    document.querySelectorAll('.pn-menu[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector('.pn-menu[open]');
    if (open) { open.open = false; open.querySelector('summary')?.focus(); }
  });
}
