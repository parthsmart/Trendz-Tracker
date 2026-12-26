/**
 * Duels page: one flow for live and play-later challenges (tests/duelsPage.test.js)
 *
 * Run with: node --test tests/duelsPage.test.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  buildPeople,
  buildPeopleHtml,
  buildResultsHtml,
  buildSendHtml,
  buildWaitingHtml,
  buildYourTurnHtml,
  filterPeople,
  sectionFromHash,
  sendPlan,
  splitDuels,
} from '../js/duelsView.js';
import { duelNotificationItems } from '../js/duelNotifications.js';
import { groupNotifications } from '../js/notificationsView.js';
import { DUEL_SECONDS, duelSecondsFrom } from '../api/_duels.js';
import { NAV_CONFIG } from '../js/navConfig.js';
import { resolveRailItems } from '../js/appRail.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const opponents = [
  { id: 'b', display_name: 'Bea', avatar_path: 'b.png', busy: false },
  { id: 'c', display_name: 'Cal', avatar_path: null, busy: true },
  { id: 'x', display_name: 'Blocked Bob' },
  { id: 'me', display_name: 'Me' },
];
const friends = [
  { id: 'b', name: 'Bea', level: 'KA-2', same_level: true },
  { id: 'f', name: 'Fay', level: 'KA-3', same_level: false },
];

describe('people picker', () => {
  const people = buildPeople({ opponents, friends, blockedIds: ['x'], onlineIds: ['c'], myId: 'me' });

  it('joins classmates and friends, leaves out blocked students and me', () => {
    assert.deepEqual(people.map((p) => p.id), ['c', 'b', 'f']);
    const bea = people.find((p) => p.id === 'b');
    assert.equal(bea.friend, true);
    assert.equal(bea.available, true);
  });

  it('shows friends at another level as unavailable with a reason (duels stay same level)', () => {
    const fay = people.find((p) => p.id === 'f');
    assert.equal(fay.available, false);
    assert.match(fay.reason, /own level \(KA-3\)/);
  });

  it('filters by friends, online and name', () => {
    assert.deepEqual(filterPeople(people, 'friends').map((p) => p.id), ['b', 'f']);
    assert.deepEqual(filterPeople(people, 'online').map((p) => p.id), ['c']);
    assert.deepEqual(filterPeople(people, 'all', 'be').map((p) => p.id), ['b']);
  });

  it('renders online dots and tags', () => {
    const html = buildPeopleHtml(people, 'b');
    assert.match(html, /data-person="c"[\s\S]*dl-dot is-on/);
    assert.match(html, /aria-checked="true" class="dl-person is-on" data-person="b"/);
    assert.match(html, /Duel open/);
    assert.match(html, /Friend/);
    assert.match(buildPeopleHtml([]), /Nobody matches/);
  });
});

describe('sending a challenge', () => {
  const online = { id: 'c', name: 'Cal', online: true, busy: false, available: true };
  const offline = { id: 'b', name: 'Bea', online: false, busy: false, available: true };

  it('online people get a live challenge, and can also get a play-later one', () => {
    const plan = sendPlan(online, { liveOn: true, duelsOn: true, left: 2 });
    assert.equal(plan.mode, 'live');
    assert.equal(plan.laterOk, true);
    const html = buildSendHtml(online, plan, { categories: [{ id: 1, name: 'Basics' }], left: 2 });
    assert.match(html, /data-send="live"/);
    assert.match(html, /data-send="later"/);
  });

  it('offline people get a play-later challenge with practice and length', () => {
    const plan = sendPlan(offline, { liveOn: true, duelsOn: true, left: 1 });
    assert.equal(plan.mode, 'later');
    assert.match(plan.note, /offline/);
    const html = buildSendHtml(offline, plan, { categories: [{ id: 1, name: 'Basics' }], seconds: 120, left: 1 });
    assert.ok(!html.includes('data-send="live"'));
    assert.match(html, /data-send="later"/);
    assert.match(html, /name="category"/);
    assert.match(html, /value="120" checked/);
  });

  it('online people with live duels off get play-later, not "offline"', () => {
    const plan = sendPlan(online, { liveOn: false, duelsOn: true, left: 1 });
    assert.equal(plan.mode, 'later');
    assert.ok(!/offline/.test(plan.note));
  });

  it('keeps the daily limit, open-duel and switch checks', () => {
    assert.equal(sendPlan(offline, { left: 0 }).mode, null);
    assert.match(sendPlan(offline, { left: 0 }).note, /all your challenges for today/);
    assert.equal(sendPlan({ ...offline, busy: true }, { left: 3 }).mode, null);
    assert.equal(sendPlan(offline, { duelsOn: false, left: 3 }).mode, null);
    const liveOnly = sendPlan(online, { left: 0 });
    assert.equal(liveOnly.mode, 'live');
    assert.equal(liveOnly.laterOk, false);
    assert.equal(sendPlan({ ...offline, available: false, reason: 'Nope.' }, { left: 3 }).note, 'Nope.');
    assert.equal(sendPlan(null).mode, null);
  });

  it('the server accepts only 1, 2 or 3 minute duels', () => {
    assert.equal(duelSecondsFrom(undefined), DUEL_SECONDS);
    assert.equal(duelSecondsFrom(''), DUEL_SECONDS);
    assert.equal(duelSecondsFrom(120), 120);
    assert.equal(duelSecondsFrom('180'), 180);
    assert.equal(duelSecondsFrom(90), null);
    assert.equal(duelSecondsFrom(600), null);
  });
});

describe('duel lists', () => {
  const rows = [
    { id: '1', status: 'open', my_started: false, role: 'opponent', other_name: 'Bea', expires_at: '2026-12-03', seconds: 120, category_name: 'Basics' },
    { id: '2', status: 'open', my_started: false, role: 'challenger', other_name: 'Cal', expires_at: '2026-12-01', seconds: 60 },
    { id: '3', status: 'open', my_started: true, my_done: true, role: 'challenger', other_name: 'Dev', my_correct: 8, my_total: 10 },
    { id: '4', status: 'done', result: 'won', other_name: 'Eli', my_correct: 9, my_total: 10, other_correct: 7, other_total: 10 },
    { id: '5', status: 'cancelled', other_name: 'Fay' },
    { id: '6', status: 'expired', other_name: 'Gus' },
  ];

  it('splits into your turn (soonest expiry first), waiting and results', () => {
    const s = splitDuels(rows);
    assert.deepEqual(s.yourTurn.map((d) => d.id), ['2', '1']);
    assert.deepEqual(s.waiting.map((d) => d.id), ['3']);
    assert.deepEqual(s.results.map((d) => d.id), ['4']);
    assert.equal(s.hidden, 2);
    assert.deepEqual(splitDuels(rows, { showHidden: true }).results.map((d) => d.id), ['4', '5', '6']);
  });

  it('your turn has one Play button per duel and a friendly empty state', () => {
    const html = buildYourTurnHtml(splitDuels(rows).yourTurn);
    assert.equal((html.match(/⚔️ Play/g) || []).length, 2);
    assert.match(html, /Until /);
    assert.match(html, /data-duel-cancel="1">Decline/);
    assert.match(buildYourTurnHtml([]), /all caught up/);
    const played = buildYourTurnHtml([{ ...rows[1], other_done: true }]);
    assert.match(played, /They have played: your turn!/);
    assert.ok(!played.includes('data-duel-cancel'), 'no cancelling once they have played');
  });

  it('waiting and results show the last 5 with See all, and a toggle for cancelled', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `w${i}`, status: 'open', my_started: true, my_done: true, other_name: `P${i}` }));
    const w = buildWaitingHtml(many);
    assert.equal((w.match(/<li/g) || []).length, 5);
    assert.match(w, /data-see-all="waiting">See all 7/);
    assert.equal((buildWaitingHtml(many, new Map(), true).match(/<li/g) || []).length, 7);
    const r = buildResultsHtml([rows[3]], new Map(), { hidden: 2 });
    assert.match(r, /Won/);
    assert.match(r, /data-show-hidden/);
    assert.match(r, /Show cancelled and expired \(2\)/);
  });
});

describe('links into the Duels page', () => {
  it('reads the section from the hash', () => {
    assert.equal(sectionFromHash('#your-turn'), 'your-turn');
    assert.equal(sectionFromHash('#Challenge'), 'challenge');
    assert.equal(sectionFromHash('#nope'), null);
    assert.equal(sectionFromHash(''), null);
  });

  it('a duel waiting on me becomes a notification that opens Your turn', () => {
    const items = duelNotificationItems([
      { id: 'd1', status: 'open', my_started: false, role: 'opponent', other_name: 'Bea', category_name: 'Basics', seconds: 120, expires_at: '2026-12-03T10:00:00Z', created_at: '2026-11-29T10:00:00Z' },
      { id: 'd2', status: 'open', my_started: false, role: 'challenger' },
      { id: 'd3', status: 'open', my_started: true, role: 'opponent' },
      { id: 'd4', status: 'done', role: 'opponent' },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'duel_turn');
    assert.equal(items[0].link, '/pages/duels.html#your-turn');
    assert.match(items[0].title, /Bea challenged you/);
    assert.match(items[0].body, /Basics · 2 min/);
    assert.deepEqual(groupNotifications(items).duels.map((i) => i.ref), ['duel:d1']);
    assert.deepEqual(duelNotificationItems(null), []);
  });

  it('the league card links to the right section; the live duel card adds no second Duels link', () => {
    assert.ok(!read('js/liveDuelHome.js').includes('/pages/duels.html'));
    assert.ok(read('js/arenaView.js').includes("/pages/duels.html#${duels ? 'your-turn' : 'challenge'}"));
  });
});

describe('page and navigation', () => {
  it('the Duels page is one flow with no long "My duels" list', () => {
    const html = read('pages/duels.html');
    for (const id of ['play', 'challenge', 'your-turn', 'waiting', 'results', 'dl-people', 'dl-send', 'dl-turn']) {
      assert.ok(html.includes(`id="${id}"`), id);
    }
    for (const f of ['live_duels', 'ghost_race', 'battle_royale', 'tournaments']) {
      assert.ok(html.includes(`data-feature="${f}"`), f);
    }
    assert.ok(!/My duels/i.test(html));
    assert.ok(!html.includes('id="panel-duels"'));
    assert.match(html, /<details class="card dl-section dl-fold" id="waiting">/);
    assert.match(html, /<details class="card dl-section dl-fold" id="results">/);
  });

  it('the Arena page sends old #duels links to the Duels page', () => {
    assert.ok(read('js/arena.js').includes("'#duels': '/pages/duels.html'"));
    assert.ok(read('pages/arena.html').includes('href="/pages/duels.html"'));
  });

  it('Arena is back in the student menu, rail and More sheet, next to Duels', () => {
    const ids = NAV_CONFIG.student.map((i) => i.id);
    assert.equal(ids.indexOf('student-arena'), ids.indexOf('student-duels') + 1);
    const rail = resolveRailItems({ role: 'student' }, '/pages/student.html');
    assert.ok(rail.byId.has('student-arena'));
    const flat = (rail.layout.rail || []).map((e) => (typeof e === 'string' ? e : e.id));
    assert.equal(flat.indexOf('student-arena'), flat.indexOf('student-duels') + 1);
    assert.ok((rail.layout.more || []).includes('student-arena'));
  });
});
