/** Student Progress page: js/progressGrowth.js and how the page uses it. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import {
  calendarHtml, monthDays, practiceRows, renderGrowth, shade, skillChanges, skillAdvice, skillBodyHtml, skillLabel,
  skillSeries, skillsHtml, tilesHtml, goalHtml, weekGoal, weekSeries, weeksHeadline, weeksHtml, niceTop,
} from '../js/progressGrowth.js';
import { addDaysYMD } from '../js/periods.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const TODAY = '2026-12-23'; // a Wednesday
const CATS = [
  { id: 'a', name: '1dx1d', section: 'basics' },
  { id: 'b', name: '1d4r', section: 'basics' },
  { id: 'r', name: 'Round 1', section: 'round' },
];
const res = (ago, over = {}) => ({ category_id: 'a', entry_date: addDaysYMD(TODAY, -ago), correct: 9, total: 10, time_seconds: 60, ...over });
const flash = (ago, correct = 1) => ({ activity_type: 'flash_anzan', activity_name: '1D 5R', entry_date: addDaysYMD(TODAY, -ago), correct, total: 1, time_seconds: 5 });
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const rows = (r, a = []) => practiceRows(r, a, CATS);

describe('practice rows', () => {
  it('names skills the way students read them', () => {
    assert.equal(skillLabel('1dx1d', 'basics'), '1D × 1D');
    assert.equal(skillLabel('2d/1d', 'basics'), '2D ÷ 1D');
    assert.equal(skillLabel('1d4r', 'basics'), '1D4R');
    assert.equal(skillLabel('Round 1', 'round'), 'Round 1');
  });

  it('drops empty rounds, caps correct at total, ignores Flash Anzan time', () => {
    const out = rows([res(0, { total: 0 }), res(0, { correct: 12 })], [flash(0)]);
    assert.equal(out.length, 2);
    assert.equal(out[0].correct, 10);
    assert.deepEqual([out[1].key, out[1].seconds], ['flash', 0]);
  });

  it('a round in a removed category still counts as practice but is not a skill', () => {
    const out = rows(many(4, () => res(0, { category_id: 'gone', correct: 1 })));
    assert.equal(weekSeries(out, TODAY).at(-1).total, 40);
    assert.deepEqual(skillChanges(out, TODAY), { better: [], next: [] });
  });
});

describe('weeks and goal', () => {
  it('weeks run Monday to Sunday and start at the first practice', () => {
    const w = weekSeries(rows([res(0), res(2), res(3), res(9), res(23)]), TODAY);
    assert.deepEqual(w.map((x) => [x.start, x.total]), [['2026-11-30', 10], ['2026-12-07', 0], ['2026-12-14', 20], ['2026-12-21', 20]]);
    assert.equal(weekSeries([], TODAY).length, 1);
    assert.equal(weekSeries(rows([res(200)]), TODAY).length, 1);
  });

  it('drops weeks the row limit cut in half', () => {
    const list = [res(0), res(9), res(16), res(23)]; // oldest: 30 November, a Monday
    assert.equal(weekSeries(rows(list), TODAY, '2026-11-30')[0].start, '2026-12-07');
    const box = { querySelector: () => null };
    renderGrowth(box, { results: list, activityResults: [], categories: CATS, streak: null, todayIST: TODAY, limit: 4 });
    assert.doesNotMatch(box.innerHTML, /Week from 30 Nov/);
  });

  it('the goal is a little above the usual week and never below 50', () => {
    const w = weekSeries(rows([...many(10, () => res(9)), ...many(20, () => res(16)), res(0)]), TODAY);
    const g = weekGoal(w, TODAY);
    assert.deepEqual(g, { goal: 170, done: 10, left: 160, daysLeft: 5, perDay: 32, usual: 150 });
    assert.match(goalHtml(g, w, TODAY), /160 to go\. That is 32 a day until Sunday/);
    assert.equal(weekGoal(weekSeries([], TODAY), TODAY).goal, 50);
    assert.equal(weekGoal(weekSeries([], '2026-12-27'), '2026-12-27').daysLeft, 1);
  });

  it('says when the goal is reached', () => {
    const w = weekSeries(rows(many(6, () => res(0))), TODAY);
    assert.match(goalHtml(weekGoal(w, TODAY), w, TODAY), /Goal reached/);
  });

  it('the headline matches the columns', () => {
    const head = (list) => { const w = weekSeries(rows(list), TODAY); return weeksHeadline(w, weekGoal(w, TODAY)); };
    assert.equal(head([res(0)]), 'Your first week');
    assert.equal(head([res(0), res(0), res(9)]), 'This is your biggest week here');
    assert.equal(head([res(0), res(0), res(9), ...many(3, () => res(16))]), 'Already ahead of last week by 10');
    assert.equal(head([res(0), res(9)]), 'Level with last week');
    assert.equal(head([res(0), res(9), res(9)]), '11 more to beat last week');
  });

  it('columns never pass the top, and best numbers are right', () => {
    const r = rows([res(0), ...many(30, () => res(9))]);
    const w = weekSeries(r, TODAY);
    for (const [, h] of weeksHtml(w, weekGoal(w, TODAY)).matchAll(/height:([\d.]+)%/g)) assert.ok(Number(h) <= 100);
    const tiles = tilesHtml(w, { current_streak: 1, best_streak: 5 }, r);
    assert.match(tiles, /Best: 5/);
    assert.match(tiles, /300<\/b><span class="gr-s">questions, 14 Dec/);
  });
});

describe('one skill, week by week', () => {
  const advice = (list) => skillAdvice(skillSeries(weekSeries(rows(list), TODAY))[0]);
  it('asks for accuracy first', () => {
    assert.match(advice([res(0, { correct: 6 })]).aim, /90% correct first/);
  });
  it('points at the best speed, then past it', () => {
    assert.match(advice([res(0, { time_seconds: 60 }), res(9, { time_seconds: 30 })]).aim, /beat 20 questions/);
    const up = advice([res(0, { time_seconds: 30 }), res(9, { time_seconds: 60 })]);
    assert.match(up.say, /20 a minute is your fastest of these weeks/);
    assert.match(up.aim, /Next target: 21 questions/);
  });
  it('draws a line only from two weeks on', () => {
    const w1 = weekSeries(rows([res(0)]), TODAY);
    assert.doesNotMatch(skillBodyHtml(skillSeries(w1)[0], w1, 400), /<svg/);
    const w2 = weekSeries(rows([res(0), res(9)]), TODAY);
    const html = skillBodyHtml(skillSeries(w2)[0], w2, 400);
    assert.equal(html.match(/<svg/g).length, 2);
    assert.doesNotMatch(html, /NaN|Infinity/);
  });
  it('leaves out weeks with only a few answers', () => {
    assert.deepEqual(skillSeries(weekSeries(rows([], many(4, () => flash(0))), TODAY)), []);
    assert.match(skillAdvice(skillSeries(weekSeries(rows([], many(6, (i) => flash(0, i % 2))), TODAY))[0]).aim, /^Aim for 90% correct\.$/);
  });
  it('axis top is round and holds the value', () => {
    for (const [v, t] of [[0.4, 1], [3.2, 4], [22, 30], [95, 100]]) assert.equal(niceTop(v), t);
  });
});

describe('4-week calendar', () => {
  it('starts on a Monday, holds today, and marks days to come', () => {
    const days = monthDays(rows([res(0), res(0)]), TODAY);
    assert.equal(days.length, 28);
    assert.equal(days[0].day, '2026-11-30');
    assert.equal(days.at(-1).day, '2026-12-27');
    assert.equal(days.filter((d) => d.ahead).length, 4);
    assert.equal(days.find((d) => d.today).questions, 20);
    const html = calendarHtml(days);
    assert.match(html, /You practised on 1 of 24 days/);
    assert.match(html, /Wednesday 23 December: 20 questions/);
  });

  it('ends today when today is a Sunday', () => {
    const days = monthDays([], '2026-12-27');
    assert.equal(days.at(-1).day, '2026-12-27');
    assert.equal(days.filter((d) => d.ahead).length, 0);
  });

  it('shades by the busiest day', () => {
    assert.deepEqual([shade(0, 100), shade(1, 100), shade(50, 100), shade(100, 100), shade(5, 0)], [0, 1, 2, 4, 4]);
  });
});

describe('what got better', () => {
  it('shows a faster pace when accuracy held', () => {
    const { better } = skillChanges(rows([...many(3, (i) => res(i)), ...many(3, (i) => res(14 + i, { time_seconds: 120 }))]), TODAY);
    assert.deepEqual([better[0].label, better[0].kind, better[0].from, better[0].to], ['1D × 1D', 'pace', 5, 10]);
  });

  it('does not praise speed bought with mistakes', () => {
    const list = [...many(3, (i) => res(i, { correct: 5 })), ...many(3, (i) => res(20 + i, { time_seconds: 120 }))];
    const { better, next } = skillChanges(rows(list), TODAY);
    assert.deepEqual(better, []);
    assert.deepEqual([next[0].label, next[0].accuracy], ['1D × 1D', 50]);
  });

  it('needs three rounds and thirty questions on both sides', () => {
    assert.deepEqual(skillChanges(rows([...many(2, (i) => res(i)), ...many(3, (i) => res(20 + i, { correct: 1 }))]), TODAY).better, []);
    assert.deepEqual(skillChanges(rows([...many(3, (i) => res(i)), ...many(3, (i) => res(20 + i, { correct: 1, total: 5 }))]), TODAY).better, []);
  });

  it('counts Flash Anzan by accuracy only', () => {
    const { better } = skillChanges(rows([], [...many(10, (i) => flash(i % 3)), ...many(10, (i) => flash(20, i % 2))]), TODAY);
    assert.deepEqual([better[0].label, better[0].kind], ['Flash Anzan', 'accuracy']);
  });

  it('escapes names', () => {
    assert.doesNotMatch(skillsHtml({ better: [], next: [{ label: '<img>', href: '', accuracy: 10 }] }), /<img>/);
  });
});

describe('page', () => {
  it('a new student gets a way to start', () => {
    const box = {};
    renderGrowth(box, { results: [], activityResults: [], categories: [], streak: null, todayIST: TODAY });
    assert.match(box.innerHTML, /href="\/pages\/practice\.html"/);
    renderGrowth(null, {});
  });

  it('growth comes first and the score sheet only shows for students with rounds', () => {
    const html = read('pages/progress.html');
    assert.ok(html.indexOf('growth-container') < html.indexOf('attendance-card-container'));
    assert.ok(html.indexOf('attendance-card-container') < html.indexOf('score-sheet-card'));
    assert.match(html, /id="score-sheet-card" hidden/);
    assert.match(read('js/progress.js'), /sheetCard\.hidden = !scoreSheetData\.studentRounds\?\.length/);
  });
});
