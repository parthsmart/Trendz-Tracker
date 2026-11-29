/**
 * Feature switches on the server (underscore file: not a Vercel function).
 *
 * The owner can switch a feature to 'off' or 'owner_only' (public.feature_flags).
 * API actions that serve a feature ask feature_allowed_for() before doing anything,
 * so a hidden feature cannot be used by calling the API directly.
 *
 * If the check itself cannot run (switches not migrated yet, network error), the
 * action is allowed: the switches must never take a working feature down.
 */

/** /api/drill actions and the feature each one serves. */
export const DRILL_ACTION_FEATURES = Object.freeze({
  duel_create: 'duels',
  live_queue: 'live_duels',
  live_invite: 'live_duels',
  live_rematch: 'live_duels',
  live_ghost: 'ghost_race',
  ghost_options: 'ghost_race',
  royale_join: 'battle_royale',
  tournament_check_in: 'tournaments',
  rush_start: 'rush_mode',
});

export const FEATURE_OFF_MESSAGE = 'This feature is switched off for now.';

/**
 * @param {object} db - Supabase client (service role, or the caller's client)
 * @param {string} key
 * @param {string} userId - an already verified caller
 * @returns {Promise<boolean>}
 */
export async function featureAllowedFor(db, key, userId) {
  if (!key || !db || typeof db.rpc !== 'function') return true;
  try {
    const { data, error } = await db.rpc('feature_allowed_for', { p_key: key, p_user: userId });
    if (!error) return data !== false;
    // A caller-scoped client cannot run feature_allowed_for; ask as the caller instead.
    const fallback = await db.rpc('feature_allowed', { p_key: key });
    if (!fallback?.error) return fallback?.data !== false;
  } catch {
    /* fall through */
  }
  return true;
}

/**
 * Sends 403 and returns true when the action's feature is hidden for this caller.
 */
export async function refuseIfFeatureOff({ action, db, userId, res }) {
  const key = DRILL_ACTION_FEATURES[action];
  if (!key) return false;
  if (await featureAllowedFor(db, key, userId)) return false;
  res.status(403).json({ error: FEATURE_OFF_MESSAGE, code: 'feature_off', feature: key });
  return true;
}
