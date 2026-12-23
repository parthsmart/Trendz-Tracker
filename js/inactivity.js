/**
 * Trendz Tracker - pausing idle students (js/inactivity.js)
 *
 * Migration 63 pauses (deactivates) a student who has not practised for 7 days; their
 * teacher switches them back on. This module holds the wording and the small calls the
 * login page, the student home and the Students page share. Pure helpers are exported
 * for tests; nothing here writes to the database.
 */

/** Days left at or below which staff lists and the student home show a warning. */
export const WARN_DAYS = 3;

/** Message shown on the login page when the account is inactive. */
export function loginMessageFor(status) {
  if (status && status.reason === 'inactivity') {
    const days = Number(status.idle_days) || 7;
    return `Your account was paused because you did not practise for ${days} days. Please ask your teacher to switch it back on.`;
  }
  return 'Your account is deactivated. Please contact your Trendz Abacus teacher.';
}

/** "Practise today" nudge for the student home; '' when no nudge is needed. */
export function nudgeText(daysLeft) {
  if (daysLeft === null || daysLeft === undefined || !Number.isFinite(Number(daysLeft))) return '';
  const n = Number(daysLeft);
  if (n > WARN_DAYS) return '';
  if (n <= 1) return 'Practise today to keep your account on. If you skip today, it will be paused tonight and your teacher will have to switch it back on.';
  return `Practise in the next ${n} days to keep your account on. After 7 days without practice it is paused until your teacher switches it back on.`;
}

/**
 * Label for a student row on staff lists, from inactivity_overview() data.
 * state: the auto_pause_idle switch ('everyone' | 'owner_only' | 'off').
 * Returns { text, tone } or null.
 */
export function inactivityLabel(row, state) {
  if (!row) return null;
  if (row.active === false) {
    return row.reason === 'inactivity' ? { text: 'Paused: no practice', tone: 'danger' } : null;
  }
  if (row.exempt && (state === 'everyone' || state === 'owner_only')) {
    return row.exempt_reason === 'level'
      ? { text: 'Never paused (level)', tone: 'info' }
      : { text: 'Auto-pause off', tone: 'info' };
  }
  if (state === 'owner_only') {
    if (row.due) return { text: 'Would pause', tone: 'warning' };
    return null;
  }
  if (state !== 'everyone') return null;
  const n = Number(row.days_left);
  if (row.due || n <= 1) return { text: 'Pauses tonight', tone: 'danger' };
  if (n <= WARN_DAYS) return { text: `${n} days left`, tone: 'warning' };
  return null;
}

/**
 * Per-student auto-pause button for staff, or null when not shown: hidden while the
 * switch is Off, for paused/inactive students and for Master / Grandmaster / Graduate
 * students (they are never paused). Returns { on, label, title }.
 */
export function autoPauseButton(row, state) {
  if (!row || state === 'off' || !state || row.active === false) return null;
  if (row.exempt && row.exempt_reason === 'level') return null;
  const on = !row.exempt;
  return on
    ? { on, label: 'Turn auto-pause off', title: 'This student will never be paused for not practising' }
    : { on, label: 'Turn auto-pause on', title: 'Pause this student again after 7 days without practice' };
}

/** Turns the auto-pause on or off for one student (set_student_auto_pause). */
export async function setStudentAutoPause(studentId, on) {
  const supabase = await supabaseOrNull();
  if (!supabase) throw new Error('Not available in demo mode.');
  const { data, error } = await supabase.rpc('set_student_auto_pause', { p_student: studentId, p_on: on });
  if (error) throw new Error(error.message);
  return data;
}

/** Short summary line for the Students page card. */
export function overviewSummary(overview) {
  if (!overview) return '';
  const list = Array.isArray(overview.students) ? overview.students : [];
  const paused = list.filter((s) => s.active === false && s.reason === 'inactivity').length;
  const due = list.filter((s) => s.active !== false && s.due).length;
  const days = overview.idle_days || 7;
  if (overview.state === 'everyone') {
    return `Students who do not practise for ${days} days are paused at midnight (never Master, Grandmaster or Graduate). ${paused} paused now, ${due} will be paused tonight.`;
  }
  if (overview.state === 'owner_only') {
    return `Dry run: nobody is paused yet. If it were on, ${due} student(s) would be paused tonight (after the fresh ${days}-day start).`;
  }
  return '';
}

async function supabaseOrNull() {
  const { isSupabaseConfigured } = await import('./config.js');
  if (!isSupabaseConfigured()) return null;
  const { getSupabase } = await import('./supabaseClient.js');
  return getSupabase();
}

/** inactivity_overview() for the signed-in staff member, or null if unavailable.
 *  centreId (optional) narrows an owner's or director's view to one centre. */
export async function loadInactivityOverview(centreId = null) {
  try {
    const supabase = await supabaseOrNull();
    if (!supabase) return null;
    const { data, error } = centreId
      ? await supabase.rpc('inactivity_overview', { p_centre: centreId })
      : await supabase.rpc('inactivity_overview');
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

/** my_account_status() for the signed-in user, or null if unavailable. */
export async function loadMyAccountStatus(supabase) {
  try {
    const client = supabase || (await supabaseOrNull());
    if (!client) return null;
    const { data, error } = await client.rpc('my_account_status');
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

/** Student home: a gentle "practise today" banner in the last days before a pause. */
export async function renderPracticeNudge(anchor, profile) {
  if (!anchor || profile?.role !== 'student') return;
  const status = await loadMyAccountStatus();
  const text = nudgeText(status?.days_left);
  if (!text) return;
  const div = document.createElement('div');
  div.className = 'alert alert-warning practice-nudge-banner';
  div.setAttribute('role', 'status');
  div.textContent = `⏰ ${text}`;
  anchor.insertAdjacentElement('afterend', div);
}
