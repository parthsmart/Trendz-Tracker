import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toFriendlyBand,
  shouldUseBands,
  boardUsesBands,
  isYoungLevel,
  isStaffViewer,
  friendlyBandsEnabled,
  groupRowsByBand,
  bandRowsForViewer,
  bandSentence,
  bandChipHtml,
  trackImprovement,
  improvementLine,
  rememberBoardPosition,
  weekKeyFor,
  FRIENDLY_BANDS_FLAG,
} from '../shared/leaderboardBands.js';

const ka2 = { role: 'student', level: 'KA-2' };
const l4 = { role: 'student', level: 'Level 4' };
const teacher = { role: 'teacher', level: 'Teacher' };

test('band maths: podium, percentages and growing', () => {
  assert.equal(toFriendlyBand(1, 200).key, 'top3');
  assert.equal(toFriendlyBand(3, 200).key, 'top3');
  assert.ok(toFriendlyBand(2, 200).podium);
  assert.equal(toFriendlyBand(4, 200).key, 'top10');
  assert.equal(toFriendlyBand(20, 200).key, 'top10');
  assert.equal(toFriendlyBand(21, 200).key, 'top25');
  assert.equal(toFriendlyBand(50, 200).key, 'top25');
  assert.equal(toFriendlyBand(51, 200).key, 'top50');
  assert.equal(toFriendlyBand(100, 200).key, 'top50');
  assert.equal(toFriendlyBand(101, 200).key, 'growing');
  assert.equal(toFriendlyBand(214, 214).key, 'growing');
});

test('band maths: bad input and unknown total never throw', () => {
  for (const r of [0, -1, NaN, null, undefined, 'abc']) assert.equal(toFriendlyBand(r, 10).key, 'growing');
  assert.equal(toFriendlyBand(2).key, 'top3');
  assert.equal(toFriendlyBand(5).key, 'growing');
  // A rank above the total (stale total) is treated as the bottom of the group.
  assert.equal(toFriendlyBand(12, 10).key, 'growing');
  // Small groups: everyone in a group of three is on the podium.
  assert.equal(toFriendlyBand(3, 3).key, 'top3');
  assert.equal(toFriendlyBand(4, 8).key, 'top50');
});

test('band copy never says "last" or shows a number', () => {
  for (let r = 1; r <= 300; r += 7) {
    const b = toFriendlyBand(r, 300);
    const s = bandSentence(b) + bandChipHtml(b).replace(/<[^>]*>/g, '');
    assert.doesNotMatch(s, /last/i);
    assert.doesNotMatch(s.replace(/10%|25%|Top 3/g, ''), /#\d|\b\d{2,}(st|nd|rd|th)\b/);
  }
  assert.equal(bandSentence(toFriendlyBand(30, 200)), "You're in the 🚀 Top 25%!");
});

test('young levels in any spelling', () => {
  for (const l of ['KA-1', 'ka2', 'KA 3', 'Ka-1']) assert.ok(isYoungLevel(l), l);
  for (const l of ['Level 1', 'KA-4', '', null, 'Graduate']) assert.ok(!isYoungLevel(l), String(l));
});

test('who sees bands versus exact ranks', () => {
  // KA viewer: bands everywhere, including older students' rows.
  assert.equal(shouldUseBands(ka2), true);
  assert.equal(shouldUseBands(ka2, l4), true);
  assert.equal(boardUsesBands(ka2), true);
  // Older viewer: exact ranks, except on a KA student's row.
  assert.equal(shouldUseBands(l4), false);
  assert.equal(shouldUseBands(l4, l4), false);
  assert.equal(shouldUseBands(l4, { level: 'KA-1' }), true);
  assert.equal(boardUsesBands(l4), false);
  // Staff always see exact ranks.
  for (const role of ['teacher', 'centre_head', 'director', 'owner', 'admin']) {
    const staff = { role, level: 'KA-1' };
    assert.equal(isStaffViewer(staff), true, role);
    assert.equal(shouldUseBands(staff, { level: 'KA-2' }), false, role);
  }
  assert.equal(shouldUseBands(teacher, ka2), false);
  assert.equal(shouldUseBands(null, ka2), true, 'anonymous viewer still protects KA rows');
});

test('feature switch: default everyone, off disables', () => {
  assert.equal(friendlyBandsEnabled(undefined), true);
  assert.equal(friendlyBandsEnabled({}), true);
  assert.equal(friendlyBandsEnabled('everyone'), true);
  assert.equal(friendlyBandsEnabled({ [FRIENDLY_BANDS_FLAG]: 'off' }), false);
  assert.equal(friendlyBandsEnabled(false), false);
  assert.equal(shouldUseBands(ka2, null, { flags: { [FRIENDLY_BANDS_FLAG]: 'off' } }), false);
  assert.equal(shouldUseBands(ka2, null, { enabled: false }), false);
});

test('groupRowsByBand orders sections best first', () => {
  const rows = [1, 2, 5, 12, 40, 90].map((rank) => ({ rank }));
  const groups = groupRowsByBand(rows, 100);
  assert.deepEqual(groups.map((g) => g.band.key), ['top3', 'top10', 'top25', 'top50', 'growing']);
  assert.deepEqual(groups[0].rows.map((r) => r.rank), [1, 2]);
});

test('bandRowsForViewer hides numbers from KA viewers but not from staff', () => {
  const rows = [
    { rank: 1, level: 'Level 4' },
    { rank: 7, level: 'Level 4' },
    { rank: 9, level: 'KA-2', is_me: true },
  ];
  const forKa = bandRowsForViewer(rows, ka2, { total: 40 });
  assert.equal(forKa[0].rank, 1);
  assert.equal(forKa[0].band, 'top3');
  assert.equal(forKa[1].rank, null);
  assert.equal(forKa[1].band, 'top25');
  const forOlder = bandRowsForViewer(rows, l4, { total: 40 });
  assert.equal(forOlder[1].rank, 7);
  assert.equal(forOlder[2].rank, null, 'KA row on an older board is banded');
  assert.deepEqual(bandRowsForViewer(rows, teacher, { total: 40 }), rows);
});

test('improvement tracking only ever reports gains', () => {
  const week = '2026-11-23';
  let r = trackImprovement(null, 20, week);
  assert.equal(r.placesUp, 0);
  assert.equal(r.newBest, false);
  r = trackImprovement(r.memory, 17, week);
  assert.equal(r.placesUp, 3);
  assert.equal(r.newBest, true);
  assert.equal(improvementLine(r), '⬆️ +3 places this week · ⭐ New personal best!');
  r = trackImprovement(r.memory, 25, week);
  assert.equal(r.placesUp, 0);
  assert.equal(improvementLine(r), '');
  r = trackImprovement(r.memory, 22, '2026-11-30');
  assert.equal(r.placesUp, 0, 'a new week starts from the first visit');
  assert.equal(improvementLine({ placesUp: 1 }), '⬆️ +1 place this week');
});

test('rememberBoardPosition survives broken storage', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const now = new Date('2026-11-25T10:00:00');
  rememberBoardPosition(storage, { studentId: 's1', boardKey: 'points:week', rank: 10, now });
  const r = rememberBoardPosition(storage, { studentId: 's1', boardKey: 'points:week', rank: 6, now });
  assert.equal(r.placesUp, 4);
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  assert.doesNotThrow(() => rememberBoardPosition(broken, { boardKey: 'b', rank: 3 }));
  assert.equal(weekKeyFor(new Date('2026-11-29T12:00:00')), '2026-11-23');
});

test('screens: KA viewers get bands, older students and staff get exact places', async () => {
  const { buildLeaguePillHtml, leagueLastText } = await import('../js/arenaView.js');
  const { buildStatsHtml } = await import('../js/profileView.js');
  const { buildRoyaleFinalHtml } = await import('../js/royaleView.js');
  const { buildBoardHtml } = await import('../js/liveDuelView.js');
  const { standingHeadline } = await import('../js/weeklyTestPracticeView.js');
  const strip = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const league = { league: { icon: '🌱', name: 'Sprout', rank: 14, size: 19, zone: '' } };
  const royale = { me: { place: 9, xp: 20 }, players: new Array(12).fill({}) };
  const duel = [{ display_name: 'A', rating: 1200 }, { display_name: 'B', rating: 1100 }, { display_name: 'C', rating: 1050 }, { display_name: 'D', rating: 1000, me: true }];
  const standing = { practice: { rank: 12, out_of: 20 }, official: { took_test: true, rank: 15, points: 30 } };
  const profile = { season_rank: { rank: 14, of: 40 }, week_rank: { rank: 2, of: 40 }, streak: {} };

  const ka = [
    strip(buildLeaguePillHtml(league, ka2)),
    strip(leagueLastText({ tier_after: 1, rank: 14, group_size: 19 }, [], ka2)),
    strip(buildStatsHtml({ ...profile, level: 'KA-2' }, ka2)),
    strip(buildRoyaleFinalHtml(royale, ka2)),
    strip(buildBoardHtml(duel, ka2, 30)),
    Object.values(standingHeadline(standing, ka2)).join(' '),
  ].join(' | ');
  assert.doesNotMatch(ka, /#\d|\b\d+(st|nd|rd|th)\b|of 19|of 12|\blast (place|of)\b|came last/i);
  assert.match(ka, /🌱 Growing/);
  assert.doesNotMatch(ka, /in the 🌱|finished 🌱/);

  for (const viewer of [l4, teacher]) {
    assert.match(strip(buildLeaguePillHtml(league, viewer)), /#14 of 19/);
    assert.match(strip(buildStatsHtml(profile, viewer)), /#14 of 40 in level/);
    assert.match(strip(buildRoyaleFinalHtml(royale, viewer)), /9th of 12/);
    assert.match(standingHeadline(standing, viewer).headline, /#12 of 20/);
  }
});
