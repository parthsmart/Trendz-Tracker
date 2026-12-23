/**
 * Trendz Tracker - "How am I doing" part of the student Progress page (js/progressGrowth.js)
 *
 * Works only on rows the page has already loaded for the signed-in student (`results` and
 * `activity_results`). All days are India time.
 *  - this week's goal, a little above the student's usual week
 *  - questions answered in each of the last 8 weeks (Monday to Sunday)
 *  - one skill at a time: correct answers and speed week by week, with the next target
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
const WEEKS = 8;
/** Fewer answers than this in a week say too little to draw. */
const MIN_POINT = 5;
const MIN_GOAL = 50;
/** Speed is only worth chasing once most answers are right. */
const SOLID_ACCURACY = 90;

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

/** Days since Monday, 0 to 6. */
function sinceMonday(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/**
 * Up to 8 weeks (Monday to Sunday), oldest first; the last one is this week so far.
 * Starts at the student's first practice, and never at a week that `from` cuts in half.
 */
export function weekSeries(rows, today, from = '') {
  const monday = addDaysYMD(today, -sinceMonday(today));
  const all = Array.from({ length: WEEKS }, (_, i) => {
    const start = addDaysYMD(monday, -7 * (WEEKS - 1 - i));
    const list = between(rows, start, addDaysYMD(start, 6));
    return { start, current: start === monday, rows: list, ...totals(list) };
  });
  const whole = all.filter((w) => w.current || w.start > from);
  const first = whole.findIndex((w) => w.total);
  return whole.slice(first < 0 ? -1 : first);
}

/** This week's goal: a tenth more than the student's usual week (last 4 full weeks with practice). */
export function weekGoal(weeks, today) {
  const done = weeks.at(-1).total;
  const usual = weeks.slice(-5, -1).filter((w) => w.total);
  const mean = usual.length ? usual.reduce((n, w) => n + w.total, 0) / usual.length : 0;
  const goal = Math.max(MIN_GOAL, Math.ceil(Math.round(mean * 1.1) / 10) * 10);
  const daysLeft = 7 - sinceMonday(today); // today counts
  const left = Math.max(0, goal - done);
  return { goal, done, left, daysLeft, perDay: Math.ceil(left / daysLeft), usual: Math.round(mean) };
}

/** Monday-first weeks covering the last 4 weeks, up to this Sunday. `ahead` marks days still to come. */
export function monthDays(rows, today) {
  const byDay = new Map();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) || 0) + r.total);
  const start = addDaysYMD(today, -(21 + sinceMonday(today)));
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
    if (now.accuracy < SOLID_ACCURACY) next.push({ label, href, accuracy: now.accuracy });
  }
  better.sort((a, b) => b.gain - a.gain);
  next.sort((a, b) => a.accuracy - b.accuracy);
  return { better: better.slice(0, 4), next: next.slice(0, 2) };
}

/** Skills with practice in the shown weeks, most practised first, each with one point per week. */
export function skillSeries(weeks) {
  const skills = new Map();
  weeks.forEach((w, i) => {
    for (const r of w.rows) {
      if (!r.key) continue;
      if (!skills.has(r.key)) skills.set(r.key, { key: r.key, label: r.label, href: r.href, rounds: 0, byWeek: weeks.map(() => []) });
      const s = skills.get(r.key);
      s.rounds += 1;
      s.byWeek[i].push(r);
    }
  });
  return [...skills.values()].sort((a, b) => b.rounds - a.rounds).slice(0, 12).map(({ byWeek, ...s }) => ({
    ...s,
    points: byWeek.map((list, i) => ({ week: i, ...totals(list) })).filter((p) => p.total >= MIN_POINT),
  })).filter((s) => s.points.length);
}

/** One plain sentence about the skill, and the next thing to aim for. */
export function skillAdvice({ points }) {
  const last = points.at(-1);
  const accuracy = Math.round(last.accuracy);
  if (accuracy < SOLID_ACCURACY) {
    return { say: `${accuracy}% correct in your latest week.`, aim: last.pace ? `Aim for ${SOLID_ACCURACY}% correct first. Speed comes after.` : `Aim for ${SOLID_ACCURACY}% correct.` };
  }
  if (!last.pace) return { say: `${accuracy}% correct in your latest week.`, aim: accuracy < 100 ? 'Aim for every answer right.' : 'All correct. Try a harder setting.' };
  const best = Math.max(...points.map((p) => p.pace || 0));
  if (points.length > 1 && last.pace < best * 0.98) {
    return { say: `Your latest is ${pace(last.pace)} a minute. Your best is ${pace(best)}.`, aim: `Aim to beat ${pace(best)} questions a minute.` };
  }
  const target = Math.max(Math.ceil(last.pace * 1.05 * 2) / 2, last.pace + 0.5);
  return {
    say: points.length > 1 ? `${pace(last.pace)} a minute is your fastest of these weeks.` : `You do ${pace(last.pace)} questions a minute.`,
    aim: `Next target: ${pace(target)} questions a minute, still ${SOLID_ACCURACY}% correct or more.`,
  };
}

const pace = (v) => num(Math.round(v * 10) / 10);
const shortDay = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

export function goalHtml(goal, weeks, today) {
  const week = weeks.at(-1);
  const pct = Math.min(100, Math.round((goal.done / goal.goal) * 100));
  const reached = !goal.left;
  const active = new Set(week.rows.map((r) => r.day));
  const line = reached
    ? 'Goal reached. Everything you do now is extra.'
    : goal.daysLeft === 1 ? `${num(goal.left)} to go. Today is the last day.`
      : `${num(goal.left)} to go. That is ${num(goal.perDay)} a day until Sunday.`;
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((name, i) => {
    const day = addDaysYMD(week.start, i);
    const done = active.has(day);
    const said = day > today ? 'still to come' : done ? 'practised' : day === today ? 'not yet' : 'no practice';
    return `<li class="${done ? 'is-done' : ''}${day === today ? ' is-today' : ''}"><span aria-hidden="true">${name.slice(0, 3)}</span><i aria-hidden="true">${done ? '✓' : ''}</i><span class="sr-only">${name}: ${said}</span></li>`;
  }).join('');
  return `<section class="card gr-card gr-goal${reached ? ' is-reached' : ''}" aria-labelledby="gr-goal-h">
    <h2 id="gr-goal-h">This week's goal</h2>
    <p class="gr-big"><b class="num">${num(goal.done)}</b> of <span class="num">${num(goal.goal)}</span> questions</p>
    <div class="gr-bar" role="progressbar" aria-label="This week's goal" aria-valuemin="0" aria-valuemax="${goal.goal}" aria-valuenow="${Math.min(goal.done, goal.goal)}">${goal.done ? `<i style="width:${pct}%"></i>` : ''}</div>
    <p class="gr-say">${esc(line)}</p>
    <ol class="gr-dots" aria-label="Days practised this week">${days}</ol>
    <div class="gr-foot"><a class="btn btn-primary" href="/pages/practice.html">Practise now</a>
      <span class="gr-s">${goal.usual ? `Your usual week is ${num(goal.usual)}. The goal is a little more.` : 'A good first week.'}</span></div></section>`;
}

export function tilesHtml(weeks, streak, rows) {
  const now = weeks.at(-1);
  const before = weeks.at(-2);
  const current = Number(streak?.current_streak) || 0;
  const best = Math.max(current, Number(streak?.best_streak) || 0);
  const byDay = new Map();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) || 0) + r.total);
  const [topDay, topCount] = [...byDay].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]);
  const topWeek = weeks.reduce((a, b) => (b.total > a.total ? b : a));
  const pct = (w) => (w && w.accuracy !== null ? `${Math.round(w.accuracy)}%` : '');
  const tile = (label, value, sub) => `<li class="gr-tile"><span class="gr-l">${esc(label)}</span><b class="gr-v num">${value}</b><span class="gr-s">${esc(sub)}</span></li>`;
  return `<ul class="gr-tiles" aria-label="Your numbers">
    ${tile('Day streak', num(current), current && current === best ? 'Your best so far' : `Best: ${num(best)}`)}
    ${tile('Correct this week', pct(now) || '–', pct(before) ? `Last week: ${pct(before)}` : 'No rounds last week')}
    ${tile('Best recent day', num(topCount), topCount ? `questions, ${shortDay(topDay)}` : 'questions')}
    ${tile('Best recent week', num(topWeek.total), topWeek.total ? (topWeek.current ? 'questions, this week' : `questions, from ${shortDay(topWeek.start)}`) : 'questions')}
  </ul>`;
}

/** The chart's headline says what the columns show. */
export function weeksHeadline(weeks, goal) {
  const past = weeks.slice(0, -1);
  const top = Math.max(0, ...past.map((w) => w.total));
  if (!past.length) return 'Your first week';
  if (goal.done > top) return 'This is your biggest week here';
  const last = past.at(-1).total;
  if (goal.done > last) return `Already ahead of last week by ${num(goal.done - last)}`;
  if (goal.done === last) return 'Level with last week';
  return `${num(last - goal.done + 1)} more to beat last week`;
}

export function weeksHtml(weeks, goal) {
  const max = Math.max(goal.goal, ...weeks.map((w) => w.total));
  const cols = weeks.map((w) => {
    const name = w.current ? 'This week' : shortDay(w.start);
    return `<li class="${w.current ? 'is-now' : ''}"><span class="gr-col" aria-hidden="true"><b class="num">${num(w.total)}</b><i style="height:${((w.total / max) * 100).toFixed(1)}%"></i></span>
      <span class="gr-x" aria-hidden="true">${name}</span><span class="sr-only">${w.current ? 'This week so far' : `Week from ${name}`}: ${num(w.total)} questions</span></li>`;
  }).join('');
  return `<section class="card gr-card" aria-labelledby="gr-wk-h"><h2 id="gr-wk-h">${esc(weeksHeadline(weeks, goal))}</h2>
    <p class="gr-note">Questions you answered each week. The dashed line is this week's goal, ${num(goal.goal)}.</p>
    <div class="gr-weeks"><ol>${cols}</ol><span class="gr-line" aria-hidden="true"><i style="bottom:${((goal.goal / max) * 100).toFixed(1)}%"></i></span></div></section>`;
}

/** Round top for a speed axis. */
export function niceTop(v) {
  const step = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((k) => k * step).find((t) => t >= v);
}

/** One small line chart. Values are written on the first, best and latest points; every point has a tooltip. */
export function lineSvg({ title, points, weeks, value, format, min, max, width }) {
  const W = Math.max(240, Math.round(width));
  const H = 150;
  const box = { l: 40, r: 26, t: 26, b: 24 };
  const inset = 18; // keeps the first point's label off the axis numbers
  const x = (i) => box.l + inset + (weeks.length < 2 ? 0.5 : i / (weeks.length - 1)) * (W - box.l - box.r - inset);
  const y = (v) => H - box.b - ((v - min) / (max - min)) * (H - box.t - box.b);
  const best = points.reduce((a, b) => (value(b) > value(a) ? b : a));
  const marked = new Set([points[0], best, points.at(-1)]);
  const grid = [min, max].map((v) => `<line x1="${box.l}" x2="${W - box.r}" y1="${y(v)}" y2="${y(v)}" class="gr-grid"/><text x="${box.l - 8}" y="${y(v) + 4}" text-anchor="end">${format(v)}</text>`).join('');
  const xs = [...new Set([0, weeks.length - 1])].map((i) => `<text x="${x(i)}" y="${H - 6}" text-anchor="${weeks.length < 2 ? 'middle' : i ? 'end' : 'start'}" ${i ? `dx="${box.r}"` : ''}>${weeks[i].current ? 'This week' : shortDay(weeks[i].start)}</text>`).join('');
  const dots = points.map((p) => {
    const when = weeks[p.week].current ? 'This week' : `Week from ${shortDay(weeks[p.week].start)}`;
    const cx = x(p.week).toFixed(1);
    const cy = y(value(p)).toFixed(1);
    return `<g class="gr-pt"><title>${when}: ${format(value(p))}</title><circle cx="${cx}" cy="${cy}" r="16" fill="transparent"/><circle cx="${cx}" cy="${cy}" r="${p === points.at(-1) ? 5 : 4}" class="gr-dot"/>${marked.has(p) ? `<text x="${cx}" y="${cy < box.t + 16 ? Number(cy) + 22 : cy - 10}" text-anchor="middle" class="gr-val">${format(value(p))}</text>` : ''}</g>`;
  }).join('');
  const said = points.map((p) => `${weeks[p.week].current ? 'this week' : shortDay(weeks[p.week].start)} ${format(value(p))}`).join(', ');
  return `<figure class="gr-fig"><figcaption>${esc(title)}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`${title}: ${said}`)}">${grid}${xs}
    <polyline points="${points.map((p) => `${x(p.week).toFixed(1)},${y(value(p)).toFixed(1)}`).join(' ')}" class="gr-path"/>${dots}</svg></figure>`;
}

/** The two charts, the sentence and the target for one skill. */
export function skillBodyHtml(skill, weeks, width) {
  const { say, aim } = skillAdvice(skill);
  const low = Math.min(...skill.points.map((p) => p.accuracy));
  const timed = skill.points.filter((p) => p.pace);
  const charts = skill.points.length < 2
    ? '<p class="gr-empty">Practise this skill in one more week to see your line.</p>'
    : `${lineSvg({ title: 'Correct answers', points: skill.points, weeks, value: (p) => p.accuracy, format: (v) => `${Math.round(v)}%`, min: low >= 50 ? 50 : 0, max: 100, width })}
      ${timed.length > 1 ? lineSvg({ title: 'Questions a minute', points: timed, weeks, value: (p) => p.pace, format: pace, min: 0, max: niceTop(Math.max(...timed.map((p) => p.pace)) * 1.05), width }) : ''}`;
  return `<p class="gr-say">${esc(say)}</p><p class="gr-aim">${esc(aim)}</p>${charts}
    ${skill.href ? `<a class="btn btn-outline btn-sm" href="${esc(skill.href)}">Practise ${esc(skill.label)}</a>` : ''}`;
}

export function skillCardHtml(skills) {
  return `<section class="card gr-card" aria-labelledby="gr-sk-h"><div class="gr-pick"><h2 id="gr-sk-h">One skill, week by week</h2>
    <label><span class="sr-only">Choose a skill</span><select class="form-select" id="gr-skill">${skills.map((s, i) => `<option value="${i}">${esc(s.label)}</option>`).join('')}</select></label></div>
    <div id="gr-skill-body" aria-live="polite"></div></section>`;
}

function wireSkills(container, skills, weeks) {
  const select = container.querySelector('#gr-skill');
  const body = container.querySelector('#gr-skill-body');
  if (!select || !body) return;
  let width = 0;
  const draw = () => {
    width = body.clientWidth;
    body.innerHTML = skillBodyHtml(skills[Number(select.value)] || skills[0], weeks, width);
  };
  select.addEventListener('change', draw);
  draw();
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => body.clientWidth !== width && draw()).observe(body);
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
    <p class="gr-note">You practised on ${active} of ${past} days. The big number is your questions that day.</p>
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

/** Draws the whole block into `container`. `limit` is how many rows each table was asked for. */
export function renderGrowth(container, { results, activityResults, categories, streak, todayIST, limit = Infinity }) {
  if (!container) return;
  const today = todayIST || getISTDateString(new Date());
  const rows = practiceRows(results, activityResults, categories);
  // A full table was cut off at its oldest row, so weeks up to that day are incomplete.
  const cut = [results, activityResults].filter((t) => (t?.length || 0) >= limit)
    .map((t) => t.map((r) => getISTDateString(r.entry_date || r.created_at)).reduce((a, b) => (b < a ? b : a)))
    .reduce((a, b) => (b > a ? b : a), '');
  const weeks = weekSeries(rows, today, cut);
  const goal = weekGoal(weeks, today);
  const top = `<div class="gr-row">${goalHtml(goal, weeks, today)}${tilesHtml(weeks, streak, rows)}</div>`;
  if (!rows.length) {
    container.innerHTML = top;
    return;
  }
  const skills = skillSeries(weeks);
  container.innerHTML = `${top}
    <div class="gr-row">${weeksHtml(weeks, goal)}${calendarHtml(monthDays(rows, today))}</div>
    <div class="gr-row">${skills.length ? skillCardHtml(skills) : ''}${skillsHtml(skillChanges(rows, today))}</div>`;
  wireSkills(container, skills, weeks);
}
