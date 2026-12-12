/**
 * Login ID format shared by the site, the API and the tests (migration 58).
 *
 *   students                    <CENTRE_CODE>_<nn>   e.g. BAR_01, BAR_100
 *   staff in a centre           <CENTRE_CODE>_T<nn>  e.g. BAR_T01
 *   owners / directors / admin  TZ_<nn>              e.g. TZ_01
 *
 * In live mode the database hands the numbers out (next_user_code()); these
 * helpers mirror it for demo mode and for showing hints on the forms.
 */

const NETWORK_ROLES = ['owner', 'director', 'admin'];

/** Prefix for a role in a centre, e.g. ('student', 'BAR') -> 'BAR_'. */
export function userCodePrefix(role, centreCode = 'BAR') {
  if (NETWORK_ROLES.includes(role)) return 'TZ_';
  const code = String(centreCode || 'BAR').trim().toUpperCase();
  return `${code}${role === 'student' ? '_' : '_T'}`;
}

/** 'BAR_' + 7 -> 'BAR_07'; at least two digits, more past 99. */
export function formatUserCode(prefix, seq) {
  const n = Math.max(1, Math.floor(Number(seq) || 1));
  return `${prefix}${n < 10 ? '0' : ''}${n}`;
}

/** The next ID after the highest one already used with this prefix. */
export function nextFreeUserCode(prefix, existingCodes = []) {
  const taken = new Set(existingCodes.map((c) => String(c || '').toUpperCase()));
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
  let max = 0;
  for (const code of taken) {
    const m = re.exec(code);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let next = max + 1;
  while (taken.has(formatUserCode(prefix, next))) next += 1;
  return formatUserCode(prefix, next);
}

/** True for an ID in the new format (BAR_01, BAR_T01, TZ_01). */
export function isSimpleUserCode(code) {
  return /^[A-Z0-9]{2,8}_T?\d{2,}$/.test(String(code || '').trim().toUpperCase());
}
