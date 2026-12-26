/**
 * Trendz Tracker - Practice page controller (js/practiceHub.js)
 *
 * The student dashboard's Practice tile opens this page. It lists every practice mode
 * the student may use. Practice access and feature switches decide
 * which ones are shown, through getRoleNavItems, the same rule as the rest of the nav.
 */

import { getRoleNavItems } from './navConfig.js';
import { uiIcon } from './icons.js';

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
  { id: 'student-national', icon: '🏆', label: 'National Competition' },
  { id: 'student-round-scores', icon: '🎯', label: 'Jr.MCWC' },
]);

/** The daily weak-spot drill, gated by the weak_spot_drills feature switch. */
export const WEAK_SPOTS_HREF = '/pages/skills.html';

/** Ids of the practice modes. */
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
function tileHtml(href, icon, label) {
  return `<a class="sh-tile" href="${esc(href)}"><span class="art" aria-hidden="true">${uiIcon(icon, { size: 28 })}</span><span class="nm">${esc(label)}</span></a>`;
}

export function buildPracticeHubHtml(navItems, { weakSpots = false } = {}) {
  const byId = new Map((navItems || []).map((i) => [i.id, i]));
  const cards = PRACTICE_MODES.filter((m) => byId.has(m.id)).map((m) => tileHtml(byId.get(m.id).href, m.icon, m.label));
  // "Fix my weak spots" (pages/skills.html) has no nav item; it shows while its switch is on.
  if (weakSpots) cards.push(tileHtml(WEAK_SPOTS_HREF, 'repeat', 'Fix my weak spots'));
  return cards.length
    ? cards.join('')
    : '<p class="empty-state">No practice is open for you right now. Ask your teacher.</p>';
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

/** Modes staff do not get: Jr.MCWC needs a student's competition rounds. */
export const STUDENT_ONLY_MODE_IDS = Object.freeze(['student-round-scores']);

/**
 * Nav items for a teacher, head or owner practising for themselves: the student modes
 * the feature switches show to students, without the student-only ones. Exported for tests.
 */
export function staffPracticeNavItems() {
  return getRoleNavItems('student', null, null).filter((i) => !STUDENT_ONLY_MODE_IDS.includes(i.id));
}

async function initPracticePage() {
  const [{ requireAuth }, { PRACTICE_PAGE_ROLES }] = await Promise.all([import('./guard.js'), import('./roles.js')]);
  const profile = await requireAuth([...PRACTICE_PAGE_ROLES]);
  if (!profile) return;

  // The sidebar's Sign out uses this header button.
  document.getElementById('btn-header-logout')?.addEventListener('click', async () => {
    const { logoutUser } = await import('./auth.js');
    await logoutUser();
  });

  const modes = document.getElementById('practice-modes');
  const { isFeatureVisible, comingSoonHtml } = await import('./featureFlags.js');
  if (profile.role !== 'student') {
    // Staff practise for themselves (switch staff_practice): every mode, full access.
    if (!isFeatureVisible('staff_practice', profile)) {
      const main = document.querySelector('main .container');
      if (main) main.innerHTML = comingSoonHtml('staff_practice', profile);
      return;
    }
    const lede = document.getElementById('practice-lede');
    if (lede) lede.textContent = 'Practise any mode for yourself. Every day you practise counts on the Streak leaderboard, next to your students.';
    if (modes) modes.innerHTML = buildPracticeHubHtml(staffPracticeNavItems());
    return;
  }

  const navItems = getRoleNavItems('student', null, await loadPracticeAccess(profile));
  const weakSpots = isFeatureVisible('weak_spot_drills', profile);
  if (modes) modes.innerHTML = buildPracticeHubHtml(navItems, { weakSpots });
}

if (typeof document !== 'undefined') {
  // The dashboard imports PRACTICE_MODE_IDS from here, so only start on the Practice page.
  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('practice-modes')) initPracticePage();
  });
}
