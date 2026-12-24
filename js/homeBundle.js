/**
 * Trendz Tracker - one request for the student home page (js/homeBundle.js)
 *
 * The home page's cards each ask the database for their own data: about 30 requests per
 * visit. With thousands of students that is the biggest cost of the whole site. On the
 * home page only, student_home_bundle() (migration 75) answers all of them at once.
 *
 * The cards did not have to change: startHomeBundle() lets the first
 * `supabase.rpc('<name>')` for each bundled name take its answer from the bundle. The
 * second call for the same name (a refresh after a click) goes to the database as usual,
 * and so does everything when the bundle fails, a part is missing, or it is too old.
 *
 * When the bundle fails because the database is too busy, about 25 requests at once would
 * make it worse. So the page first tries the bundle once more after a short random wait,
 * and if that fails too, the cards ask at random moments over a few seconds.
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
};

/** An answer older than this is not used: the card asks again. */
export const BUNDLE_MAX_AGE_MS = 20 * 1000;

/** Wait before the second try, in ms: random, so that many pages don't come back together. */
const RETRY_WAIT_MS = [500, 2000];
/** After two busy answers, the cards' own requests are spread over this time. */
const SPREAD_MS = 3000;

let active = null; // { parts: Promise<object|null>, at, taken: Set, busy: boolean, pause: Function }

const pauseFor = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** True when the database was too busy or out of reach, not when it said no (sign-in, missing function). */
function isBusy({ error, status }) {
  if (!error) return false;
  return !status || status === 408 || status === 429 || status >= 500;
}

async function askBundle(realRpc) {
  try {
    const { data, error, status } = await realRpc('student_home_bundle');
    if (!error && data && typeof data === 'object') return { parts: data, busy: false };
    return { parts: null, busy: isBusy({ error, status }) };
  } catch {
    return { parts: null, busy: true };
  }
}

/** The bundle's parts, or null after a failure. Notes on `state` whether the database was busy. */
async function loadParts(realRpc, state) {
  let answer = await askBundle(realRpc);
  if (answer.busy) {
    const [least, most] = RETRY_WAIT_MS;
    await state.pause(least + Math.random() * (most - least));
    answer = await askBundle(realRpc);
  }
  state.busy = answer.busy;
  return answer.parts;
}

/** Before a card asks for itself: a random wait when the database is busy, otherwise none. */
async function beforeOwnRequest(state) {
  if (state.busy) await state.pause(Math.random() * SPREAD_MS);
}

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
 * @param {{ pause?: (ms: number) => Promise<void> }} [options] tests pass their own wait
 * @returns {Promise<boolean>} true when a bundle was started
 */
export async function startHomeBundle(supabase, { pause = pauseFor } = {}) {
  if (!supabase?.rpc || !supabase.auth?.getSession || active) return false;
  let me = null;
  try {
    me = (await supabase.auth.getSession())?.data?.session?.user?.id || null;
  } catch {
    me = null;
  }
  if (!me || active) return false;

  const realRpc = supabase.rpc.bind(supabase);
  const state = { parts: null, at: Date.now(), taken: new Set(), busy: false, pause };
  state.parts = loadParts(realRpc, state);
  active = state;

  supabase.rpc = (name, args, options) => {
    const expected = Object.hasOwn(BUNDLED, name) ? BUNDLED[name] : null;
    if (!expected || options || !canTake(name) || !sameArgs(args, expected(me))) return realRpc(name, args, options);
    active.taken.add(name);
    return state.parts.then(async (all) => {
      if (all && name in all) return { data: all[name], error: null };
      await beforeOwnRequest(state);
      return realRpc(name, args);
    });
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
  const state = active;
  state.taken.add(key);
  const all = await state.parts;
  if (Array.isArray(all?.[key])) return all[key];
  await beforeOwnRequest(state);
  return null;
}

/** Tests only. */
export function resetHomeBundle() {
  active = null;
}
