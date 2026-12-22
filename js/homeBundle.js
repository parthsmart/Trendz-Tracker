/**
 * Trendz Tracker - one request for the student home page (js/homeBundle.js)
 *
 * The home page's cards each ask the database for their own data: about 30 requests per
 * visit. With thousands of students that is the biggest cost of the whole site. On the
 * home page only, student_home_bundle() (migration 76) answers all of them at once.
 *
 * The cards did not have to change: startHomeBundle() lets the first
 * `supabase.rpc('<name>')` for each bundled name take its answer from the bundle. The
 * second call for the same name (a refresh after a click) goes to the database as usual,
 * and so does everything when the bundle fails, a part is missing, or it is too old.
 */

/** Bundled functions, with the only arguments the bundle was built for. */
const BUNDLED = {
  feature_flags_list: () => ({}),
  my_centre_status: () => ({}),
  my_preferences: () => ({}),
  today_ist: () => ({}),
  get_student_effective_access: (me) => ({ p_student_id: me }),
  my_account_status: () => ({}),
  get_eligible_live_classes_for_student: (me) => ({ p_student_id: me }),
  streak_for: (me) => ({ p_student: me }),
  todo_for: (me) => ({ p_student: me }),
  my_xp_summary: (me) => ({ p_student: me }),
  arena_summary: () => ({}),
  star_of_month: () => ({}),
  my_live_duels: () => ({}),
  social_home: () => ({}),
  social_feed: () => ({ p_scope: 'level', p_before: null, p_limit: 5 }),
  my_weekly_tests: () => ({}),
  my_notifications: () => ({}),
  my_duels: () => ({}),
  homework_auto_credit: () => ({}),
  duel_lobby: () => ({ p_busy: false, p_list: true, p_ids: null }),
};

/** An answer older than this is not used: the card asks again. */
export const BUNDLE_MAX_AGE_MS = 20 * 1000;

let active = null; // { parts: Promise<object|null>, at, taken: Set }

function sameArgs(a, b) {
  const x = a || {};
  const y = b || {};
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
}

function canTake(name) {
  return Boolean(active) && !active.taken.has(name) && Date.now() - active.at < BUNDLE_MAX_AGE_MS;
}

/**
 * Starts the bundle and serves the first call of each bundled function from it.
 * Call once, before the page's cards load. Does nothing when nobody is signed in.
 * @param {{ rpc: Function, auth: { getSession: Function } }} supabase
 * @returns {Promise<boolean>} true when a bundle was started
 */
export async function startHomeBundle(supabase) {
  if (!supabase?.rpc || !supabase.auth?.getSession || active) return false;
  let me = null;
  try {
    me = (await supabase.auth.getSession())?.data?.session?.user?.id || null;
  } catch {
    me = null;
  }
  if (!me || active) return false;

  const realRpc = supabase.rpc.bind(supabase);
  const parts = Promise.resolve(realRpc('student_home_bundle'))
    .then(({ data, error }) => (!error && data && typeof data === 'object' ? data : null))
    .catch(() => null);
  active = { parts, at: Date.now(), taken: new Set() };

  supabase.rpc = (name, args, options) => {
    const expected = Object.hasOwn(BUNDLED, name) ? BUNDLED[name] : null;
    if (!expected || options || !canTake(name) || !sameArgs(args, expected(me))) return realRpc(name, args, options);
    active.taken.add(name);
    return parts.then((all) => (all && name in all ? { data: all[name], error: null } : realRpc(name, args)));
  };
  return true;
}

/**
 * Rows of a bundled table read ('homework_completions', 'results', ...), once.
 * Resolves to null when there is no bundle, so the caller runs its own query.
 */
export async function takeHomeRows(table) {
  const key = `table:${table}`;
  if (!canTake(key)) return null;
  active.taken.add(key);
  const all = await active.parts;
  return Array.isArray(all?.[key]) ? all[key] : null;
}

/** Tests only. */
export function resetHomeBundle() {
  active = null;
}
