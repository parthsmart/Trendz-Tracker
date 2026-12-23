/**
 * Trendz Tracker - short-lived cache for read-only RPCs (js/rpcCache.js)
 *
 * Every page load used to repeat the same small lookups (today's IST date, the
 * student's practice access, the centre status, saved settings). Each request is a
 * line in Supabase's API logs, and those logs count towards the plan's Logs Ingest
 * quota. This cache keeps a successful answer in sessionStorage for a short time, so
 * moving between pages in one tab reuses it, and joins calls made at the same time.
 *
 * - Only successful answers are kept; errors are never cached.
 * - Used for display and navigation only. The database still checks every write.
 * - Cleared on sign-out and after profile edits (profileCache.clearProfileCache).
 */

const PREFIX = 'tt_rpc_cache_v1:';
const inflight = new Map();

function store() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

/** Builds the storage key for an RPC call. `scope` separates users sharing a tab. */
export function rpcCacheKey(fn, args, scope = '') {
  return `${PREFIX}${fn}:${scope}:${args === undefined ? '' : JSON.stringify(args)}`;
}

function read(key, ttlMs) {
  try {
    const raw = store()?.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || typeof entry.at !== 'number' || Date.now() - entry.at >= ttlMs || Date.now() < entry.at) return null;
    return entry;
  } catch {
    return null;
  }
}

function write(key, data) {
  try {
    store()?.setItem(key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    // Private mode or full storage: just skip caching.
  }
}

/**
 * Calls `supabase.rpc(fn, args)` unless a fresh answer is cached.
 * Resolves to `{ data, error }` like supabase-js. Never caches an error.
 * @param {{ rpc: Function }} supabase
 * @param {string} fn
 * @param {object} [args]
 * @param {{ ttlMs: number, scope?: string, force?: boolean }} opts
 */
export async function cachedRpc(supabase, fn, args, { ttlMs, scope = '', force = false } = {}) {
  const key = rpcCacheKey(fn, args, scope);
  if (!force) {
    const hit = read(key, ttlMs);
    if (hit) return { data: hit.data, error: null };
    if (inflight.has(key)) return inflight.get(key);
  }
  const call = (async () => {
    try {
      const res = await (args === undefined ? supabase.rpc(fn) : supabase.rpc(fn, args));
      if (res && !res.error) write(key, res.data);
      return { data: res?.data ?? null, error: res?.error ?? null };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, call);
  return call;
}

/** Forgets cached answers for one RPC name, or all of them when no name is given. */
export function clearCachedRpc(fn = '') {
  const s = store();
  if (!s) return;
  try {
    const match = fn ? `${PREFIX}${fn}:` : PREFIX;
    const keys = [];
    for (let i = 0; i < s.length; i += 1) {
      const k = s.key(i);
      if (k && k.startsWith(match)) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
  } catch {
    // ignore
  }
  for (const k of [...inflight.keys()]) {
    if (!fn || k.startsWith(`${PREFIX}${fn}:`)) inflight.delete(k);
  }
}

/** today_ist() is the same for everyone and changes once a day. */
export const TODAY_IST_TTL_MS = 5 * 60 * 1000;

/** Cached `today_ist()`. Resolves to `{ data, error }`. */
export function cachedTodayIst(supabase) {
  return cachedRpc(supabase, 'today_ist', undefined, { ttlMs: TODAY_IST_TTL_MS });
}

/**
 * Leaderboards and Highest Records change slowly and are opened again and again (every tab
 * and filter is a request). The answer is kept for a minute, and dropped as soon as this
 * student may have scored, so their own result always shows on the next look.
 */
export const BOARD_TTL_MS = 60 * 1000;
const BOARD_RPCS = ['leaderboard', 'practice_highest_records'];

/** A board RPC, cached per signed-in user. Resolves to `{ data, error }`. */
export function cachedBoardRpc(supabase, fn, args, userId) {
  if (!userId) return supabase.rpc(fn, args);
  return cachedRpc(supabase, fn, args, { ttlMs: BOARD_TTL_MS, scope: String(userId) });
}

export function clearBoardCache() {
  BOARD_RPCS.forEach((fn) => clearCachedRpc(fn));
}

const SCORING_PAGE = /\/(basics-practice|flash|element-drill|memoriad-play|rush|simple|oral-rounds|round-scores|weekly-test|weekly-tests|live-duel|duels|arena|student-detail|review|fair-play|import|attendance)(\.html)?$/;

/** True for pages where a score can be saved or changed. */
export function isScoringPage(pathname) {
  return SCORING_PAGE.test(String(pathname || ''));
}

/** Leaving a page where a score can change forgets the boards. Called by requireAuth. */
export function forgetBoardsAfterScoring(win = typeof window !== 'undefined' ? window : null) {
  if (!win?.addEventListener || !isScoringPage(win.location?.pathname)) return;
  win.addEventListener('pagehide', clearBoardCache);
}
