import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { istHour, isNightOwlTime, nightOwlText, nightOwlHtml, WIND_DOWN_HREF } from '../js/nightOwl.js';
import { isParentsTime, dismissKey, sundayCardHtml } from '../js/sundayParents.js';
import { buildParentSummaryHindi, buildParentShareText, buildParentSummaryText } from '../js/profileView.js';
import { featureInfo } from '../shared/featureFlags.js';

// Times are written in UTC; India is UTC+5:30.
const ist = (ymd, hh, mm = 0) => new Date(Date.parse(`${ymd}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`));

describe('night-owl mode (js/nightOwl.js)', () => {
  it('reads the hour in India time', () => {
    assert.equal(istHour(new Date('2026-12-12T16:30:00Z')), 22);
    assert.equal(istHour(ist('2026-12-13', 0, 15)), 0);
  });

  it('is on from 10 pm to 5 am only', () => {
    assert.equal(isNightOwlTime(ist('2026-12-12', 21, 59)), false);
    assert.equal(isNightOwlTime(ist('2026-12-12', 22, 0)), true);
    assert.equal(isNightOwlTime(ist('2026-12-13', 2, 30)), true);
    assert.equal(isNightOwlTime(ist('2026-12-13', 4, 59)), true);
    assert.equal(isNightOwlTime(ist('2026-12-13', 5, 0)), false);
    assert.equal(isNightOwlTime(ist('2026-12-13', 15, 0)), false);
  });

  it('never blocks and says the streak still counts', () => {
    assert.match(nightOwlText(ist('2026-12-12', 22, 30)), /streak still counts/);
    assert.match(nightOwlText(ist('2026-12-13', 1, 30)), /very late/);
    assert.ok(nightOwlHtml(ist('2026-12-12', 23)).includes(`href="${WIND_DOWN_HREF}"`));
  });
});

const data = {
  profile: { full_name: 'Aarav Sharma', level: 'Level 3' },
  week: { from: '2026-12-07', to: '2026-12-13', rounds: 6, practice_days: 4, correct: 90, total: 100, new_bests: [], new_badges: [] },
  streak: { current: 3 },
  week_xp: 120,
};

describe('Sunday parents card (js/sundayParents.js)', () => {
  it('shows on Sunday from 4 pm India time', () => {
    // 13 Dec 2026 is a Sunday.
    assert.equal(isParentsTime(ist('2026-12-13', 15, 59)), false);
    assert.equal(isParentsTime(ist('2026-12-13', 16, 0)), true);
    assert.equal(isParentsTime(ist('2026-12-13', 23, 59)), true);
    assert.equal(isParentsTime(ist('2026-12-14', 0, 30)), false);
    assert.equal(isParentsTime(ist('2026-12-12', 18, 0)), false);
    // 10:30 UTC Sunday is 4 pm IST Sunday.
    assert.equal(isParentsTime(new Date('2026-12-13T10:30:00Z')), true);
  });

  it('hides for one week at a time', () => {
    assert.equal(dismissKey(ist('2026-12-13', 17)), 'trendz.parentsCard.2026-12-13');
    assert.notEqual(dismissKey(ist('2026-12-13', 17)), dismissKey(ist('2026-12-20', 17)));
  });

  it('Hindi summary uses the same numbers and first name only', () => {
    const hi = buildParentSummaryHindi(data);
    assert.match(hi, /Aarav का इस हफ्ते/);
    assert.match(hi, /4 दिन अभ्यास किया \(6 राउंड\)/);
    assert.match(hi, /100 में से 90 सही \(90%\)/);
    assert.match(hi, /लगातार 3 दिन/);
    assert.ok(!hi.includes('Sharma'));
    const none = buildParentSummaryHindi({ profile: { full_name: 'Diya' }, week: {} });
    assert.match(none, /अभी तक ऑनलाइन अभ्यास नहीं किया/);
  });

  it('share text is English then Hindi; the card links WhatsApp', () => {
    const share = buildParentShareText(data);
    assert.ok(share.startsWith(buildParentSummaryText(data)));
    assert.ok(share.endsWith(buildParentSummaryHindi(data)));
    const html = sundayCardHtml(data);
    assert.ok(html.includes('href="https://wa.me/?text='));
    assert.ok(html.includes(encodeURIComponent('नमस्ते').slice(0, 0) || 'Hindi version'));
  });

  it('both switches start as owner preview', () => {
    assert.equal(featureInfo('night_owl').default, 'owner_only');
    assert.equal(featureInfo('parents_sunday').default, 'owner_only');
  });
});
