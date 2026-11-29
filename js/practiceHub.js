/**
 * Trendz Tracker - Practice page controller (js/practiceHub.js)
 *
 * The student dashboard has one Practice button that opens this page. It lists every
 * practice mode the student may use, then the other student pages that used to sit in
 * the dashboard's "Practice & More" tiles. Practice access and feature switches decide
 * which ones are shown, through getRoleNavItems, the same rule as the rest of the nav.
 */

import { getRoleNavItems } from './navConfig.js';
import { isHrefHiddenForStudent } from '../shared/featureFlags.js';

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

/** Ids of the practice modes. */
export const PRACTICE_MODE_IDS = Object.freeze(PRACTICE_MODES.map((m) => m.id));

/** Other student pages, shown under "More". `href` entries are not NAV_CONFIG items. */
export const MORE_LINKS = Object.freeze([
  { id: 'progress', icon: '📈', label: 'Progress', href: '/pages/progress.html' },
  { id: 'journey', icon: '🏝️', label: 'Journey', href: '/pages/journey.html' },
  { id: 'student-weekly-test', icon: '📝', label: 'Weekly Test' },
  { id: 'student-leaderboard', icon: '🏆', label: 'Leaderboard' },
  { id: 'student-monthly-report', icon: '📊', label: 'Report' },
  { id: 'resources', icon: '📚', label: 'Resources', href: '/pages/resources.html' },
]);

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
function tileHtml(href, icon, label) {
  return `<a class="sh-tile" href="${esc(href)}"><span class="art" aria-hidden="true">${icon}</span><span class="nm">${esc(label)}</span></a>`;
}

export function buildPracticeHubHtml(navItems) {
  const byId = new Map((navItems || []).map((i) => [i.id, i]));
  const cards = PRACTICE_MODES.filter((m) => byId.has(m.id)).map((m) => tileHtml(byId.get(m.id).href, m.icon, m.label));
  return cards.length
    ? cards.join('')
    : '<p class="empty-state">No practice is open for you right now. Ask your teacher.</p>';
}

/**
 * "More" cards: Progress, Journey, Weekly Test, Leaderboard, Report and Resources,
 * leaving out pages a feature switch hides. Exported for tests.
 */
export function buildMoreHubHtml(navItems) {
  const byId = new Map((navItems || []).map((i) => [i.id, i]));
  return MORE_LINKS.filter((m) => (m.href ? !isHrefHiddenForStudent(m.href) : byId.has(m.id)))
    .map((m) => tileHtml(m.href || byId.get(m.id).href, m.icon, m.label))
    .join('');
}

/** The student's practice access: from the profile, else fetched (hidden sections such as Flash drop out). */
async function loadPracticeAccess(profile) {
  const own = profile.practice_access || profile.access || null;
  if (own || !profile.id) return own;
  try {
    const [{ fetchStudentEffectiveAccess }, { getSupabase, DemoDB }, { isSupabaseConfigured }, { isDemoMode }] = await Promise.all([
      import('./studentAccess.js'),
      import('./supabaseClient.js'),
      import('./config.js'),
      import('./demoDb.js'),
    ]);
    const supabase = !isDemoMode() && isSupabaseConfigured() ? await getSupabase() : null;
    const res = await fetchStudentEffectiveAccess(profile.id, { supabase, isDemo: isDemoMode(), DemoDB });
    return res?.ok && res.settings ? res.settings : null;
  } catch {
    return null;
  }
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

  const navItems = getRoleNavItems('student', null, await loadPracticeAccess(profile));
  const modes = document.getElementById('practice-modes');
  if (modes) modes.innerHTML = buildPracticeHubHtml(navItems);
  const more = document.getElementById('practice-more');
  if (more) {
    more.innerHTML = buildMoreHubHtml(navItems);
    more.closest('section').hidden = !more.innerHTML;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initPracticePage);
}
