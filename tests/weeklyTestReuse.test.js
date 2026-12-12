import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDaysYmd, addDaysIso, weeklyTitle, weeksToShift, latestTest, nextWeekDraft } from '../js/weeklyTestReuse.js';

const test22 = {
  id: 't1', title: 'Weekly Test 22 Nov.', test_date: '2026-11-22', test_type: 'online', audience_level: null, notes: '',
  opens_at: '2026-11-21T18:31:00+00:00', closes_at: '2026-11-22T18:29:00+00:00', remind_days_before: 7, created_at: '2026-11-20T10:00:00Z',
};
const sections = [
  { id: 's2', test_id: 't1', position: 2, kind: 'basics', category_id: 'c1', seconds: 60 },
  { id: 's1', test_id: 't1', position: 1, kind: 'elements', activity_key: 'squares_combined' },
];

describe('weekly test reuse (js/weeklyTestReuse.js)', () => {
  it('date helpers', () => {
    assert.equal(addDaysYmd('2026-11-22', 7), '2026-11-29');
    assert.equal(addDaysYmd('2026-12-29', 7), '2027-01-05');
    assert.equal(addDaysIso('2026-11-21T18:31:00Z', 7), '2026-11-28T18:31:00.000Z');
    assert.equal(addDaysIso(null, 7), null);
    assert.equal(weeklyTitle('2026-12-19'), 'Weekly Test 19 Dec');
  });

  it('moves a test enough whole weeks to land on or after today, at least one', () => {
    assert.equal(weeksToShift('2026-12-12', '2026-12-12'), 1);
    assert.equal(weeksToShift('2026-12-12', '2026-12-13'), 1);
    assert.equal(weeksToShift('2026-11-22', '2026-12-12'), 3);
    assert.equal(weeksToShift('2026-11-22', '2026-12-13'), 3);
    assert.equal(weeksToShift('2026-11-22', '2026-12-14'), 4);
  });

  it('picks the newest test', () => {
    assert.equal(latestTest([{ id: 'a', test_date: '2026-11-05' }, test22, { id: 'c', test_date: '2026-11-14' }]).id, 't1');
    assert.equal(latestTest([]), null);
  });

  it('builds next week\'s draft: same sections in order without ids, window moved', () => {
    const d = nextWeekDraft(test22, sections, '2026-12-12');
    assert.equal(d.test_date, '2026-12-13');
    assert.equal(d.title, 'Weekly Test 13 Dec');
    assert.equal(d.test_type, 'online');
    assert.equal(d.opens_at, '2026-12-12T18:31:00.000Z');
    assert.equal(d.closes_at, '2026-12-13T18:29:00.000Z');
    assert.deepEqual(d.sections.map((s) => s.kind), ['elements', 'basics']);
    assert.ok(d.sections.every((s) => !('id' in s) && !('test_id' in s)));
    assert.equal(d.sections[1].category_id, 'c1');
  });

  it('keeps a custom title', () => {
    const d = nextWeekDraft({ ...test22, title: 'Square 1 to 25', test_type: 'offline', opens_at: null }, [], '2026-11-23');
    assert.equal(d.title, 'Square 1 to 25');
    assert.equal(d.test_type, 'offline');
    assert.equal(d.opens_at, null);
  });
});
