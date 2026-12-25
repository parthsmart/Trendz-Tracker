/** Student Progress page: js/progressGrowth.js, js/practiceHistory.js and how the page uses them. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import {
  bestScores, calendarHtml, calendarWeeks, niceTop, practiceMenu, practiceRows, renderGrowth, roundTotals,
  roundsText, scoreHtml, scoreSeries, shade, skillLabel, tilesHtml, weekHtml, weekTotals,
} from '../js/progressGrowth.js';
import { readAllPages } from '../js/practiceHistory.js';
import { addDaysYMD } from '../js/periods.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const TODAY = '2026-12-23'; // a Wednesday
const CATS = [
  { id: 'a', name: '1dx1d', section: 'basics' },
  { id: 'b', name: '1d4r', section: 'basics' },
  { id: 'r', name: 'ADD', section: 'round' },
];
const res = (ago, over = {}) => ({ category_id: 'b', entry_date: addDaysYMD(TODAY, -ago), correct: 18, total: 20, time_seconds: 60, source: 'site', ...over });
const act = (type, name, over = {}) => ({ activity_type: type, activity_name: name, created_at: `${TODAY}T06:00:00Z`, correct: 1, total: 1, time_seconds: 15, settings: { session_id: 's', digits: 2 }, ...over });
const rows = (results, activityResults = [], simpleResults = []) => practiceRows({ results, activityResults, simpleResults, categories: CATS });

describe('practice rows', () => {
  it('counts one minute as one round, 30 seconds as half and 2 minutes as 2', () => {
    assert.deepEqual(rows([res(0), res(0, { time_seconds: 30 }), res(0, { time_seconds: 120 })]).map((r) => r.rounds), [1, 0.5, 2]);
  });

  it('keeps only website practice, and leaves Jr.MCWC rounds to the score sheet', () => {
    assert.equal(rows([res(0, { source: 'typed' }), res(0, { category_id: 'r' }), res(0, { category_id: 'gone' }), res(0, { total: 0 }), res(0, { time_seconds: null })]).length, 0);
    assert.equal(rows([], [act('flash_anzan', 'Flash', { settings: { digits: 2 } })]).length, 0);
    assert.equal(rows([], [], [{ activity_key: 'table_2', source: 'offline', correct: 5, total: 5, time_seconds: 60, practiced_on: TODAY }]).length, 0);
  });

  it('sorts every kind of practice into a category and a type', () => {
    const out = rows([res(0)], [
      act('flash_anzan', 'Flash anzan'), act('memoriad', 'Mental Additions'), act('rush', 'Rush · All four · 1 min'),
      act('element', 'Day Codes', { total: 20, correct: 10, settings: { session_id: 's', attempted: 12, drill: 'day_codes' } }), act('other', 'x'),
    ], [{ activity_key: 'table_2', source: 'online', correct: 5, total: 5, time_seconds: 60, practiced_on: TODAY }]);
    assert.deepEqual(out.map((r) => [r.section, r.label]), [['basics', '1D4R'], ['flash', '2-digit numbers'], ['memoriad', 'Additions'],
      ['rush', 'All four · 1 min'], ['elements', 'Day Codes'], ['simple', 'Table of 2']]);
    assert.equal(out[4].attempted, 12);
    assert.equal(out[4].href, '/pages/element-drill.html?drill=day_codes');
    assert.equal(skillLabel('2d/1d'), '2D ÷ 1D');
  });
});

describe('dropdowns', () => {
  it('list only what was practised and start with the most practised lately', () => {
    const { sections, start } = practiceMenu(rows([res(1), res(60, { category_id: 'a' }), res(60, { category_id: 'a' })], [act('flash_anzan', 'Flash')]), TODAY);
    assert.deepEqual(sections.map((s) => s.key), ['basics', 'flash']);
    assert.equal(start, 'basics');
    assert.deepEqual(sections[0].types.map((t) => t.label), ['1D4R', '1D × 1D']);
    assert.equal(sections[1].types[0].href, '/pages/flash.html');
  });

  it('are empty without practice', () => assert.deepEqual(practiceMenu([], TODAY), { sections: [], start: '' }));
});

describe('rounds', () => {
  it('adds up today and this month', () => {
    assert.deepEqual(roundTotals(rows([res(0), res(0, { time_seconds: 30 }), res(2, { time_seconds: 300 }), res(40, { time_seconds: 240 })]), TODAY), { today: 1.5, month: 6.5 });
    assert.equal(roundsText(0.5), '0.5');
    assert.equal(roundsText(7.04), '7');
  });

  it('counts the questions of this week and last week, without a goal', () => {
    const week = weekTotals(rows([res(0), res(2, { total: 40, time_seconds: 120 }), res(3), res(10)]), TODAY); // Monday was 2 days ago
    assert.deepEqual(week, { questions: 60, rounds: 3, last: 20 });
    const html = weekHtml('1D4R', '/x', week, { month: 5 });
    assert.match(html, />60<\/b> questions/);
    assert.match(html, /3 rounds this week, 5 this month/);
    assert.doesNotMatch(html, /goal|to go/i);
  });
});

describe('best scores', () => {
  it('finds the best of any day, of this month, and with nothing wrong', () => {
    const best = bestScores(rows([res(40, { total: 40, correct: 38 }), res(3, { total: 39, correct: 36 }), res(5, { total: 36, correct: 36 }), res(4, { total: 30, correct: 30 })]), TODAY);
    assert.deepEqual([best.day, best.month, best.perfect].map((p) => `${p.correct}/${p.attempted}`), ['38/40', '36/36', '36/36']);
    const html = tilesHtml(1, best);
    assert.match(html, /38\/40<\/b><span class="gr-s">in one minute, 13 Nov/);
    assert.match(html, /36\/36<\/b><span class="gr-s">all correct, 18 Dec/);
  });

  it('never rounds a score with a mistake up to a perfect one', () => {
    const list = rows([res(0, { total: 100, correct: 99, time_seconds: 120 })]);
    assert.equal(bestScores(list, TODAY).perfect, null);
    assert.equal(bestScores(list, TODAY).day.correct, 49);
    assert.match(tilesHtml(0, bestScores(list, TODAY)), /no round without a mistake yet/);
  });

  it('keeps Memoriad scores as they were made', () => {
    const list = rows([], [act('memoriad', 'Mental Additions', { total: 10, correct: 9, time_seconds: 420 })]);
    assert.deepEqual(bestScores(list, TODAY).day, { day: TODAY, attempted: 10, correct: 9 });
    assert.match(tilesHtml(7, bestScores(list, TODAY), 'memoriad'), /in one round/);
    assert.match(scoreHtml(list), /10 attempted, 9 correct/);
  });

  it('is empty without practice', () => assert.deepEqual(bestScores([], TODAY), { day: null, month: null, perfect: null }));
});

describe('practice calendar', () => {
  it('has full weeks from Monday, ending with this week', () => {
    const weeks = calendarWeeks(rows([res(0)]), TODAY);
    assert.equal(weeks.length, 26);
    assert.equal(weeks.at(-1)[0].day, '2026-12-21');
    assert.deepEqual(weeks.at(-1).map((d) => d.ahead), [false, false, false, true, true, true, true]);
    assert.equal(weeks.at(-1)[2].rounds, 1);
    assert.match(calendarHtml(weeks), /Wednesday 23 December: 1 round</);
  });

  it('gets darker with more rounds', () => assert.deepEqual([0, 0.5, 3, 5.9, 6, 9, 10, 50].map(shade), [0, 1, 2, 2, 3, 3, 4, 4]));
});

describe('score graph', () => {
  it('takes the most attempted and the most correct of a day, even from two rounds', () => {
    assert.deepEqual(scoreSeries(rows([res(0, { total: 30, correct: 15 }), res(0, { total: 22, correct: 21 })])), [{ start: TODAY, attempted: 30, correct: 21 }]);
  });

  it('compares long and short rounds as one-minute scores and skips very short ones', () => {
    assert.deepEqual(scoreSeries(rows([res(0, { time_seconds: 30, total: 10, correct: 9 }), res(1, { time_seconds: 120, total: 40, correct: 30 }), res(2, { time_seconds: 5 })])),
      [{ start: '2026-12-22', attempted: 20, correct: 15 }, { start: TODAY, attempted: 20, correct: 18 }]);
  });

  it('can show the best of each week and month', () => {
    const list = rows([res(0, { total: 25 }), res(2, { total: 30 }), res(5, { total: 28 }), res(30)]);
    assert.deepEqual(scoreSeries(list, 'week').map((p) => [p.start, p.attempted]), [['2026-11-23', 20], ['2026-12-14', 28], ['2026-12-21', 30]]);
    assert.deepEqual(scoreSeries(list, 'month').map((p) => [p.start, p.attempted]), [['2026-11-01', 20], ['2026-12-01', 30]]);
  });

  it('counts Flash Anzan tries and right answers of a day', () => {
    const list = rows([], [act('flash_anzan', 'Flash'), act('flash_anzan', 'Flash', { correct: 0 })]);
    assert.deepEqual(scoreSeries(list), [{ start: TODAY, attempted: 2, correct: 1 }]);
    assert.match(scoreHtml(list), /Tries/);
  });

  it('has a round top and no percentages', () => {
    assert.deepEqual([1, 7, 38, 41].map(niceTop), [4, 8, 40, 50]);
    assert.doesNotMatch(scoreHtml(rows([res(0)])).replace(/height:[\d.]+%/g, ''), /%/);
    assert.match(scoreHtml(rows([res(0)])), /20 attempted, 18 correct/);
  });
});

describe('loading', () => {
  it('reads every page and fails when one fails', async () => {
    const all = Array.from({ length: 1500 }, (_, i) => i);
    const query = () => ({ range: async (a, b) => ({ data: all.slice(a, b + 1) }) });
    assert.equal((await readAllPages(query)).length, 1500);
    await assert.rejects(readAllPages(() => ({ range: async () => ({ error: { message: 'no' } }) })), /no/);
  });
});

describe('page', () => {
  it('invites a new student to practise', () => {
    const el = { innerHTML: '' };
    renderGrowth(el, { results: [], activityResults: [], simpleResults: [], categories: [], todayIST: TODAY });
    assert.match(el.innerHTML, /No rounds yet/);
  });

  it('no longer has the skills section or the weekly percentage tables', () => {
    const page = read('pages/progress.html');
    for (const gone of ['skill-panel', 'data-week-tab', 'basics-week-container']) assert.ok(!page.includes(gone), gone);
    assert.doesNotMatch(read('js/progress.js'), /skillPanel|renderBasicsThisWeek/);
  });
});

describe('Jr.MCWC in the category dropdown', () => {
  const draw = (results, sheetCard) => {
    const parts = new Map();
    const part = (id) => {
      if (!parts.has(id)) parts.set(id, { hidden: false, value: '0', innerHTML: '', on: {}, addEventListener(name, fn) { this.on[name] = fn; } });
      return parts.get(id);
    };
    const el = { innerHTML: '', querySelector: part };
    part('#gr-section').value = results.length ? 'basics' : 'jrmcwc';
    renderGrowth(el, { results, activityResults: [], simpleResults: [], categories: CATS, todayIST: TODAY, sheetCard });
    return { el, part };
  };

  it('shows the score sheet instead of the graphs only while it is picked', () => {
    const sheet = { hidden: true };
    const { el, part } = draw([res(0)], sheet);
    assert.match(el.innerHTML, /<option value="jrmcwc">Jr\.MCWC<\/option>/);
    assert.deepEqual([sheet.hidden, part('#gr-body').hidden], [true, false]);
    part('#gr-section').value = 'jrmcwc';
    part('#gr-section').on.change();
    assert.deepEqual([sheet.hidden, part('#gr-body').hidden, part('#gr-type-box').hidden], [false, true, true]);
    part('#gr-section').value = 'basics';
    part('#gr-section').on.change();
    assert.deepEqual([sheet.hidden, part('#gr-body').hidden], [true, false]);
  });

  it('opens on the sheet for a student with only competition rounds, and is absent without them', () => {
    const sheet = { hidden: true };
    assert.match(draw([], sheet).el.innerHTML, /value="jrmcwc" selected/);
    assert.equal(sheet.hidden, false);
    assert.doesNotMatch(draw([res(0)], null).el.innerHTML, /jrmcwc/);
  });
});
