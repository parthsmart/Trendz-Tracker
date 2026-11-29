/**
 * Trendz Tracker - Record source rule (js/recordSource.js)
 *
 * Highest records and personal bests only count practice completed on the website.
 * Scores logged offline (typed by a student or teacher, imported, paper scores) are
 * kept and shown in history and staff reports as "Logged offline", but never count
 * toward a best or a record board.
 *
 * The server enforces the same rule (practice_highest_records, xp_from_result).
 * These helpers keep the client's own "your best" displays in line with it.
 */

export const OFFLINE_SOURCE_LABEL = 'Logged offline';
export const WEBSITE_SOURCE_LABEL = 'Recorded by site';

/**
 * True only when a score row carries proof that it was practised on the website:
 * an explicit website source ('site' for results, 'online' for Simple practice) or a
 * drill session id. Rows without proof are treated as offline.
 * @param {Record<string, any>|null|undefined} row
 * @returns {boolean}
 */
export function isWebsitePracticeRow(row) {
  if (!row || typeof row !== 'object') return false;
  const source = String(row.source ?? '').trim().toLowerCase();
  if (source === 'site' || source === 'online') return true;
  if (source) return false; // 'typed', 'offline' or anything else is offline.
  const sessionId =
    (row.settings && typeof row.settings === 'object' && row.settings.session_id) || row.session_id;
  return typeof sessionId === 'string' && sessionId.trim() !== '';
}

/** Keeps only website-practice rows. */
export function websitePracticeRows(rows) {
  return Array.isArray(rows) ? rows.filter(isWebsitePracticeRow) : [];
}
