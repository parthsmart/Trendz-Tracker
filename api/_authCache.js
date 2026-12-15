/**
 * Trendz Tracker - small per-instance caches for API auth checks (api/_authCache.js)
 *
 * Every API call used to ask Supabase Auth "who is this token?" and the database
 * "what day is it in India?". Each of those is a line in Supabase's API logs, which
 * count towards the Logs Ingest quota. A warm serverless instance now reuses a
 * verified token for one minute and works out the IST date itself.
 *
 * - Only successful lookups are kept, per Supabase project, for at most 60 seconds
 *   and never past the token's own expiry. Profile/role checks still run every call.
 */

const USER_TTL_MS = 60 * 1000;
const MAX_ENTRIES = 300;
const userCache = new Map();

function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString('utf8'));
    return Number(payload?.exp) > 0 ? Number(payload.exp) * 1000 : 0;
  } catch {
    return 0;
  }
}

/**
 * Same result shape as `supabase.auth.getUser(token)`, reused for up to a minute.
 * @param {{ auth: { getUser: Function } }} supabase
 * @param {string} token
 */
export async function getUserCached(supabase, token) {
  // Only real supabase-js clients (they carry supabaseUrl) are cached; test doubles are not.
  const project = typeof supabase?.supabaseUrl === 'string' ? supabase.supabaseUrl : '';
  if (!project || !token) return supabase.auth.getUser(token);
  const key = `${project}|${token}`;
  const now = Date.now();
  const hit = userCache.get(key);
  if (hit && hit.until > now) return { data: { user: hit.user }, error: null };
  if (hit) userCache.delete(key);

  const res = await supabase.auth.getUser(token);
  const user = res?.data?.user;
  if (user && !res.error) {
    const exp = tokenExpiryMs(token);
    const until = Math.min(now + USER_TTL_MS, exp || now + USER_TTL_MS);
    if (until > now) {
      if (userCache.size >= MAX_ENTRIES) userCache.delete(userCache.keys().next().value);
      userCache.set(key, { user, until });
    }
  }
  return res;
}

/** Today's date in India (YYYY-MM-DD), the same value as the database's today_ist(). */
export function istTodayLocal(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
