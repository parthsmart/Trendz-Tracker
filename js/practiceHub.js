/**
 * Trendz Tracker - Practice page controller (js/practiceHub.js)
 *
 * The student sidebar has one Practice button that opens this page. It lists every
 * practice mode the student may use. Practice access and feature switches decide
 * which ones are shown, through getRoleNavItems, the same rule as the rest of the nav.
 */

import { getRoleNavItems } from './navConfig.js';

/** Practice modes in display order. `id` is the NAV_CONFIG student item. */
export const PRACTICE_MODES = Object.freeze([
  { id: 'student-basics', icon: '➕', label: 'Basics' },
  { id: 'student-flash', icon: '⚡', label: 'Flash Anzan' },
  { id: 'student-elements', icon: '🧩', label: 'Elements' },
  { id: 'student-memoriad', icon: '🧠', label: 'Memoriad' },
  { id: 'student-oral-rounds', icon: '🗣️', label: 'Calling Rounds' },
  { id: 'student-simple', icon: '🔢', label: 'Simple' },
  { id: 'student-rush', icon: '🏃', label: 'Rush' },
  { id: 'student-abacus', icon: '🧮', label: 'Abacus' },
  { id: 'student-round-scores', icon: '🎯', label: 'Jr.MCWC' },
]);

/** Ids of the practice modes, used by the sidebar to know which pages belong to Practice. */
export const PRACTICE_MODE_IDS = Object.freeze(PRACTICE_MODES.map((m) => m.id));

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Practice mode cards for the modes this student may use. Exported for tests.
 * @param {Array<{id: string, href: string}>} navItems - from getRoleNavItems('student', ...)
 */
export function buildPracticeHubHtml(navItems) {
  const byId = new Map((navItems || []).map((i) => [i.id, i]));
  const cards = PRACTICE_MODES.filter((m) => byId.has(m.id)).map(
    (m) =>
      `<a class="sh-tile" href="${esc(byId.get(m.id).href)}"><span class="art" aria-hidden="true">${m.icon}</span><span class="nm">${esc(m.label)}</span></a>`
  );
  return cards.length
    ? cards.join('')
    : '<p class="empty-state">No practice is open for you right now. Ask your teacher.</p>';
}

async function initPracticePage() {
  const { requireAuth } = await import('./guard.js');
  const profile = await requireAuth(['student']);
  if (!profile) return;

  // The sidebar's Sign out uses this header button.
  document.getElementById('btn-header-logout')?.addEventListener('click', async () => {
    const { logoutUser } = await import('./auth.js');
    await logoutUser();
  });

  const container = document.getElementById('practice-modes');
  if (!container) return;
  const access = profile.practice_access || profile.access || null;
  container.innerHTML = buildPracticeHubHtml(getRoleNavItems('student', null, access));
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initPracticePage);
}
