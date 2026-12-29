/**
 * Feature switches: registry and pure decisions (shared by the site and tests).
 *
 * The owner sets each key to one of:
 *   'everyone'   shown to everybody who could see it before
 *   'owner_only' shown only to the owner, with a "Preview" tag
 *   'beta'       shown to the owner (with a "Beta" tag) and to the students and centres
 *                the owner picked. Only the owner's browser ever sees this word: for
 *                everyone else the database answers 'everyone' or 'off' (migration 82)
 *   'off'        hidden from everybody
 *
 * The database (public.feature_flags, migration NN_feature_flags.sql) holds the live
 * state. FEATURE_REGISTRY holds the defaults used before the switches have loaded, or
 * if they cannot load, plus the pages each key guards. To add a feature, see
 * docs/feature-flags.md.
 */

export const FEATURE_STATES = Object.freeze(['everyone', 'owner_only', 'beta', 'off']);

/**
 * key: same as the database row. paths: pages that show "Coming soon" when the
 * feature is hidden. Blocks inside pages use data-feature="key" in their markup.
 * assigned: true keeps the pages open for a link from a task, homework, duel or student
 * record (see ASSIGNED_PARAMS), so work a teacher has set can still be done.
 */
export const FEATURE_REGISTRY = Object.freeze([
  { key: 'live_classes', label: 'Live classes', group: 'Classes', default: 'everyone', paths: ['/pages/my-live-classes.html', '/pages/live-room.html', '/pages/live-classes.html'] },
  { key: 'homework', label: 'Homework', group: 'Classes', default: 'everyone', paths: ['/pages/homework.html'] },
  { key: 'weekly_tests', label: 'Weekly tests', group: 'Classes', default: 'everyone', paths: ['/pages/weekly-test.html'] },
  { key: 'resources', label: 'Resources', group: 'Classes', default: 'everyone', paths: ['/pages/resources.html'] },
  { key: 'leaderboard', label: 'Leaderboard', group: 'Results', default: 'everyone', paths: ['/pages/leaderboard.html'] },
  { key: 'monthly_report', label: 'Monthly report', group: 'Results', default: 'everyone', paths: ['/pages/monthly-report.html'] },
  { key: 'live_duels', label: 'Live duels', group: 'Play', default: 'everyone', paths: ['/pages/live-duel.html'] },
  { key: 'ghost_race', label: 'Ghost race', group: 'Play', default: 'everyone', paths: [] },
  { key: 'battle_royale', label: 'Battle royale', group: 'Play', default: 'everyone', paths: [] },
  { key: 'tournaments', label: 'Tournaments', group: 'Play', default: 'everyone', paths: [] },
  { key: 'open_matchmaking', label: 'Open matchmaking', group: 'Play', default: 'everyone', paths: [] },
  { key: 'duels', label: 'Challenge duels', group: 'Play', default: 'everyone', paths: ['/pages/duels.html'] },
  { key: 'leagues', label: 'Leagues', group: 'Play', default: 'everyone', paths: ['/pages/arena.html'] },
  { key: 'avatar_store', label: 'Avatar store and chests', group: 'Rewards', default: 'everyone', paths: ['/pages/store.html'] },
  { key: 'class_perks', label: 'Class perks for coins', group: 'Rewards', default: 'owner_only', paths: [] },
  { key: 'collectible_cards', label: 'Collectible cards', group: 'Rewards', default: 'everyone', paths: [] },
  { key: 'store_extras', label: 'Store extras', group: 'Rewards', default: 'everyone', paths: [] },
  { key: 'friends_feed', label: 'Friends and class feed', group: 'Social', default: 'everyone', paths: ['/pages/friends.html'] },
  { key: 'achievement_sharing', label: 'Share cards and certificates', group: 'Social', default: 'owner_only', paths: [] },
  { key: 'achievement_alerts', label: 'Achievement alerts for staff', group: 'Social', default: 'owner_only', paths: [] },
  { key: 'journey_map', label: 'Journey and mascot', group: 'World', default: 'everyone', paths: ['/pages/journey.html'] },
  { key: 'seasons', label: 'Seasons', group: 'World', default: 'everyone', paths: [] },
  { key: 'basics', label: 'Basics', group: 'Practice', default: 'everyone', paths: ['/pages/basics.html'], assigned: true },
  { key: 'flash_anzan', label: 'Flash Anzan', group: 'Practice', default: 'everyone', paths: ['/pages/flash.html'], assigned: true },
  { key: 'elements', label: 'Elements', group: 'Practice', default: 'everyone', paths: ['/pages/elements.html', '/pages/element-drill.html'], assigned: true },
  { key: 'simple_practice', label: 'Simple', group: 'Practice', default: 'everyone', paths: ['/pages/simple.html'] },
  { key: 'jr_mcwc', label: 'Jr.MCWC', group: 'Practice', default: 'everyone', paths: ['/pages/round-scores.html'], assigned: true },
  { key: 'memoriad', label: 'Memoriad', group: 'Practice', default: 'everyone', paths: ['/pages/memoriad.html', '/pages/memoriad-play.html'] },
  { key: 'excel_main_round', label: 'Excel-style Jr.MCWC', group: 'Practice', default: 'everyone', paths: [] },
  { key: 'oral_rounds', label: 'Calling rounds', group: 'Practice', default: 'everyone', paths: ['/pages/oral-rounds.html'] },
  { key: 'weekly_test_practice', label: 'Weekly-test practice', group: 'Practice', default: 'everyone', paths: [] },
  { key: 'progress', label: 'Progress', group: 'Practice', default: 'everyone', paths: ['/pages/progress.html'] },
  { key: 'staff_practice', label: 'Staff practice', group: 'Practice', default: 'everyone', paths: [] },
  { key: 'national_practice', label: 'National Competition practice', group: 'Practice', default: 'owner_only', paths: ['/pages/national.html'] },
  { key: 'own_tasks', label: 'Own daily tasks (Grandmaster)', group: 'Practice', default: 'everyone', paths: [] },
  { key: 'sound_music', label: 'Sound and music', group: 'Comfort', default: 'everyone', paths: [] },
  { key: 'friendly_bands_young_levels', label: 'Friendly leaderboard bands (KA)', group: 'Comfort', default: 'everyone', paths: [] },
  { key: 'dash_live_duels', label: 'Live duels card', group: 'Home blocks', default: 'everyone', paths: [] },
  { key: 'dash_my_xp', label: 'My XP', group: 'Home blocks', default: 'everyone', paths: [] },
  { key: 'dash_my_day', label: 'My Day', group: 'Home blocks', default: 'everyone', paths: [] },
  { key: 'dash_class_card', label: 'Class card', group: 'Home blocks', default: 'everyone', paths: [] },
  { key: 'dash_daily_challenge', label: 'Daily challenge', group: 'Home blocks', default: 'everyone', paths: [] },
  { key: 'dash_stars', label: 'Stars of the month', group: 'Home blocks', default: 'everyone', paths: [] },
  { key: 'night_owl', label: 'Night-owl mode (10 pm to 5 am)', group: 'Comfort', default: 'owner_only', paths: [] },
  { key: 'parents_sunday', label: 'Sunday parents card (English + Hindi)', group: 'Social', default: 'owner_only', paths: [] },
  { key: 'auto_pause_idle', label: 'Pause idle students', group: 'Students', default: 'off', paths: [] },
  // Being built now: only the owner sees them until switched to everyone.
  { key: 'fees', label: 'Fees (UPI)', group: 'Fees', default: 'owner_only', paths: ['/pages/fees.html'] },
  { key: 'fee_due_banner', label: 'Fee due banner', group: 'Fees', default: 'off', paths: [] },
  { key: 'homework_auto', label: 'Homework ticks itself off', group: 'Practice', default: 'owner_only', paths: [] },
  { key: 'weak_spot_drills', label: 'Weak-spot drills', group: 'Coming soon', default: 'owner_only', paths: ['/pages/skills.html'] },
  { key: 'skill_heatmap', label: 'Skill heatmap', group: 'Coming soon', default: 'owner_only', paths: [] },
  { key: 'exam_readiness', label: 'Exam readiness', group: 'Coming soon', default: 'owner_only', paths: [] },
  { key: 'rush_mode', label: 'Rush mode', group: 'Coming soon', default: 'owner_only', paths: ['/pages/rush.html'] },
  { key: 'virtual_abacus', label: 'Virtual abacus', group: 'Coming soon', default: 'owner_only', paths: ['/pages/abacus.html'] },
]);

const BY_KEY = new Map(FEATURE_REGISTRY.map((f) => [f.key, f]));

/** Switches that act on all students at once in the database, so they cannot be in beta. */
export const NO_BETA_KEYS = Object.freeze(['auto_pause_idle']);

/** Query parameters of links that come from a task, homework, duel or student record. */
const ASSIGNED_PARAMS = ['homework_id', 'todo_task_id', 'task', 'student_id', 'resultId', 'roundId'];

/** Does this link open work a teacher has set, on a page that stays open for it? */
export function isAssignedLink(key, search) {
  if (!featureInfo(key)?.assigned || !search) return false;
  const params = new URLSearchParams(search);
  return ASSIGNED_PARAMS.some((p) => params.get(p));
}

export function featureInfo(key) {
  return BY_KEY.get(key) || null;
}

export function isValidState(state) {
  return FEATURE_STATES.includes(state);
}

/** Registry defaults as { key: state }. */
export function defaultFlags() {
  const out = {};
  for (const f of FEATURE_REGISTRY) out[f.key] = f.default;
  return out;
}

/**
 * Turns feature_flags_list() rows (or a { key: state } object) into { key: state },
 * starting from the registry defaults. Bad states are ignored.
 */
export function normalizeFlags(input) {
  const out = defaultFlags();
  if (Array.isArray(input)) {
    for (const row of input) {
      if (row && typeof row.key === 'string' && isValidState(row.state)) out[row.key] = row.state;
    }
  } else if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) if (isValidState(v)) out[k] = v;
  }
  return out;
}

/** Owner = role owner, or legacy admin, before or after normalizeProfileRole(). */
export function isOwnerProfile(profile) {
  if (!profile) return false;
  const real = profile.network_role || profile.role;
  return real === 'owner' || real === 'admin';
}

/** State of a key; unknown keys are 'everyone' so unregistered pages keep working. */
export function featureState(flags, key) {
  const s = flags && flags[key];
  if (isValidState(s)) return s;
  return featureInfo(key)?.default || 'everyone';
}

/** May this profile see the feature? */
export function isVisibleFor(key, profile, flags) {
  const state = featureState(flags, key);
  if (state === 'everyone') return true;
  if (state === 'owner_only' || state === 'beta') return isOwnerProfile(profile);
  return false;
}

/** True when the owner sees this and most people do not (show "Preview" or "Beta"). */
export function isPreviewFor(key, profile, flags) {
  return ['owner_only', 'beta'].includes(featureState(flags, key)) && isOwnerProfile(profile);
}

function cleanPath(pathname) {
  let p = String(pathname || '').split('?')[0].split('#')[0];
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  if (/^\/pages\/[^/.]+$/.test(p)) p += '.html'; // clean URLs (/pages/store)
  return p;
}

/** The feature that guards a page, or null. */
export function featureForPath(pathname) {
  const p = cleanPath(pathname);
  for (const f of FEATURE_REGISTRY) if (f.paths.some((x) => p.endsWith(x))) return f.key;
  return null;
}

/** Keys hidden from this profile. */
export function hiddenKeys(profile, flags) {
  const keys = new Set([...FEATURE_REGISTRY.map((f) => f.key), ...Object.keys(flags || {})]);
  return [...keys].filter((k) => !isVisibleFor(k, profile, flags));
}

/* --------------------------------------------------------------------------
 * Snapshot for synchronous readers (navigation, tiles). Set by js/featureFlags.js
 * once the switches are known; while it is null nothing is filtered.
 * ------------------------------------------------------------------------ */
let snapshot = null;

export function setFeatureSnapshot(flags) {
  snapshot = flags ? normalizeFlags(flags) : null;
}

export function getFeatureSnapshot() {
  return snapshot;
}

/** Is a link hidden from a student by the current snapshot? (Students are never owners.) */
export function isHrefHiddenForStudent(href) {
  if (!snapshot || !href) return false;
  const key = featureForPath(href);
  return Boolean(key) && featureState(snapshot, key) !== 'everyone';
}
