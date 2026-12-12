import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  daysSince, firstName, slippingAway, parentMessage, whatsappHref, slippingAwayHtml, demoOverview,
} from '../js/slippingAway.js';

const students = [
  { id: 'a', full_name: 'Aarav Sharma', student_code: 'BAR_01', active: true },
  { id: 'b', full_name: 'Diya Patel', student_code: 'BAR_02', active: true },
  { id: 'c', full_name: 'Kabir Rao', student_code: 'BAR_03', active: true },
  { id: 'd', full_name: 'Isha Jain', student_code: 'BAR_04', active: false },
  { id: 'e', full_name: 'Neel Shah', student_code: 'BAR_05', active: true },
  { id: 'f', full_name: 'Riya Sen', student_code: 'BAR_06', active: true },
];
const overview = {
  today: '2026-12-12',
  students: [
    { id: 'a', active: true, last_practice: '2026-12-08' }, // 4 days
    { id: 'b', active: true, last_practice: '2026-12-11' }, // 1 day
    { id: 'c', active: true, last_practice: '2026-12-06' }, // 6 days
    { id: 'd', active: true, last_practice: '2026-12-08' }, // roster says inactive
    { id: 'e', active: true, last_practice: '2026-12-05' }, // 7 days: pause list, not here
    { id: 'f', active: false, last_practice: '2026-12-09', reason: 'inactivity' },
    { id: 'g', active: true, last_practice: null }, // never practised
    { id: 'x', active: true, last_practice: '2026-12-09' }, // not in the roster
  ],
};

describe('slipping away (js/slippingAway.js)', () => {
  it('counts whole days', () => {
    assert.equal(daysSince('2026-12-08', '2026-12-12'), 4);
    assert.equal(daysSince('2026-11-28', '2026-12-02'), 4);
    assert.equal(daysSince(null, '2026-12-12'), null);
    assert.equal(daysSince('2026-12-13', '2026-12-12'), 0);
  });

  it('lists active students idle 3 to 6 days, longest first', () => {
    const list = slippingAway(overview, students);
    assert.deepEqual(list.map((s) => [s.id, s.days]), [['c', 6], ['a', 4]]);
    assert.deepEqual(slippingAway(null, students), []);
    assert.deepEqual(slippingAway({ today: '2026-12-12' }, students), []);
  });

  it('writes a short English and Hindi parent message with first names only', () => {
    const text = parentMessage({ name: 'Aarav Sharma', days: 4 }, 'Anita Verma');
    assert.match(text, /^Namaste! Aarav has not practised abacus for 4 days/);
    assert.match(text, /नमस्ते! Aarav ने 4 दिनों से/);
    assert.match(text, /- Anita, Trendz Abacus$/);
    assert.ok(!text.includes('Sharma'));
    assert.match(parentMessage({ name: '', days: 3 }), /Your child has not practised/);
    assert.equal(firstName('  Diya  Patel '), 'Diya');
  });

  it('builds a wa.me link with no phone number', () => {
    const href = whatsappHref('Hi & bye');
    assert.equal(href, 'https://wa.me/?text=Hi%20%26%20bye');
  });

  it('renders rows and escapes names', () => {
    assert.equal(slippingAwayHtml([], 'T'), '');
    const html = slippingAwayHtml([{ id: 'a', name: '<b>Aarav</b>', code: 'BAR_01', days: 4 }], 'T');
    assert.ok(html.includes('&lt;b&gt;Aarav&lt;/b&gt;'));
    assert.ok(html.includes('4 days since practice'));
    assert.ok(html.includes('href="https://wa.me/?text='));
  });

  it('demo overview gives some students in the window', () => {
    const ov = demoOverview(students, '2026-12-12');
    assert.ok(slippingAway(ov, students).length >= 1);
  });
});
