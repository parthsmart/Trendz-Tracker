/**
 * Simpler staff panels (tests/staffPanels.test.js): the shared row menu, the director
 * home centre cards and the page ids the scripts fill.
 *
 * Run with: node --test tests/staffPanels.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { panelMenuHtml } from '../js/panelMenu.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('row menu escapes names and labels and draws separators', () => {
  const html = panelMenuHtml('Riya <S>', [
    { label: 'Edit', icon: '✏️', attrs: 'data-action="edit" data-id="1"' },
    null,
    '-',
    { label: 'Delete <now>', icon: '🗑️', danger: true, attrs: 'data-action="delete" data-id="1"' },
  ]);
  assert.match(html, /^<details class="pn-menu">/);
  assert.ok(html.includes('aria-label="Manage Riya &lt;S&gt;"'));
  assert.ok(html.includes('Delete &lt;now&gt;'));
  assert.ok(html.includes('class="is-danger"'));
  assert.equal((html.match(/<hr \/>/g) || []).length, 1);
  assert.equal((html.match(/role="menuitem"/g) || []).length, 2);
});

test('director home groups active students by centre with practice today', async () => {
  globalThis.window ??= undefined;
  const { centreTodayCards } = await import('../js/adminOverview.js');
  const labels = new Map([['k', { name: 'Kota', code: 'KTA' }], ['b', { name: 'Baran', code: 'BAR' }]]);
  const cards = centreTodayCards([
    { centre_id: 'b', entered_today: true },
    { centre_id: 'b', entered_today: false },
    { centre_id: 'k', entered_today: true },
    { centre_id: null, entered_today: true },
  ], labels);
  assert.deepEqual(cards.map((c) => [c.code, c.done, c.active]), [['BAR', 1, 2], ['KTA', 1, 1]]);
});

test('pages keep the ids their scripts fill and load the panel styles', () => {
  const admin = read('pages/admin.html');
  for (const id of ['stat-active-students', 'stat-entered-today', 'stat-not-entered', 'stat-avg-accuracy', 'stat-longest-streak',
    'btn-entered-today-card', 'needs-attention-box', 'attention-count', 'attention-list', 'filter-overview-status', 'overview-centres']) {
    assert.equal((admin.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `admin ${id}`);
  }
  const network = read('pages/network.html');
  for (const id of ['network-totals', 'network-centres-table', 'network-people-table', 'network-people-role', 'network-people-search',
    'network-people-chips', 'network-grants-list', 'network-audit-list', 'network-centre-switch', 'network-actor-role']) {
    assert.equal((network.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `network ${id}`);
  }
  for (const page of ['pages/admin.html', 'pages/network.html', 'pages/centre.html', 'pages/teacher.html']) {
    assert.ok(read(page).includes('/css/panels.css'), `${page} loads panels.css`);
  }
});
