/**
 * Trendz Tracker: friendly leaderboard bands for young levels (shared/leaderboardBands.js)
 *
 * Children in KA-1, KA-2 and KA-3 never see "you are 214th". Wherever a
 * student-facing board would show a position, it shows an encouraging band
 * instead:
 *
 *   🏆 Top 3       (the podium may still show names)
 *   🌟 Top 10%
 *   🚀 Top 25%
 *   💪 Top half
 *   🌱 Growing     (everyone else; never "last", never a low number)
 *
 * Who sees bands (shouldUseBands):
 * - staff (teacher, centre head, director, owner/admin) never do: they always see exact ranks,
 *   and so do official exports and backups (they do not use this module);
 * - a KA student sees bands for every row on every board;
 * - an older student sees exact ranks, except on rows that belong to a KA student.
 *
 * The switch `friendly_bands_young_levels` (default "everyone") turns the whole
 * thing off when set to "off". Pure module: no DOM, works in Node, the browser and api/.
 */

export const FRIENDLY_BANDS_FLAG = 'friendly_bands_young_levels';
export const FRIENDLY_BANDS_FLAG_DEFAULT = 'everyone';

/** The levels that get friendly bands. */
export const YOUNG_LEVELS = Object.freeze(['KA-1', 'KA-2', 'KA-3']);

/** Bands from best to "still growing". `max` is the share of the group (rank / total). */
export const BANDS = Object.freeze([
  Object.freeze({ key: 'top3', icon: '🏆', label: 'Top 3', color: '#B45309', bg: '#FEF3C7', podium: true }),
  Object.freeze({ key: 'top10', icon: '🌟', label: 'Top 10%', color: '#7C3AED', bg: '#EDE9FE', max: 0.10 }),
  Object.freeze({ key: 'top25', icon: '🚀', label: 'Top 25%', color: '#1D4ED8', bg: '#DBEAFE', max: 0.25 }),
  Object.freeze({ key: 'top50', icon: '💪', label: 'Top half', color: '#047857', bg: '#D1FAE5', max: 0.50 }),
  Object.freeze({ key: 'growing', icon: '🌱', label: 'Growing', color: '#4D7C0F', bg: '#ECFCCB' }),
]);

const BY_KEY = new Map(BANDS.map((b) => [b.key, b]));

function squash(value) {
  return String(value ?? '').toLowerCase().replace(/[\s_\-.]+/g, '');
}

/** True for KA-1, KA-2 and KA-3 (any spelling: 'ka1', 'KA 2', 'Ka-3'). */
export function isYoungLevel(level) {
  const key = squash(level);
  return key === 'ka1' || key === 'ka2' || key === 'ka3';
}

/**
 * True when the viewer is staff and must always see exact ranks.
 * Anything that is not plainly a student counts as staff, so a teacher whose
 * profile has no role yet never loses exact ranks.
 */
export function isStaffViewer(profile) {
  if (!profile || typeof profile !== 'object') return false;
  if (profile.is_staff === true || profile.isAdmin === true) return true;
  const role = String(profile.role ?? '').trim().toLowerCase();
  if (!role) return false;
  // teacher, centre_head, director, owner, admin, or any future staff role.
  return role !== 'student';
}

/**
 * Whether the switch allows bands. Accepts the switch value itself
 * ('everyone' | 'off' | true | false) or a flags object keyed by FRIENDLY_BANDS_FLAG.
 * Missing → on (the default is "everyone").
 */
export function friendlyBandsEnabled(flags) {
  let value = flags;
  if (flags && typeof flags === 'object') value = flags[FRIENDLY_BANDS_FLAG];
  if (value === undefined || value === null || value === '') return true;
  if (value === false) return false;
  const v = String(value).trim().toLowerCase();
  return !(v === 'off' || v === 'false' || v === 'nobody' || v === 'none' || v === 'disabled');
}

/**
 * Should this row be shown as a band (true) or an exact rank (false)?
 *
 * @param {{ role?: string, level?: string }|null} viewerProfile - who is looking
 * @param {{ level?: string }|null} [rowProfile] - whose row it is (omit for "the viewer's own row")
 * @param {{ enabled?: boolean, flags?: object }} [options]
 */
// The browser registers the live owner switch here (js/friendlyBands.js); Node and api/ pass flags.
let switchResolver = null;

/** Registers `(viewer) => boolean` that says whether the switch shows bands to this viewer. */
export function setFriendlyBandsSwitch(resolver) {
  switchResolver = typeof resolver === 'function' ? resolver : null;
}

function switchAllows(viewerProfile, options) {
  if (options.enabled !== undefined) return Boolean(options.enabled);
  if (options.flags !== undefined) return friendlyBandsEnabled(options.flags);
  if (!switchResolver) return true;
  try {
    return switchResolver(viewerProfile) !== false;
  } catch {
    return true;
  }
}

export function shouldUseBands(viewerProfile, rowProfile = null, options = {}) {
  const enabled = switchAllows(viewerProfile, options);
  if (!enabled) return false;
  if (isStaffViewer(viewerProfile)) return false;
  if (isYoungLevel(viewerProfile?.level)) return true;
  const row = rowProfile ?? viewerProfile;
  return isYoungLevel(row?.level);
}

/** True when a young viewer should get bands on the whole board. */
export function boardUsesBands(viewerProfile, options = {}) {
  return shouldUseBands(viewerProfile, viewerProfile, options) && isYoungLevel(viewerProfile?.level);
}

/**
 * The friendly band for `rank` out of `total` people on the board.
 * Rank 1–3 is always the podium. Unknown or bad input is "Growing", never an error.
 *
 * @param {number|string} rank - 1 is best
 * @param {number|string} [total] - how many are in the group; unknown → only Top 3 / Growing
 * @returns {{ key: string, icon: string, label: string, color: string, bg: string, podium: boolean, order: number }}
 */
export function toFriendlyBand(rank, total) {
  const r = Math.floor(Number(rank));
  const t = Math.floor(Number(total));
  const pick = (key) => {
    const b = BY_KEY.get(key);
    return { ...b, podium: Boolean(b.podium), order: BANDS.indexOf(b) };
  };
  if (!Number.isFinite(r) || r < 1) return pick('growing');
  if (r <= 3) return pick('top3');
  if (!Number.isFinite(t) || t < 1) return pick('growing');
  const share = r / Math.max(t, r);
  for (const b of BANDS) {
    if (b.max !== undefined && share <= b.max) return pick(b.key);
  }
  return pick('growing');
}

/** A band by key ('top3', 'top10', 'top25', 'top50', 'growing'), e.g. from an API row. */
export function bandByKey(key) {
  const b = BY_KEY.get(String(key ?? ''));
  return b ? { ...b, podium: Boolean(b.podium), order: BANDS.indexOf(b) } : toFriendlyBand(0);
}

/** "🚀 Top 25%" */
export function bandText(band) {
  const b = band && band.key ? band : toFriendlyBand(0);
  return `${b.icon} ${b.label}`;
}

/** "You're in the 🚀 Top 25%!" / "You're 🌱 Growing. Keep practising!" */
export function bandSentence(band) {
  const b = band && band.key ? band : toFriendlyBand(0);
  if (b.key === 'growing') return `You're ${b.icon} Growing. Keep practising!`;
  return `You're in the ${b.icon} ${b.label}!`;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/** A small coloured chip for a band (inline styles, so it works on every page). */
export function bandChipHtml(band, { small = false } = {}) {
  const b = band && band.key ? band : toFriendlyBand(0);
  const pad = small ? '1px 7px' : '2px 9px';
  const size = small ? '11px' : '12px';
  return `<span class="fb-chip fb-${esc(b.key)}" data-band="${esc(b.key)}" style="display:inline-flex;align-items:center;gap:4px;padding:${pad};border-radius:999px;background:${b.bg};color:${b.color};font-weight:700;font-size:${size};white-space:nowrap;line-height:1.5;"><span aria-hidden="true">${b.icon}</span>${esc(b.label)}</span>`;
}

/**
 * Groups rank-ordered rows into band sections, best first, dropping empty bands.
 * @template T
 * @param {T[]} rows
 * @param {number} total
 * @param {(row: T) => number} [getRank]
 * @returns {Array<{ band: ReturnType<typeof toFriendlyBand>, rows: T[] }>}
 */
export function groupRowsByBand(rows, total, getRank = (row) => row?.rank) {
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const band = toFriendlyBand(getRank(row), total);
    if (!groups.has(band.key)) groups.set(band.key, { band, rows: [] });
    groups.get(band.key).rows.push(row);
  }
  return [...groups.values()].sort((a, b) => a.band.order - b.band.order);
}

/**
 * Replaces exact rank fields with a band for rows a viewer must not see as numbers.
 * Used by api/ handlers before returning other students' rows to a student.
 * Staff viewers get the rows back unchanged.
 *
 * @param {Array<object>} rows
 * @param {{ role?: string, level?: string }} viewer
 * @param {{ total?: number, rankField?: string, levelField?: string, enabled?: boolean, keepOwnRank?: boolean }} [options]
 */
export function bandRowsForViewer(rows, viewer, options = {}) {
  const { total, rankField = 'rank', levelField = 'level', enabled, keepOwnRank = false } = options;
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    if (!shouldUseBands(viewer, { level: row[levelField] }, { enabled })) return row;
    const rank = Number(row[rankField]);
    const band = toFriendlyBand(rank, total);
    const out = { ...row, band: band.key };
    // Top 3 keep their podium place; everyone else loses the number.
    if (!(band.podium || (keepOwnRank && row.is_me))) out[rankField] = null;
    return out;
  });
}

// ---- Personal improvement ("+3 places this week", "New personal best!") --------------------

/** Monday (YYYY-MM-DD) of the week `date` falls in, in local time. */
export function weekKeyFor(date = new Date()) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Pure update of a remembered position for one board.
 * Returns the new memory and how the child did, without ever reporting a drop.
 *
 * @param {{ week?: string, weekStart?: number, best?: number }|null} memory
 * @param {number} rank - this visit's rank (1 is best)
 * @param {string} weekKey
 * @returns {{ memory: { week: string, weekStart: number, best: number }, placesUp: number, newBest: boolean }}
 */
export function trackImprovement(memory, rank, weekKey) {
  const r = Math.floor(Number(rank));
  const prev = memory && typeof memory === 'object' ? memory : {};
  if (!Number.isFinite(r) || r < 1) {
    return { memory: { week: prev.week || weekKey, weekStart: prev.weekStart || 0, best: prev.best || 0 }, placesUp: 0, newBest: false };
  }
  const sameWeek = prev.week === weekKey && Number(prev.weekStart) > 0;
  const weekStart = sameWeek ? Number(prev.weekStart) : r;
  const hadBest = Number(prev.best) > 0;
  const newBest = hadBest && r < Number(prev.best);
  const best = hadBest ? Math.min(Number(prev.best), r) : r;
  return {
    memory: { week: weekKey, weekStart, best },
    placesUp: Math.max(0, weekStart - r),
    newBest,
  };
}

/** "⬆️ +3 places this week" / "⭐ New personal best!" / "" (never negative). */
export function improvementLine({ placesUp = 0, newBest = false } = {}) {
  const parts = [];
  if (placesUp > 0) parts.push(`⬆️ +${placesUp} ${placesUp === 1 ? 'place' : 'places'} this week`);
  if (newBest) parts.push('⭐ New personal best!');
  return parts.join(' · ');
}

/**
 * Reads and writes the remembered position in `storage` (localStorage), keyed per student and board.
 * Never throws (private mode, blocked storage).
 */
export function rememberBoardPosition(storage, { studentId, boardKey, rank, now = new Date() }) {
  const key = `trendz.fb.${studentId || 'me'}.${boardKey}`;
  let memory = null;
  try {
    memory = JSON.parse(storage?.getItem?.(key) || 'null');
  } catch {
    memory = null;
  }
  const result = trackImprovement(memory, rank, weekKeyFor(now));
  try {
    storage?.setItem?.(key, JSON.stringify(result.memory));
  } catch {
    /* storage unavailable: just skip the memory */
  }
  return result;
}

const MEDALS = ['🥇', '🥈', '🥉'];

/**
 * The place HTML for one row: the exact rank (`exactHtml`, already escaped) when the viewer
 * may see it, otherwise a medal for the top 3 or a band chip.
 *
 * @param {object|null} viewer - the viewer's profile ({ role, level })
 * @param {{ rank: number, total?: number|null, level?: string|null }} place - row's rank, group size, row's level
 * @param {string} exactHtml - what staff and older students see, e.g. `#12`
 * @param {{ small?: boolean, enabled?: boolean }} [options]
 */
export function rankOrBandHtml(viewer, place, exactHtml, options = {}) {
  const level = place?.level ?? viewer?.level ?? null;
  if (!shouldUseBands(viewer, { level }, { enabled: options.enabled })) return exactHtml;
  const band = toFriendlyBand(place?.rank, place?.total);
  if (band.podium) {
    const medal = MEDALS[Math.max(0, Math.min(2, Math.floor(Number(place?.rank)) - 1))];
    return `<span class="fb-medal" role="img" aria-label="Top 3">${medal}</span>`;
  }
  return bandChipHtml(band, { small: options.small !== false });
}

/** "in the 🚀 Top 25%" or, for the last band, just "🌱 Growing", so sentences read well. */
export function inBandPhrase(band) {
  const b = band && band.key ? band : bandByKey('growing');
  return b.key === 'growing' ? bandText(b) : `in the ${bandText(b)}`;
}

/** Plain-text version of rankOrBandHtml, for titles and sentences: "#12" or "🚀 Top 25%". */
export function rankOrBandText(viewer, place, exactText, options = {}) {
  const level = place?.level ?? viewer?.level ?? null;
  if (!shouldUseBands(viewer, { level }, { enabled: options.enabled })) return exactText;
  return bandText(toFriendlyBand(place?.rank, place?.total));
}
