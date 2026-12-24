/**
 * Trendz Tracker - practice progress for one type at a time (js/progressGrowth.js)
 *
 * Used by the student Progress page. The student picks a category (Basics, Elements, ...)
 * and a type inside it (1D4R, Square stage 1, ...). Everything shown is for that type only:
 *  - this week's questions, and the best scores: of a day, of this month, and with nothing wrong
 *  - a green calendar of the last 26 weeks, one square a day
 *  - a score graph: the best attempted (light) and best correct (dark) of each day, week or month
 *
 * One round is one minute of practice: 30 seconds counts as half a round, 2 minutes as 2.
 * Only practice done on the website counts (js/recordSource.js). All days are India time.
 */

import { getISTDateString } from './stats.js';
import { addDaysYMD } from './periods.js';
import { isWebsitePracticeRow } from './recordSource.js';
import { simpleActivityLabel } from './simplePractice.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);

export const CALENDAR_WEEKS = 26;
/** A shorter round is too little to turn into a one-minute score. */
const MIN_SCORE_SECONDS = 20;
const USUAL_DAYS = 28;

/** Order and names of the category dropdown. */
export const SECTIONS = Object.freeze([
  { key: 'basics', label: 'Basics', href: '/pages/basics.html' },
  { key: 'elements', label: 'Elements', href: '/pages/elements.html' },
  { key: 'simple', label: 'Simple practice', href: '/pages/simple.html' },
  { key: 'flash', label: 'Flash Anzan', href: '/pages/flash.html' },
  { key: 'memoriad', label: 'Memoriad', href: '/pages/memoriad.html' },
  { key: 'rush', label: 'Rush', href: '/pages/rush.html' },
]);

/** Competition rounds have no types: choosing this shows the score sheet instead of the graphs. */
const SHEET_SECTION = Object.freeze({ key: 'jrmcwc', label: 'Jr.MCWC', types: [] });

/** "1dx1d" -> "1D × 1D", "2d/1d" -> "2D ÷ 1D". */
export function skillLabel(name) {
  const s = String(name || '').trim();
  return /^\d+d/i.test(s) ? s.toUpperCase().replace(/\s*X\s*/g, ' × ').replace(/\s*\/\s*/g, ' ÷ ') : s;
}

function activityType(a) {
  const name = String(a.activity_name || '').trim();
  const settings = a.settings && typeof a.settings === 'object' ? a.settings : {};
  switch (a.activity_type) {
    case 'element':
      return { section: 'elements', type: name, label: name, href: settings.drill ? `/pages/element-drill.html?drill=${encodeURIComponent(settings.drill)}` : '' };
    case 'flash_anzan': {
      const digits = Number(settings.digits) || 0;
      return { section: 'flash', type: String(digits), label: digits ? `${digits}-digit numbers` : 'Other rounds' };
    }
    case 'memoriad':
      return { section: 'memoriad', type: name, label: name.replace(/^Mental /, '') };
    case 'rush':
      return { section: 'rush', type: name, label: name.replace(/^Rush · /, '') };
    default:
      return null;
  }
}

/** All website practice as one list: { day, section, type, label, href, attempted, correct, rounds, seconds }. */
export function practiceRows({ results = [], activityResults = [], simpleResults = [], categories = [] }) {
  const cats = new Map(categories.map((c) => [String(c.id), c]));
  const out = [];
  const add = (row, day, kind, attempted = row.total) => {
    const seconds = Number(row.time_seconds) || 0;
    const tried = Number(attempted) || 0;
    if (!kind || !day || seconds <= 0 || tried <= 0 || !isWebsitePracticeRow(row)) return;
    out.push({ ...kind, href: kind.href || '', day, seconds, rounds: seconds / 60, attempted: tried, correct: Math.min(Number(row.correct) || 0, tried) });
  };
  for (const r of results) {
    const c = cats.get(String(r.category_id));
    if (c?.section !== 'basics') continue;
    add(r, getISTDateString(r.entry_date || r.created_at), {
      section: 'basics', type: String(c.id), label: skillLabel(c.name), href: `/pages/basics-practice.html?cat=${encodeURIComponent(c.id)}`,
    });
  }
  for (const a of activityResults) {
    add(a, getISTDateString(a.created_at), activityType(a), a.activity_type === 'element' ? a.settings?.attempted ?? a.total : a.total);
  }
  for (const s of simpleResults) {
    add(s, getISTDateString(s.practiced_on || s.created_at), { section: 'simple', type: s.activity_key, label: simpleActivityLabel(s.activity_key) });
  }
  return out;
}

const sum = (rows) => rows.reduce((n, r) => n + r.rounds, 0);

/** Rounds to one decimal place: 7, 0.5, 12.3. */
export const roundsText = (n) => (Math.round(n * 10) / 10).toLocaleString('en-IN');
const roundsWord = (n) => `${roundsText(n)} ${Math.round(n * 10) === 10 ? 'round' : 'rounds'}`;

/**
 * The two dropdowns. Categories keep the site's order, types are most practised first.
 * `start` is what was practised most in the last 4 weeks.
 */
export function practiceMenu(rows, today) {
  const recent = addDaysYMD(today, -(USUAL_DAYS - 1));
  const sections = SECTIONS.map((s) => {
    const types = new Map();
    for (const r of rows) {
      if (r.section !== s.key) continue;
      const t = types.get(r.type) || { type: r.type, label: r.label, href: r.href || s.href, rounds: 0, recent: 0 };
      t.rounds += r.rounds;
      if (r.day >= recent) t.recent += r.rounds;
      types.set(r.type, t);
    }
    const list = [...types.values()].sort((a, b) => b.recent - a.recent || b.rounds - a.rounds);
    return { ...s, types: list, recent: list.reduce((n, t) => n + t.recent, 0) };
  }).filter((s) => s.types.length);
  const start = sections.reduce((a, b) => (b.recent > (a?.recent ?? -1) ? b : a), null);
  return { sections, start: start?.key || '' };
}

const utc = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const format = (ymd, options) => utc(ymd).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const shortDay = (ymd) => format(ymd, { day: 'numeric', month: 'short' });
const longDay = (ymd) => format(ymd, { weekday: 'long', day: 'numeric', month: 'long' });
const mondayOf = (ymd) => addDaysYMD(ymd, -((utc(ymd).getUTCDay() + 6) % 7));

export function roundTotals(rows, today) {
  return { today: sum(rows.filter((r) => r.day === today)), month: sum(rows.filter((r) => r.day.startsWith(today.slice(0, 7)))) };
}

/** Questions tried and rounds done this week (Monday to today), and questions tried last week. */
export function weekTotals(rows, today) {
  const monday = mondayOf(today);
  const before = addDaysYMD(monday, -7);
  const questions = (list) => list.reduce((n, r) => n + r.attempted, 0);
  const now = rows.filter((r) => r.day >= monday);
  return { questions: questions(now), rounds: sum(now), last: questions(rows.filter((r) => r.day >= before && r.day < monday)) };
}

/** Weeks of 7 days, Monday first and oldest first, ending with this week. `ahead` marks days still to come. */
export function calendarWeeks(rows, today, count = CALENDAR_WEEKS) {
  const byDay = new Map();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) || 0) + r.rounds);
  const first = addDaysYMD(mondayOf(today), -7 * (count - 1));
  return Array.from({ length: count }, (_, w) => Array.from({ length: 7 }, (_d, d) => {
    const day = addDaysYMD(first, w * 7 + d);
    return { day, rounds: byDay.get(day) || 0, ahead: day > today, today: day === today };
  }));
}

/** 0 = none, then under 3, under 6, under 10, and 10 rounds or more. */
export function shade(rounds) {
  if (rounds <= 0) return 0;
  return rounds < 3 ? 1 : rounds < 6 ? 2 : rounds < 10 ? 3 : 4;
}

const perMinute = (value, seconds) => Math.round((value * 60) / seconds);

/**
 * Every score that can be compared, as { day, attempted, correct }. Scores are for one minute, so
 * a 30-second round and a 2-minute round can share one graph. Flash Anzan has one answer per try,
 * so there it is the tries and right answers of a day. Memoriad has a few long questions in a
 * round, so its scores stay as they were made.
 */
function scorePoints(rows) {
  if (rows[0]?.section === 'flash') {
    const days = new Map();
    for (const r of rows) {
      const d = days.get(r.day) || { day: r.day, attempted: 0, correct: 0 };
      d.attempted += r.attempted;
      d.correct += r.correct;
      days.set(r.day, d);
    }
    return [...days.values()];
  }
  if (rows[0]?.section === 'memoriad') return rows.map(({ day, attempted, correct }) => ({ day, attempted, correct }));
  return rows.filter((r) => r.seconds >= MIN_SCORE_SECONDS).map((r) => {
    const attempted = perMinute(r.attempted, r.seconds);
    const correct = perMinute(r.correct, r.seconds);
    // Rounding must not turn a score with a mistake into a perfect one.
    return { day: r.day, attempted, correct: r.correct < r.attempted ? Math.max(0, Math.min(correct, attempted - 1)) : attempted };
  });
}

/** The three best scores, each { day, attempted, correct } or null: any day, this month, and with nothing wrong. */
export function bestScores(rows, today) {
  const best = (list) => list.reduce((a, b) => (!a || b.correct > a.correct
    || (b.correct === a.correct && (b.attempted < a.attempted || (b.attempted === a.attempted && b.day > a.day))) ? b : a), null);
  const points = scorePoints(rows).filter((p) => p.correct > 0);
  return {
    day: best(points),
    month: best(points.filter((p) => p.day.startsWith(today.slice(0, 7)))),
    perfect: best(points.filter((p) => p.correct === p.attempted)),
  };
}

/** Best attempted and best correct for each practised day, week or month, oldest first. */
export function scoreSeries(rows, period = 'day', limit = 14) {
  const keyOf = { day: (d) => d, week: mondayOf, month: (d) => `${d.slice(0, 7)}-01` }[period];
  const groups = new Map();
  for (const p of scorePoints(rows)) {
    const key = keyOf(p.day);
    const g = groups.get(key) || { start: key, attempted: 0, correct: 0 };
    g.attempted = Math.max(g.attempted, p.attempted);
    g.correct = Math.max(g.correct, p.correct);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (a.start < b.start ? -1 : 1)).slice(-limit);
}

/** Round, even top for the score axis, so the middle line is a whole number. */
export function niceTop(v) {
  const step = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return Math.max(4, [1, 2, 3, 4, 5, 6, 8, 10].map((k) => k * step).find((t) => t >= v));
}

const questionsText = (n) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'question' : 'questions'}`;

export function weekHtml(label, href, week, totals) {
  return `<section class="card gr-card" aria-labelledby="gr-week-h">
    <h2 id="gr-week-h">${esc(label)} this week</h2>
    <p class="gr-big"><b class="num">${week.questions.toLocaleString('en-IN')}</b> ${week.questions === 1 ? 'question' : 'questions'}</p>
    <p class="gr-say">${roundsWord(week.rounds)} this week, ${roundsText(totals.month)} this month</p>
    <div class="gr-foot"><a class="btn btn-primary" href="${esc(href)}">Practise ${esc(label)}</a>
      <span class="gr-s">Last week: ${week.last ? questionsText(week.last) : 'no practice'}</span></div></section>`;
}

/** What one score is in a category. */
const scoreUnit = (section) => ({ flash: 'right answers', memoriad: 'in one round' })[section] || 'in one minute';

export function tilesHtml(todayRounds, best, section = 'basics') {
  const tile = (label, value, sub) => `<li class="gr-tile"><span class="gr-l">${esc(label)}</span><b class="gr-v num">${value}</b><span class="gr-s">${esc(sub)}</span></li>`;
  const score = (label, p, note, none) => tile(label, p ? `${p.correct}/${p.attempted}` : '0', p ? `${note}, ${shortDay(p.day)}` : none);
  const what = scoreUnit(section);
  return `<ul class="gr-tiles" aria-label="Your numbers">
    ${tile('Today', roundsText(todayRounds), Math.round(todayRounds * 10) === 10 ? 'round' : 'rounds')}
    ${score('Best day', best.day, what, 'no score yet')}
    ${score('Best this month', best.month, what, 'no score this month')}
    ${score('Best score', best.perfect, 'all correct', 'no round without a mistake yet')}</ul>`;
}

export function calendarHtml(weeks) {
  const days = weeks.flat().filter((d) => d.rounds);
  const cols = weeks.map((week, i) => {
    // A month is named above the week that holds its first day.
    const first = week.find((d) => d.day.endsWith('-01'));
    const name = first && i < weeks.length - 1 ? format(first.day, { month: 'short' }) : '';
    return `<div class="gr-w"><span>${name}</span>${week.map((d) => (d.ahead ? '<i class="is-ahead"></i>'
      : `<i class="s${shade(d.rounds)}${d.today ? ' is-today' : ''}" data-say="${esc(`${longDay(d.day)}: ${d.rounds ? roundsWord(d.rounds) : 'no rounds'}`)}" title="${esc(`${longDay(d.day)}: ${d.rounds ? roundsWord(d.rounds) : 'no rounds'}`)}"></i>`)).join('')}</div>`;
  }).join('');
  const legend = [['s0', 'None'], ['s1', 'Under 3'], ['s2', '3 to 5'], ['s3', '6 to 9'], ['s4', '10 or more']]
    .map(([c, t]) => `<li><i class="${c}" aria-hidden="true"></i>${t}</li>`).join('');
  return `<section class="card gr-card gr-wide" aria-labelledby="gr-cal-h"><h2 id="gr-cal-h">Practice calendar</h2>
    <p class="gr-note">One square is one day. Darker green means more rounds. Tap a square to see that day.</p>
    <div class="gr-heat" aria-hidden="true"><div class="gr-w gr-wn"><span></span><b>Mon</b><b></b><b>Wed</b><b></b><b>Fri</b><b></b><b>Sun</b></div>${cols}</div>
    <ul class="sr-only">${days.map((d) => `<li>${esc(longDay(d.day))}: ${roundsWord(d.rounds)}</li>`).join('') || '<li>No rounds yet</li>'}</ul>
    <div class="gr-heat-foot"><p class="gr-picked" id="gr-picked" role="status"></p><ul class="gr-legend" aria-label="Rounds in a day">${legend}</ul></div></section>`;
}

const PERIODS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];

export function scoreHtml(rows, period = 'day') {
  const flash = rows[0]?.section === 'flash';
  const series = scoreSeries(rows, period);
  const top = niceTop(Math.max(1, ...series.map((p) => p.attempted)));
  const name = (p) => (period === 'month' ? format(p.start, { month: 'short', year: '2-digit' }) : shortDay(p.start));
  const said = (p) => `${period === 'week' ? `Week from ${name(p)}` : name(p)}: ${p.attempted} attempted, ${p.correct} correct`;
  const h = (v) => ((v / top) * 100).toFixed(1);
  const bars = series.map((p) => `<li title="${esc(said(p))}"><span class="gr-plot" aria-hidden="true">
      <i class="is-tried" style="height:${h(p.attempted)}%"><b class="num">${p.attempted}</b></i><i class="is-right" style="height:${h(p.correct)}%">${p.correct / top >= 0.1 ? `<b class="num">${p.correct}</b>` : ''}</i></span>
      <span class="gr-x" aria-hidden="true">${name(p)}</span><span class="sr-only">${esc(said(p))}</span></li>`).join('');
  const what = flash
    ? `Each bar is ${period === 'day' ? 'one day' : `your best day of the ${period}`}.`
    : `Each bar is your best of the ${period}, ${rows[0]?.section === 'memoriad' ? 'in one round' : 'as a one-minute score'}.`;
  return `<section class="card gr-card gr-wide" aria-labelledby="gr-sc-h"><div class="gr-pick"><h2 id="gr-sc-h">Your scores</h2>
    <div class="segmented-control" role="group" aria-label="Show the best of each">${PERIODS.map(([k, t]) => `<button type="button" class="segmented-btn${k === period ? ' active' : ''}" data-period="${k}" aria-pressed="${k === period}">${t}</button>`).join('')}</div></div>
    <p class="gr-note">${what} Only ${period === 'day' ? 'days' : `${period}s`} with practice are shown.</p>
    <ul class="gr-legend"><li><i class="is-tried" aria-hidden="true"></i>${flash ? 'Tries' : 'Most attempted'}</li><li><i class="is-right" aria-hidden="true"></i>${flash ? 'Right answers' : 'Most correct'}</li></ul>
    ${series.length ? `<div class="gr-score"><div class="gr-axis" aria-hidden="true"><span>${top}</span><span>${top / 2}</span><span>0</span></div><ol>${bars}</ol></div>`
    : `<p class="gr-empty">Do a round of ${MIN_SCORE_SECONDS} seconds or more to see your score here.</p>`}</section>`;
}

/**
 * Draws the dropdowns and everything below them into `container`.
 * `sheetCard` is the Jr.MCWC score sheet, given only when the student has rounds. It is
 * one more category, and shows only while that category is chosen.
 */
export function renderGrowth(container, { results, activityResults, simpleResults, categories, todayIST, sheetCard = null }) {
  if (!container) return;
  const today = todayIST || getISTDateString(new Date());
  const rows = practiceRows({ results, activityResults, simpleResults, categories });
  const menu = practiceMenu(rows, today);
  const sections = sheetCard ? [...menu.sections, SHEET_SECTION] : menu.sections;
  const start = menu.start || sections[0]?.key;
  if (!sections.length) {
    container.innerHTML = `<section class="card gr-card gr-wide"><h2>No rounds yet</h2>
      <p class="gr-note">Do your first round on the website and your progress shows here.</p><a class="btn btn-primary" href="/pages/practice.html">Practise now</a></section>`;
    return;
  }
  container.innerHTML = `<div class="card gr-card gr-wide gr-choose">
      <label><span>Category</span><select class="form-select" id="gr-section">${sections.map((s) => `<option value="${s.key}"${s.key === start ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
      <label id="gr-type-box"><span>Type</span><select class="form-select" id="gr-type"></select></label>
      <p class="gr-s" id="gr-rule">One round is 1 minute. 30 seconds is half a round, 2 minutes is 2 rounds. Only practice done on the website is counted.</p></div>
    <div id="gr-body"></div>`;
  const sectionEl = container.querySelector('#gr-section');
  const typeEl = container.querySelector('#gr-type');
  const body = container.querySelector('#gr-body');
  const section = () => sections.find((s) => s.key === sectionEl.value) || sections[0];
  let shown = [];

  const draw = () => {
    const type = section().types[Number(typeEl.value)] || section().types[0];
    shown = rows.filter((r) => r.section === section().key && r.type === type.type);
    const totals = roundTotals(shown, today);
    body.innerHTML = `<div class="gr-row">${weekHtml(type.label, type.href, weekTotals(shown, today), totals)}${tilesHtml(totals.today, bestScores(shown, today), section().key)}</div>
      ${calendarHtml(calendarWeeks(shown, today))}<div id="gr-score">${scoreHtml(shown)}</div>`;
  };
  const fillTypes = () => {
    const sheet = section() === SHEET_SECTION;
    if (sheetCard) sheetCard.hidden = !sheet;
    for (const el of [container.querySelector('#gr-type-box'), container.querySelector('#gr-rule'), body]) el.hidden = sheet;
    if (sheet) return;
    typeEl.innerHTML = section().types.map((t, i) => `<option value="${i}">${esc(t.label)}</option>`).join('');
    draw();
  };
  sectionEl.addEventListener('change', fillTypes);
  typeEl.addEventListener('change', draw);
  body.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-say]');
    if (cell) {
      body.querySelector('.is-picked')?.classList.remove('is-picked');
      cell.classList.add('is-picked');
      body.querySelector('#gr-picked').textContent = cell.dataset.say;
      return;
    }
    const period = e.target.closest('[data-period]')?.dataset.period;
    if (!period) return;
    const box = body.querySelector('#gr-score');
    box.innerHTML = scoreHtml(shown, period);
    box.querySelector(`[data-period="${period}"]`).focus();
  });
  fillTypes();
}
