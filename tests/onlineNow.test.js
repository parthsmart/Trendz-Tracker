/**
 * "Online now" for thousands of students (migration 76, js/duelOnline.js, js/duelPresence.js).
 *
 *  - createHere: one short message about every 45 s, none on a page change, 'left' on leaving;
 *  - onLeavingSite: tells leaving the site from moving inside it;
 *  - createOnlineList: paging, search, live updates, students on older apps;
 *  - duel_here() / duel_online(): two devices, vanished devices, batching, who is listed,
 *    permissions and the rollback.
 */

import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

import { AWAY_EVERY_MS, HERE_EVERY_MS, LEAVE_GRACE_MS, WATCHING_EVERY_MS, clientId, createHere, createOnlineList } from '../js/duelOnline.js';
import { oldAppIds, onLeavingSite } from '../js/duelPresence.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const settle = () => new Promise((r) => setTimeout(r, 0));

function fakeStorage(start = {}) {
  const data = { ...start };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

/* ------------------------------------------------------------ I am here */

function hereRig() {
  const s = { t: 1_000_000, busy: false, away: false, watching: false, calls: [], left: 0, fail: false, storage: fakeStorage() };
  s.make = (me = 'me') => createHere({
    call: async (state) => { s.calls.push(state); return { error: s.fail ? { message: 'x' } : null }; },
    sendLeft: () => { s.left += 1; },
    me, isBusy: () => s.busy, isAway: () => s.away, isWatching: () => s.watching, storage: s.storage, now: () => s.t,
  });
  return s;
}

describe('createHere', () => {
  it('says "here" once, and stays quiet across page changes until it is due', async () => {
    const s = hereRig();
    await s.make().tick();
    s.t += 30_000;
    await s.make().tick();
    assert.deepEqual(s.calls, ['here'], 'the next page, 30 s later, sends nothing');
    s.t += HERE_EVERY_MS;
    await s.make().tick();
    assert.equal(s.calls.length, 2);
    await s.make('someone-else').tick();
    assert.equal(s.calls.length, 3, 'another student on the same tablet speaks for themselves');
  });

  it('speaks more often while a list is on screen', async () => {
    const s = hereRig();
    const here = s.make();
    await here.tick();
    s.watching = true;
    s.t += WATCHING_EVERY_MS;
    await here.tick();
    assert.equal(s.calls.length, 2);
  });

  it('tells a round at once, also when it changes during a request', async () => {
    const s = hereRig();
    const here = s.make();
    const first = here.tick();
    s.busy = true;
    await here.tick();
    await first;
    await settle();
    s.busy = false;
    await here.tick();
    assert.deepEqual(s.calls, ['here', 'busy', 'here']);
  });

  it('a phone browser in the background says so often, and comes back at once', async () => {
    const s = hereRig();
    const here = s.make();
    await here.tick();
    s.away = true;
    await here.tick();
    s.t += AWAY_EVERY_MS;
    await here.tick();
    s.busy = true;
    await here.tick();
    s.busy = false;
    s.away = false;
    await here.tick();
    assert.deepEqual(s.calls, ['here', 'away', 'away', 'busy', 'here']);
  });

  it('waits a minute after an error', async () => {
    const s = hereRig();
    const here = s.make();
    s.fail = true;
    await here.tick();
    s.t += 59_000;
    await here.tick();
    assert.equal(s.calls.length, 1);
    s.t += 2_000;
    await here.tick();
    assert.equal(s.calls.length, 2);
  });

  it('leaving is said once and ends the beats; coming back says "here" at once', async () => {
    const s = hereRig();
    const here = s.make();
    await here.tick();
    here.leave();
    here.leave();
    s.t += HERE_EVERY_MS * 2;
    await here.tick();
    assert.equal(s.left, 1);
    assert.equal(s.calls.length, 1);
    await here.back();
    assert.equal(s.calls.length, 2);
    here.leave();
    await s.make().tick();
    assert.equal(s.calls.length, 3, 'a page opened right after leaving speaks up at once');
  });

  it('keeps one random id per browser, and works without storage', () => {
    const storage = fakeStorage();
    assert.equal(clientId(storage), clientId(storage));
    assert.ok(clientId(null).length > 8);
  });
});

describe('onLeavingSite', () => {
  function page({ navigation = true } = {}) {
    const on = {};
    const win = {
      location: { href: 'https://site.test/pages/student.html', origin: 'https://site.test', pathname: '/pages/student.html' },
      addEventListener: (k, fn) => { on[k] = fn; },
      document: { addEventListener: (k, fn) => { on[k] = fn; } },
    };
    if (navigation) win.navigation = { addEventListener: (k, fn) => { on[k] = fn; } };
    const seen = [];
    onLeavingSite({ leave: () => seen.push('left'), back: () => seen.push('back'), win });
    const go = (url, more = {}) => on.navigate({ destination: { url, ...more } });
    const click = (href, more = {}) => {
      const u = new URL(href);
      on.click({ target: { closest: () => ({ href, origin: u.origin, pathname: u.pathname, hash: u.hash, target: '', hasAttribute: () => false, ...more }) } });
    };
    return { on, seen, go, click };
  }

  it('closing the tab, another site and the sign-in page are leaving; other pages are not', () => {
    const p = page();
    p.on.pagehide();
    p.go('https://elsewhere.test/pages/x.html');
    p.on.pagehide();
    p.go('https://site.test/');
    p.on.pagehide();
    assert.deepEqual(p.seen, ['left', 'left', 'left']);
    p.go('https://site.test/pages/live-duel.html');
    p.on.pagehide();
    assert.equal(p.seen.length, 3);
  });

  it('a jump inside the page is not a move, so closing afterwards still counts', () => {
    const p = page();
    p.go('https://site.test/pages/student.html#x', { sameDocument: true });
    p.on.pagehide();
    assert.deepEqual(p.seen, ['left']);
  });

  it('works from link clicks where the Navigation API is missing', () => {
    const p = page({ navigation: false });
    p.click('https://site.test/pages/duels.html');
    p.on.pagehide();
    assert.deepEqual(p.seen, []);
    p.click('https://elsewhere.test/');
    p.on.pagehide();
    assert.deepEqual(p.seen, ['left']);
  });

  it('the Back button brings the student back', () => {
    const p = page();
    p.on.pageshow({ persisted: false });
    p.on.pageshow({ persisted: true });
    assert.deepEqual(p.seen, ['back']);
  });
});

/* ------------------------------------------------------------ The list */

const P = (id, more = {}) => ({ id, display_name: id.toUpperCase(), classmate: false, busy: false, ...more });

function listRig(server = {}) {
  const s = { asked: [], cardsFor: [], timers: [], server: { count: 2, matches: 2, more: false, open: true, players: [P('a'), P('b')], ...server } };
  s.list = createOnlineList({
    rpc: async (args) => { s.asked.push(args); return { data: typeof s.server === 'function' ? s.server(args) : structuredClone(s.server), error: null }; },
    cards: async (ids) => { s.cardsFor.push(ids); return ids.filter((x) => x !== 'secret').map((x) => P(x)); },
    me: 'me',
    setTimer: (fn, ms) => { const t = { fn, ms }; s.timers.push(t); return t; },
    clearTimer: (t) => { s.timers = s.timers.filter((x) => x !== t); },
    random: () => 0,
  });
  s.run = () => { const all = s.timers; s.timers = []; for (const t of all) t.fn(); };
  s.ids = () => s.list.snapshot().players.map((p) => p.id);
  return s;
}

describe('createOnlineList', () => {
  it('adds arrivals, drops leavers after a short grace, and never lists me', async () => {
    const s = listRig();
    await s.list.load();
    await s.list.onUpdate({ count: 4, on: ['c', 'me', 'secret'], off: ['a'], busy: ['b'], free: [] });
    assert.deepEqual(s.cardsFor, [['c', 'secret']]);
    assert.deepEqual(s.ids(), ['a', 'b', 'c']);
    assert.equal(s.list.snapshot().players[1].busy, true);
    assert.equal(s.list.snapshot().count, 3, 'everyone online, minus me');
    assert.equal(s.timers[0].ms, LEAVE_GRACE_MS);
    s.run();
    assert.deepEqual(s.ids(), ['b', 'c']);
    await s.list.onUpdate({ count: 3, on: [], off: [], busy: [], free: ['b'] });
    assert.equal(s.list.snapshot().players[0].busy, false);
  });

  it('someone who is back within the grace never leaves the list', async () => {
    const s = listRig();
    await s.list.load();
    await s.list.onUpdate({ count: 2, off: ['a'] });
    await s.list.onUpdate({ count: 3, on: ['a'] });
    s.run();
    assert.deepEqual(s.ids(), ['a', 'b']);
  });

  it('pages through everyone and searches on the server', async () => {
    const s = listRig();
    s.server = (args) => (args.p_search
      ? { count: 150, matches: 1, more: false, open: true, players: [P('z')] }
      : { count: 150, matches: 150, more: args.p_skip === 0, open: true, players: Array.from({ length: args.p_skip ? 50 : 100 }, (_, i) => P(`s${args.p_skip + i}`)) });
    await s.list.load();
    assert.equal(s.list.snapshot().more, true);
    await s.list.more();
    assert.equal(s.ids().length, 150);
    assert.equal(s.list.snapshot().more, false);
    await s.list.find(' Zed ');
    assert.equal(s.asked.at(-1).p_search, 'Zed');
    assert.deepEqual(s.ids(), ['z']);
    assert.equal(s.list.snapshot().count, 150);
  });

  it('a rush reads the list again once, not once per message', async () => {
    const s = listRig();
    await s.list.load();
    await s.list.onUpdate({ count: 900, again: true });
    await s.list.onUpdate({ count: 950, again: true });
    assert.equal(s.timers.length, 1);
    s.run();
    await settle();
    assert.equal(s.asked.length, 2);
  });

  it('check() finds students who vanished or started a round', async () => {
    const s = listRig();
    await s.list.load();
    s.server = { online_ids: ['b'], busy_ids: ['b'] };
    await s.list.check();
    s.run();
    assert.deepEqual(s.ids(), ['b']);
    assert.equal(s.list.snapshot().players[0].busy, true);
  });

  it('merges students on older apps, once each, and drops them when they go', async () => {
    const s = listRig();
    await s.list.load();
    await s.list.setOldApp(['a', 'old', 'secret', 'me'], ['old']);
    assert.deepEqual(s.ids(), ['a', 'b', 'old']);
    assert.equal(s.list.snapshot().count, 3);
    assert.equal(s.list.snapshot().players[2].busy, true);
    await s.list.setOldApp([]);
    assert.deepEqual(s.ids(), ['a', 'b']);
  });

  it('older apps are the presence entries without a version', () => {
    const state = { me: [{}], app: [{ id: 'app' }], web: [{ v: 2, busy: true }], both: [{ v: 2 }, { busy: true }] };
    assert.deepEqual(oldAppIds(state, 'me'), { ids: ['app', 'both'], busy: ['both'] });
  });
});

/* ------------------------------------------------------------ Database */

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BRN = id(901);
const KTA = id(902);
const OLD = id(903);
const S = { ASHA: id(1), RAVI: id(2), KIRAN: id(3), HIDDEN: id(4), GONE: id(5), OLDIE: id(6), TEACH: id(7) };
const M76 = read('supabase/migrations/76_online_now.sql');
const R76 = read('supabase/rollbacks/76_online_now_rollback.sql');

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth; CREATE SCHEMA realtime;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth, realtime TO authenticated, anon;
  CREATE TABLE realtime.messages (id bigserial PRIMARY KEY, topic text, extension text, event text, payload jsonb);
  ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
  GRANT SELECT, INSERT ON realtime.messages TO authenticated;
  GRANT USAGE ON SEQUENCE realtime.messages_id_seq TO authenticated;
  CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic', true) $$;
  CREATE FUNCTION public.live_duel_send(p_topic text, p_event text, p_payload jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
    INSERT INTO realtime.messages (topic, extension, event, payload) VALUES (p_topic, 'broadcast', p_event, p_payload) $$;
  CREATE FUNCTION public.live_duel_is_player(p_duel text, p_user uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE TABLE public.centres (id uuid PRIMARY KEY, name text NOT NULL, status text NOT NULL DEFAULT 'active');
  CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, active boolean DEFAULT true, level text,
    full_name text, student_code text, avatar_path text, leaderboard_visible boolean DEFAULT true,
    centre_id uuid REFERENCES public.centres (id));
  CREATE TABLE public.duel_ratings (student_id uuid PRIMARY KEY, rating integer NOT NULL);
  CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
  INSERT INTO public.feature_flags VALUES ('open_matchmaking', '', '', '', 'everyone', 16);
  CREATE FUNCTION public.feature_allowed_for(p_key text, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT state = 'everyone' FROM public.feature_flags WHERE key = p_key $$;
  CREATE FUNCTION public.display_name_for(p_name text, p_code text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT COALESCE(p_name, p_code) $$;
  CREATE FUNCTION public.avatar_visible(p_student uuid, p_path text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT p_path $$;
  CREATE FUNCTION public.live_duel_centre_of(p_student uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT centre_id FROM public.profiles WHERE id = p_student $$;
  CREATE FUNCTION public.live_duel_centre_name(p_centre uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT name FROM public.centres WHERE id = p_centre $$;
  -- Closed matchmaking, simplified: same centre only.
  CREATE FUNCTION public.live_duel_pairable(p_a uuid, p_b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT public.live_duel_centre_of(p_a) = public.live_duel_centre_of(p_b) $$;
`;

/** The real matching rules and card list, cut out of migrations 71 and 73. */
function functionFrom(file, name) {
  const sql = read(file);
  const at = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  assert.ok(at >= 0, `${name} in ${file}`);
  const tag = sql.slice(at).match(/AS (\$\w*\$)/)[1];
  const open = sql.indexOf(tag, at);
  return `${sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length)};`;
}

describe('duel_here and duel_online (migration 76)', () => {
  let db;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const as = async (uid, fn) => {
    await db.query("SELECT set_config('app.uid', $1, false)", [uid || '']);
    await db.exec('SET ROLE authenticated');
    try { return await fn(); } finally { await db.exec('RESET ROLE'); }
  };
  const say = (uid, state = 'here', client = 'phone') => as(uid, async () => (await one('SELECT public.duel_here($1, $2) AS j', [client, state])).j);
  const online = (uid, { ids = null, search = null, skip = 0, limit = 100 } = {}) => as(uid, async () => (
    await one('SELECT public.duel_online($1::uuid[], $2, $3, $4) AS j', [ids, search, skip, limit])).j);
  const names = (r) => r.players.map((p) => p.display_name).sort();
  const told = async () => (await db.query("SELECT payload FROM realtime.messages WHERE topic = 'duel-online' ORDER BY id")).rows.map((r) => r.payload);
  const quiet = () => db.exec("DELETE FROM realtime.messages; UPDATE public.online_updates SET sent_at = '-infinity', burst = 0");

  before(async () => {
    db = new PGlite();
    await db.exec(BASE);
    await db.exec(functionFrom('supabase/migrations/73_duels_ignore_leaderboard_hide.sql', 'live_duel_open_student'));
    await db.exec(functionFrom('supabase/migrations/71_open_live_matchmaking.sql', 'live_duel_matchable'));
    await db.exec(functionFrom('supabase/migrations/73_duels_ignore_leaderboard_hide.sql', 'live_duel_online_players'));
    await db.query("INSERT INTO public.centres VALUES ($1, 'Baran', 'active'), ($2, 'Kota', 'active'), ($3, 'Old', 'suspended')", [BRN, KTA, OLD]);
    await db.query(
      `INSERT INTO public.profiles (id, role, level, full_name, centre_id, leaderboard_visible, active) VALUES
        ($1, 'student', 'Level 2', 'Asha', $8, true, true), ($2, 'student', 'Level 4', 'Ravi', $8, true, true),
        ($3, 'student', 'Level 1', 'Kiran', $9, true, true), ($4, 'student', 'Level 2', 'Hidden', $9, false, true),
        ($5, 'student', 'Level 2', 'Gone', $9, true, false), ($6, 'student', 'Level 2', 'Oldie', $10, true, true),
        ($7, 'teacher', NULL, 'Teach', $9, true, true)`,
      [...Object.values(S), BRN, KTA, OLD],
    );
    await db.exec(M76);
  });
  beforeEach(async () => {
    await db.exec("RESET ROLE; UPDATE public.feature_flags SET state = 'everyone'; DELETE FROM public.online_students; DELETE FROM public.online_updates; DELETE FROM realtime.messages");
    for (const uid of Object.values(S)) await say(uid);
  });

  it('lists every level and centre, hidden students too, never me, inactive, staff or a suspended centre', async () => {
    const r = await online(S.ASHA);
    assert.equal(r.count, 3);
    assert.deepEqual(names(r), ['Hidden', 'Kiran', 'Ravi']);
    assert.deepEqual(r.players[0], { id: S.RAVI, display_name: 'Ravi', avatar_path: null, centre_name: 'Baran', classmate: true, level: 'Level 4', rating: 1000, busy: false });
    assert.equal((await online(S.TEACH)).count, 0);
  });

  it('lists the same students, with the same details, as live_duel_online_players', async () => {
    for (const state of ['everyone', 'off']) {
      await db.query("UPDATE public.feature_flags SET state = $1 WHERE key = 'open_matchmaking'", [state]);
      for (const uid of [S.ASHA, S.KIRAN, S.HIDDEN, S.OLDIE]) {
        const r = await online(uid);
        const old = await as(uid, async () => (await one('SELECT public.live_duel_online_players($1::uuid[]) AS j', [Object.values(S)])).j);
        const key = (l) => l.map(({ busy, ...p }) => JSON.stringify(Object.entries(p).sort())).sort();
        const seen = new Set((await db.query('SELECT student_id FROM public.online_students WHERE online')).rows.map((x) => x.student_id));
        assert.deepEqual(key(r.players), key(old.filter((p) => seen.has(p.id))), `${state} ${uid}`);
        assert.equal(r.open, state === 'everyone' && uid !== S.OLDIE ? true : r.open);
      }
    }
  });

  it('leaving removes the student at once and tells everyone', async () => {
    await quiet();
    await say(S.RAVI, 'left');
    assert.deepEqual(names(await online(S.ASHA)), ['Hidden', 'Kiran']);
    assert.deepEqual((await told()).map((m) => m.off), [[S.RAVI]]);
  });

  it('a student with two devices stays until both have left', async () => {
    await say(S.RAVI, 'here', 'tablet');
    await say(S.RAVI, 'left', 'tablet');
    assert.ok(names(await online(S.ASHA)).includes('Ravi'));
    await say(S.RAVI, 'left', 'phone');
    assert.ok(!names(await online(S.ASHA)).includes('Ravi'));
    await say(S.RAVI, 'here', 'phone');
    await say(S.RAVI, 'here', 'tablet');
    await say(S.RAVI, 'left', 'phone');
    assert.ok(names(await online(S.ASHA)).includes('Ravi'), 'the first device left, the second is here');
    await say(S.RAVI, 'left', 'tablet');
    assert.ok(!names(await online(S.ASHA)).includes('Ravi'));
  });

  it('a device that vanished is gone after 75 seconds, and the next beat tells everyone', async () => {
    await db.query("UPDATE public.online_students SET seen_at = now() - interval '76 seconds' WHERE student_id = $1", [S.RAVI]);
    await db.query("UPDATE public.online_students SET seen_at = now() - interval '70 seconds' WHERE student_id = $1", [S.KIRAN]);
    assert.deepEqual(names(await online(S.ASHA)), ['Hidden', 'Kiran']);
    assert.deepEqual(await online(S.ASHA, { ids: [S.RAVI, S.KIRAN] }), { online_ids: [S.KIRAN], busy_ids: [] });
    await quiet();
    await say(S.ASHA);
    assert.deepEqual((await told())[0].off, [S.RAVI]);
  });

  it('a phone browser swiped away in the background is gone after 30 seconds', async () => {
    await say(S.RAVI, 'away');
    assert.ok(names(await online(S.ASHA)).includes('Ravi'), 'only switched to another app: still online');
    const { left } = await one("SELECT extract(epoch FROM seen_at + interval '75 seconds' - now())::int AS left FROM public.online_students WHERE student_id = $1", [S.RAVI]);
    assert.ok(left >= 28 && left <= 30, `${left} s left`);
  });

  it('tags students in a round, tells it, and clears it', async () => {
    await quiet();
    await say(S.RAVI, 'busy');
    assert.equal((await online(S.ASHA)).players[0].busy, true);
    assert.deepEqual((await online(S.ASHA, { ids: [S.RAVI] })).busy_ids, [S.RAVI]);
    await say(S.RAVI, 'here');
    assert.equal((await online(S.ASHA)).players[0].busy, false);
    const [a, b] = await told();
    assert.deepEqual([a.on, a.busy, b.free], [[], [S.RAVI], [S.RAVI]]);
  });

  it('with many students, changes are collected into one message, and none is lost', async () => {
    await quiet();
    await db.exec("UPDATE public.online_updates SET online = 60, sent_at = clock_timestamp()");
    await say(S.RAVI, 'left');
    await say(S.KIRAN, 'left');
    await say(S.HIDDEN, 'left');
    await say(S.HIDDEN, 'here');
    assert.equal((await told()).length, 0);
    await db.exec("UPDATE public.online_updates SET sent_at = clock_timestamp() - interval '4 seconds'");
    await say(S.ASHA);
    const messages = await told();
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].off.sort(), [S.RAVI, S.KIRAN].sort());
    assert.deepEqual(messages[0].on, [], 'left and back in between: never gone');
  });

  it('nobody is cut off: the pages together hold everyone, and search finds anyone', async () => {
    await db.exec('BEGIN');
    try {
      await db.query(
        `INSERT INTO public.profiles (id, role, level, full_name, centre_id)
         SELECT ('00000000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid, 'student', 'Level 1', 'N' || n, CASE WHEN n <= 50 THEN $1::uuid ELSE $2::uuid END
           FROM generate_series(1, 1200) n`, [BRN, KTA]);
      await db.exec(`INSERT INTO public.duel_ratings SELECT id, 1000 + substr(full_name, 2)::int FROM public.profiles WHERE full_name ~ '^N[0-9]+$';
        INSERT INTO public.online_students (student_id, client) SELECT student_id, 'x' FROM public.duel_ratings`);
      const all = new Set();
      let r;
      for (let skip = 0; skip === 0 || r.more; skip += 200) {
        r = await online(S.ASHA, { skip, limit: 200 });
        if (!skip) assert.ok(r.players.slice(0, 51).every((p) => p.classmate) && !r.players[51].classmate, 'classmates first');
        for (const p of r.players) all.add(p.id);
      }
      assert.equal(r.count, 1203);
      assert.equal(all.size, 1203);
      const found = await online(S.ASHA, { search: 'n1199' });
      assert.deepEqual([found.matches, found.count, found.players[0].display_name], [1, 1203, 'N1199']);
      await quiet();
      await say(S.ASHA);
      assert.deepEqual(await told(), [{ count: 1204, again: true }], 'a rush asks pages to read the list again');
    } finally {
      await db.exec('ROLLBACK');
    }
  });

  it('says whether older apps still need the shared channel', async () => {
    assert.deepEqual(await say(S.ASHA), { old_app_lobby: true });
    await db.exec("UPDATE public.feature_flags SET state = 'off' WHERE key = 'old_app_lobby'");
    assert.deepEqual(await say(S.ASHA), { old_app_lobby: false });
  });

  it('visitors cannot call it, nobody can read the tables, and only the database sends updates', async () => {
    await assert.rejects(say(null), /Not allowed/);
    await assert.rejects(online(null), /Not allowed/);
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query("SELECT public.duel_here('x')"), /permission denied/);
    await assert.rejects(db.query('SELECT public.duel_online()'), /permission denied/);
    await db.exec('RESET ROLE');
    for (const sql of ['SELECT * FROM public.online_students', 'SELECT * FROM public.online_updates', 'SELECT public.online_tell()']) {
      await assert.rejects(as(S.ASHA, () => db.query(sql)), /permission denied/);
    }
    await db.exec("SET realtime.topic = 'duel-online'");
    assert.ok((await as(S.ASHA, () => db.query('SELECT 1 FROM realtime.messages'))).rows.length > 0);
    await assert.rejects(as(S.ASHA, () => db.query("INSERT INTO realtime.messages (topic, extension) VALUES ('duel-online', 'broadcast')")), /row-level security/);
  });

  it('rolls back and re-applies cleanly', async () => {
    await db.exec(R76);
    await db.exec(R76);
    assert.equal((await one("SELECT to_regclass('public.online_students') AS t")).t, null);
    await db.exec(M76);
    await db.exec(M76);
  });
});
