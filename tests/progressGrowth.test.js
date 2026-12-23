/** Student Progress page: js/progressGrowth.js and how the page uses it. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import {
  calendarHtml, monthDays, practiceRows, renderGrowth, shade, skillChanges, skillLabel, skillsHtml, tilesHtml, weekTotals,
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
    assert.equal(weekTotals(out, TODAY).now.total, 40);
    assert.deepEqual(skillChanges(out, TODAY), { better: [], next: [] });
  });
});

describe('last 7 days', () => {
  it('splits exactly at 7 and 14 days', () => {
    const w = weekTotals(rows([res(0), res(6), res(6), res(7), res(13), res(14)]), TODAY);
    assert.deepEqual([w.now.days, w.now.total, w.before.days, w.before.total], [2, 30, 2, 20]);
  });

  it('says more, fewer, less or the same', () => {
    const html = tilesHtml(weekTotals(rows([res(0, { correct: 8 }), res(7), res(8)]), TODAY), { current_streak: 1, best_streak: 5 });
    assert.match(html, /▼ 1 fewer than/);
    assert.match(html, /▼ 10% less than/);
    assert.match(html, /Best: 5/);
    assert.match(tilesHtml(weekTotals([], TODAY), null), /No rounds in the last 7 days/);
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
    assert.match(html, /Wednesday, 23 December: 20 questions|Wednesday 23 December: 20 questions/);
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
    assert.ok(html.indexOf('growth-container') < html.indexOf('charts-wrapper-container'));
    assert.ok(html.indexOf('charts-wrapper-container') < html.indexOf('score-sheet-card'));
    assert.match(html, /id="score-sheet-card" hidden/);
    assert.match(read('js/progress.js'), /sheetCard\.hidden = !scoreSheetData\.studentRounds\?\.length/);
  });
});
