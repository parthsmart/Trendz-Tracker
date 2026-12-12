/**
 * Trendz Tracker - "Slipping away" list (js/slippingAway.js)
 *
 * Teachers and heads see the students who have not practised for 3 to 6 days (still
 * active, not yet close to the 7-day pause) with a one-tap WhatsApp message for the
 * parent. Data comes from inactivity_overview() (migration 63, last_practice per
 * student). No phone numbers are stored: wa.me/?text= lets the teacher pick the chat.
 * Pure helpers are exported for tests.
 */

export const SLIP_FROM_DAYS = 3;
export const SLIP_TO_DAYS = 6;

function dayNumber(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

/** Whole days between last practice and today (IST dates as YYYY-MM-DD), or null. */
export function daysSince(lastPractice, today) {
  const a = dayNumber(lastPractice);
  const b = dayNumber(today);
  if (a === null || b === null) return null;
  return Math.max(0, Math.round(b - a));
}

export function firstName(fullName) {
  return String(fullName || '').trim().split(/\s+/)[0] || 'Your child';
}

/**
 * Students who practised before but not for 3-6 days, longest gap first.
 * overview: inactivity_overview() result; students: [{ id, full_name, student_code, active }].
 */
export function slippingAway(overview, students) {
  if (!overview || !Array.isArray(overview.students)) return [];
  const today = overview.today;
  const byId = new Map((students || []).map((s) => [s.id, s]));
  const out = [];
  for (const row of overview.students) {
    if (row.active === false) continue;
    const student = byId.get(row.id);
    if (!student || student.active === false) continue;
    const days = daysSince(row.last_practice, today);
    if (days === null || days < SLIP_FROM_DAYS || days > SLIP_TO_DAYS) continue;
    out.push({ id: row.id, name: student.full_name, code: student.student_code, days, lastPractice: row.last_practice });
  }
  return out.sort((a, b) => b.days - a.days || String(a.name).localeCompare(String(b.name)));
}

/** Parent message in English and Hindi. */
export function parentMessage(item, teacherName) {
  const name = firstName(item.name);
  const sign = teacherName ? `${firstName(teacherName)}, Trendz Abacus` : 'Trendz Abacus';
  return [
    `Namaste! ${name} has not practised abacus for ${item.days} days. Just 10 minutes today on the Trendz app will keep the progress going.`,
    `नमस्ते! ${name} ने ${item.days} दिनों से अबेकस अभ्यास नहीं किया है। आज बस 10 मिनट Trendz ऐप पर अभ्यास करवा दें।`,
    `- ${sign}`,
  ].join('\n');
}

export function whatsappHref(text) {
  return `https://wa.me/?text=${encodeURIComponent(String(text ?? ''))}`;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Rows for the "Slipping away" card (panel row pattern); '' when nobody is slipping away. */
export function slippingAwayHtml(list, teacherName) {
  if (!list.length) return '';
  const rows = list.map((item) => {
    const initial = (String(item.name || '').trim().match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase();
    return `<li>
        <div class="pn-who"><span class="pn-av" aria-hidden="true">${esc(initial)}</span>
          <span style="min-width: 0;"><b>${esc(item.name)}</b><small class="num">${esc(item.code || '')} · ${item.days} days since practice</small></span></div>
        <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener"
           href="${esc(whatsappHref(parentMessage(item, teacherName)))}"
           aria-label="Send a WhatsApp reminder about ${esc(item.name)}">WhatsApp parent</a>
      </li>`;
  }).join('');
  return `<ul class="pn-rows">${rows}</ul>`;
}

/** Demo mode only: a believable overview so the card can be seen without a server. */
export function demoOverview(students, today) {
  const gaps = [4, 1, 6, 0, 3, 9];
  const base = dayNumber(today);
  return {
    state: 'off',
    today,
    students: (students || []).map((s, i) => {
      const gap = gaps[i % gaps.length];
      const d = new Date((base - gap) * 86400000).toISOString().slice(0, 10);
      return { id: s.id, active: s.active !== false, last_practice: d };
    }),
  };
}
