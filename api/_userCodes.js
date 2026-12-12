/**
 * Trendz Tracker — login IDs for new people (api/_userCodes.js)
 * Internal server-only module (prefixed with _ so Vercel does not count it as a function).
 *
 * Login IDs are handed out by the database (migration 58, next_user_code()):
 *   students                    <CENTRE_CODE>_<nn>   e.g. BAR_01
 *   staff in a centre           <CENTRE_CODE>_T<nn>  e.g. BAR_T01
 *   owners / directors / admin  TZ_<nn>              e.g. TZ_01
 * The counter is taken under a row lock, so two people added at once never get
 * the same ID. Nobody types an ID any more; any code sent by the browser is ignored.
 */

import { isSimpleUserCode } from '../shared/userCodes.js';

/** The sign-in email made from a login ID. */
export function loginEmailForCode(code) {
  return `${String(code).trim().toLowerCase()}@trendz.local`;
}

/**
 * Takes the next login ID for a person with this role in this centre.
 * @param {object} admin service-role Supabase client
 * @param {string} role the role the person will have
 * @param {string|null} centreId null = the default centre (network roles: no centre)
 * @returns {Promise<string>}
 */
export async function nextUserCode(admin, role, centreId = null) {
  const { data, error } = await admin.rpc('next_user_code', { p_role: role, p_centre: centreId || null });
  const code = typeof data === 'string' ? data.trim().toUpperCase() : '';
  if (error || !isSimpleUserCode(code)) {
    if (error) console.error('[next_user_code]', error.message);
    const err = new Error('Could not make a login ID. Try again.');
    err.statusCode = 500;
    throw err;
  }
  return code;
}
