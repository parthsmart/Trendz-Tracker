/**
 * Trendz Tracker - "How am I doing" part of the student Progress page (js/progressGrowth.js)
 *
 * Works only on rows the page has already loaded for the signed-in student (`results` and
 * `activity_results`). All days are India time.
 *  - week totals: practice days, questions and accuracy, against the 7 days before
 *  - the last 4 weeks as a calendar, with the questions answered each day
 *  - what got faster or more accurate: the last 14 days against the 28 days before
 *  - what to practise next: the lowest recent accuracy below 90%
 */

import { getISTDateString } from './stats.js';
import { addDaysYMD } from './periods.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
const num = (n) => (Number(n) || 0).toLocaleString('en-IN');

const RECENT_DAYS = 14;
const EARLIER_DAYS = 28;
/** A comparison needs this much practice on both sides, so one lucky round proves nothing. */
const MIN_ROUNDS = 3;
const MIN_QUESTIONS = 30;
const MIN_FASTER = 0.05;
const MIN_ACCURACY_POINTS = 3;

/** "1dx1d" -> "1D × 1D", "2d/1d" -> "2D ÷ 1D"; Jr.MCWC names stay as they are. */
export function skillLabel(name, section) {
  const s = String(name || '').trim();
  if (section === 'round') return s;
  return /^\d+d/i.test(s) ? s.toUpperCase().replace(/\s*X\s*/g, ' × ').replace(/\s*\/\s*/g, ' ÷ ') : s;
}

const ACTIVITY_LINKS = { flash_anzan: '/pages/flash.html', element: '/pages/elements.html', memoriad: '/pages/memoriad.html', rush: '/pages/rush.html' };

/** Both tables as one list: { day, correct, total, seconds, key, label, href }. */
export function practiceRows(results = [], activityResults = [], categories = []) {
  const cats = new Map(categories.map((c) => [String(c.id), c]));
  const out = [];
  const add = (row, extra) => {
    const total = Number(row?.total) || 0;
    const day = getISTDateString(row?.entry_date || row?.created_at);
    if (total <= 0 || !day) return;
    out.push({ day, total, correct: Math.min(Number(row.correct) || 0, total), seconds: Number(row.time_seconds) || 0, ...extra });
  };
  for (const r of results || []) {
    const c = cats.get(String(r?.category_id));
    add(r, c
      ? { key: `c:${c.id}`, label: skillLabel(c.name, c.section), href: c.section === 'round' ? '/pages/round-scores.html' : '/pages/basics.html' }
      : { key: '', label: '', href: '' });
  }
  for (const a of activityResults || []) {
    const type = a?.activity_type;
    // A Flash Anzan try has one answer at a speed the student picks, so its time says nothing about pace.
    if (type === 'flash_anzan') add({ ...a, time_seconds: 0 }, { key: 'flash', label: 'Flash Anzan', href: ACTIVITY_LINKS.flash_anzan });
    else add(a, { key: `a:${type}:${a?.activity_name}`, label: String(a?.activity_name || ''), href: ACTIVITY_LINKS[type] || '' });
  }
  return out;
}

function totals(rows) {
  const t = { rounds: 0, correct: 0, total: 0, timed: 0, seconds: 0, days: new Set() };
  for (const r of rows) {
    t.rounds += 1;
    t.correct += r.correct;
    t.total += r.total;
    t.days.add(r.day);
    if (r.seconds > 0) {
      t.timed += r.total;
      t.seconds += r.seconds;
    }
  }
  return {
    rounds: t.rounds,
    total: t.total,
    days: t.days.size,
    accuracy: t.total ? (t.correct / t.total) * 100 : null,
    pace: t.seconds ? t.timed / (t.seconds / 60) : null,
  };
}

const between = (rows, from, to) => rows.filter((r) => r.day >= from && r.day <= to);

/** The last 7 days and the 7 before. */
export function weekTotals(rows, today) {
  return {
    now: totals(between(rows, addDaysYMD(today, -6), today)),
    before: totals(between(rows, addDaysYMD(today, -13), addDaysYMD(today, -7))),
  };
}

/** Monday-first weeks covering the last 4 weeks, up to this Sunday. `ahead` marks days still to come. */
export function monthDays(rows, today) {
  const byDay = new Map();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) || 0) + r.total);
  const [y, m, d] = today.split('-').map(Number);
  const fromMonday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const start = addDaysYMD(today, -(21 + fromMonday));
  return Array.from({ length: 28 }, (_, i) => {
    const day = addDaysYMD(start, i);
    return { day, questions: byDay.get(day) || 0, ahead: day > today, today: day === today };
  });
}

/** Skills that improved, and skills to practise next. */
export function skillChanges(rows, today) {
  const recentFrom = addDaysYMD(today, -(RECENT_DAYS - 1));
  const earlierFrom = addDaysYMD(recentFrom, -EARLIER_DAYS);
  const bySkill = new Map();
  for (const r of rows) {
    if (!r.key) continue;
    if (!bySkill.has(r.key)) bySkill.set(r.key, []);
    bySkill.get(r.key).push(r);
  }
  const better = [];
  const next = [];
  for (const [key, list] of bySkill) {
    const { label, href } = list[0];
    const min = key === 'flash' ? MIN_QUESTIONS / 3 : MIN_QUESTIONS; // one question per try
    const enough = (t) => t.rounds >= MIN_ROUNDS && t.total >= min;
    const now = totals(between(list, recentFrom, today));
    if (!enough(now)) continue;
    const old = totals(between(list, earlierFrom, addDaysYMD(recentFrom, -1)));
    if (enough(old)) {
      const points = now.accuracy - old.accuracy;
      const faster = now.pace && old.pace ? now.pace / old.pace - 1 : 0;
      // Faster only counts when the answers did not get worse.
      if (faster >= MIN_FASTER && points > -MIN_ACCURACY_POINTS) better.push({ label, kind: 'pace', from: old.pace, to: now.pace, gain: faster });
      else if (points >= MIN_ACCURACY_POINTS) better.push({ label, kind: 'accuracy', from: old.accuracy, to: now.accuracy, gain: points / 100 });
    }
    if (now.accuracy < 90) next.push({ label, href, accuracy: now.accuracy });
  }
  better.sort((a, b) => b.gain - a.gain);
  next.sort((a, b) => a.accuracy - b.accuracy);
  return { better: better.slice(0, 4), next: next.slice(0, 2) };
}

function change(now, before, unit) {
  const diff = Math.round(now) - Math.round(before);
  if (!diff) return 'Same as the week before';
  const word = diff > 0 ? 'more' : unit ? 'less' : 'fewer';
  return `${diff > 0 ? '▲' : '▼'} ${num(Math.abs(diff))}${unit} ${word} than the week before`;
}

export function tilesHtml(week, streak) {
  const { now, before } = week;
  const current = Number(streak?.current_streak) || 0;
  const best = Math.max(current, Number(streak?.best_streak) || 0);
  const tile = (label, value, sub) => `<li class="gr-tile"><span class="gr-l">${esc(label)}</span><b class="gr-v num">${value}</b><span class="gr-s">${esc(sub)}</span></li>`;
  return `<ul class="gr-tiles" aria-label="Your last 7 days">
    ${tile('Day streak', num(current), current && current === best ? 'Your best so far' : `Best: ${num(best)}`)}
    ${tile('Days practised', `${now.days} <small>of 7</small>`, change(now.days, before.days, ''))}
    ${tile('Questions answered', num(now.total), change(now.total, before.total, ''))}
    ${tile('Correct answers', now.accuracy === null ? '–' : `${Math.round(now.accuracy)}%`,
    now.accuracy === null ? 'No rounds in the last 7 days' : before.accuracy === null ? 'Last 7 days' : change(now.accuracy, before.accuracy, '%'))}
  </ul>`;
}

const longDay = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
};

/** Shade 0 to 4 by share of the student's own busiest day. */
export function shade(questions, max) {
  if (!questions) return 0;
  return Math.min(4, Math.max(1, Math.ceil((questions / Math.max(1, max)) * 4)));
}

export function calendarHtml(days) {
  const max = Math.max(0, ...days.map((d) => d.questions));
  const active = days.filter((d) => d.questions).length;
  const past = days.filter((d) => !d.ahead).length;
  const cells = days.map((d) => {
    if (d.ahead) return '<li class="gr-day is-ahead" aria-hidden="true"></li>';
    const n = Number(d.day.slice(8));
    const said = d.questions ? `${num(d.questions)} question${d.questions === 1 ? '' : 's'}` : 'no practice';
    return `<li class="gr-day s${shade(d.questions, max)}${d.today ? ' is-today' : ''}"${d.today ? ' aria-current="date"' : ''} title="${esc(`${longDay(d.day)}: ${said}`)}">
      <span aria-hidden="true">${n}</span><b class="num" aria-hidden="true">${d.questions ? num(d.questions) : ''}</b><span class="sr-only">${esc(`${longDay(d.day)}: ${said}`)}</span></li>`;
  }).join('');
  return `<section class="card gr-card" aria-labelledby="gr-cal-h"><h2 id="gr-cal-h">Your last 4 weeks</h2>
    <p class="gr-note">You practised on ${active} of ${past} days. The big number is how many questions you answered.</p>
    <div class="gr-wd" aria-hidden="true">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<span>${w}</span>`).join('')}</div>
    <ol class="gr-cal">${cells}</ol></section>`;
}

export function skillsHtml({ better, next }) {
  const value = (b, v) => (b.kind === 'pace' ? num(Math.round(v * 10) / 10) : `${Math.round(v)}%`);
  const list = better.length
    ? `<ul class="gr-list">${better.map((b) => `<li><span class="gr-n">${esc(b.label)}</span>
        <span class="gr-c"><span class="num">${value(b, b.from)}</span> <span aria-hidden="true">→</span><span class="sr-only">to</span> <b class="num">${value(b, b.to)}</b>
        <small>${b.kind === 'pace' ? 'questions a minute' : 'correct'}</small></span></li>`).join('')}</ul>`
    : '<p class="gr-empty">Keep practising the same skill for a few weeks and your improvement shows here.</p>';
  const todo = next.length
    ? `<h3>Practise next</h3><ul class="gr-list">${next.map((n) => `<li><span class="gr-n">${esc(n.label)} <small class="num">${Math.round(n.accuracy)}% correct</small></span>
        ${n.href ? `<a class="btn btn-outline btn-sm" href="${esc(n.href)}" aria-label="Practise ${esc(n.label)}">Practise</a>` : ''}</li>`).join('')}</ul>`
    : '';
  return `<section class="card gr-card" aria-labelledby="gr-up-h"><h2 id="gr-up-h">What got better</h2>
    <p class="gr-note">Your last 2 weeks compared with the 4 weeks before.</p>${list}${todo}</section>`;
}

/** Draws the whole block into `container`. */
export function renderGrowth(container, { results, activityResults, categories, streak, todayIST }) {
  if (!container) return;
  const today = todayIST || getISTDateString(new Date());
  const rows = practiceRows(results, activityResults, categories);
  if (!rows.length) {
    container.innerHTML = `${tilesHtml(weekTotals(rows, today), streak)}<section class="card gr-card gr-start"><h2>Your progress starts with one round</h2>
      <p class="gr-note">Finish a practice round and it shows here straight away.</p><a class="btn btn-primary" href="/pages/practice.html">Start practising</a></section>`;
    return;
  }
  container.innerHTML = `${tilesHtml(weekTotals(rows, today), streak)}
    <div class="gr-row">${calendarHtml(monthDays(rows, today))}${skillsHtml(skillChanges(rows, today))}</div>`;
}
