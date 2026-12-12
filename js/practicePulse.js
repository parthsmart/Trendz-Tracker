/**
 * Trendz Tracker - practice pulse for staff homes (js/practicePulse.js)
 *
 * practice_pulse() (migration 65) says, per student, whether they practised today,
 * on how many days in the last 7 days and in the 7 days before. The head and owner
 * homes turn that into one line: "16 practised this week, up from 14".
 */

/**
 * Counts for active students (optionally only `ids`).
 * @param {{students?: Array<{id: string, active?: boolean, today?: boolean, this_week?: number, last_week?: number}>}|null} pulse
 * @param {{ids?: Set<string>|null}} [opts]
 * @returns {{thisWeek: number, lastWeek: number, active: number, today: number, change: number}|null}
 */
export function weekPulse(pulse, { ids = null } = {}) {
  if (!pulse || !Array.isArray(pulse.students)) return null;
  const list = pulse.students.filter((s) => s && s.active !== false && (!ids || ids.has(s.id)));
  const thisWeek = list.filter((s) => Number(s.this_week) > 0).length;
  const lastWeek = list.filter((s) => Number(s.last_week) > 0).length;
  return {
    thisWeek,
    lastWeek,
    active: list.length,
    today: list.filter((s) => s.today === true).length,
    change: thisWeek - lastWeek,
  };
}

/** "up from 14 the week before" / "down from …" / "same as the week before". */
export function weekPulseText(p) {
  if (!p) return '';
  if (p.change > 0) return `up from ${p.lastWeek} the week before`;
  if (p.change < 0) return `down from ${p.lastWeek} the week before`;
  return 'same as the week before';
}

/** practice_pulse() through the Supabase client, or null when it is not on the server yet. */
export async function loadPracticePulse(supabase, centreId = null) {
  if (!supabase?.rpc) return null;
  try {
    const { data, error } = await supabase.rpc('practice_pulse', centreId ? { p_centre: centreId } : {});
    return error ? null : data;
  } catch {
    return null;
  }
}

/**
 * One line for a staff home: "16 of 28 students practised this week, up from 14 the week before."
 * @param {{thisWeek: number, lastWeek: number, active: number, change: number}} p
 */
export function weekPulseHtml(p) {
  if (!p) return '';
  const tone = p.change > 0 ? 'up' : p.change < 0 ? 'down' : 'same';
  const arrow = p.change > 0 ? '▲' : p.change < 0 ? '▼' : '=';
  return `<span class="pn-pulse-arrow is-${tone}" aria-hidden="true">${arrow}</span>`
    + `<span><b class="num">${p.thisWeek}</b> of <span class="num">${p.active}</span> students practised this week, `
    + `<span class="pn-pulse-change is-${tone}">${weekPulseText(p)}</span>.</span>`;
}
