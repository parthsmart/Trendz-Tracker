/**
 * Trendz Tracker - "Use again next week" for weekly tests (js/weeklyTestReuse.js)
 *
 * Only 3 tests were ever created: making one from scratch is the barrier. A teacher can
 * start next week's test from any past test: same sections, levels and window, moved
 * one week on. Questions are generated when the student starts each section, so the
 * numbers are new. Nothing is saved until the teacher presses Save.
 */

const DAY_MS = 86400000;

/** YYYY-MM-DD plus n days. */
export function addDaysYmd(ymd, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return '';
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** ISO timestamp plus n days, or null. */
export function addDaysIso(iso, days) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t + days * DAY_MS).toISOString();
}

/** "Weekly Test 19 Dec" (the title style the centre already uses). */
export function weeklyTitle(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return 'Weekly Test';
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return `Weekly Test ${Number(m[3])} ${month}`;
}

/**
 * Weeks to move a test so that it lands on or after `today` (at least one week).
 * A test from three weeks ago is moved three weeks, keeping its weekday.
 */
export function weeksToShift(testDate, today) {
  const a = Date.parse(`${testDate}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 1;
  return Math.max(1, Math.ceil((b - a) / (7 * DAY_MS)));
}

/** Newest test by date (then created_at), or null. */
export function latestTest(tests) {
  const list = Array.isArray(tests) ? tests.filter((t) => t && t.test_date) : [];
  if (!list.length) return null;
  return [...list].sort((x, y) => String(y.test_date).localeCompare(String(x.test_date))
    || String(y.created_at || '').localeCompare(String(x.created_at || '')))[0];
}

/**
 * Draft for the create form from a past test and its sections. Section ids are
 * dropped so they are saved as new sections of a new test.
 */
export function nextWeekDraft(test, sections, today) {
  const weeks = weeksToShift(test.test_date, today || test.test_date);
  const days = weeks * 7;
  const date = addDaysYmd(test.test_date, days);
  const generic = !test.title || /^weekly test\b/i.test(String(test.title).trim());
  return {
    test_date: date,
    title: generic ? weeklyTitle(date) : String(test.title),
    notes: test.notes || '',
    audience_level: test.audience_level || '',
    test_type: test.test_type === 'online' ? 'online' : 'offline',
    opens_at: addDaysIso(test.opens_at, days),
    closes_at: addDaysIso(test.closes_at, days),
    remind_days_before: test.remind_days_before ?? 7,
    sections: (Array.isArray(sections) ? sections : [])
      .slice()
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((s) => {
        const { id, test_id, position, ...rest } = s; // eslint-disable-line no-unused-vars
        return { ...rest };
      }),
  };
}
