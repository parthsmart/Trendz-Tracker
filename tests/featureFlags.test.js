/**
 * Feature switches: RPC permissions and audit (PGlite), write guards, the shared
 * registry, the browser helper and the API check.
 */

import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

import {
  FEATURE_REGISTRY,
  featureForPath,
  featureState,
  hiddenKeys,
  isHrefHiddenForStudent,
  isOwnerProfile,
  isPreviewFor,
  isVisibleFor,
  normalizeFlags,
  setFeatureSnapshot,
} from '../shared/featureFlags.js';
import { comingSoonHtml, featureCss, gateCurrentPage } from '../js/featureFlags.js';
import { groupRows, listHtml } from '../js/featureSwitches.js';
import { DRILL_ACTION_FEATURES, featureAllowedFor, refuseIfFeatureOff } from '../api/_featureFlags.js';
import { getRoleNavItems } from '../js/navConfig.js';
import { resolveRailItems } from '../js/appRail.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIG_DIR = path.join(ROOT, 'supabase/migrations');
const MIGRATION = fs.readdirSync(MIG_DIR).find((f) => /^\d+_feature_flags\.sql$/.test(f));
const SQL = fs.readFileSync(path.join(MIG_DIR, MIGRATION), 'utf8');
// Later migrations register their own keys (docs/feature-flags.md, step 1). Their
// INSERT INTO public.feature_flags blocks run too, so the registry check covers them.
const LATER_FLAG_SQL = fs.readdirSync(MIG_DIR)
  .filter((f) => /^\d+_.*\.sql$/.test(f) && parseInt(f, 10) > parseInt(MIGRATION, 10))
  .sort((x, y) => parseInt(x, 10) - parseInt(y, 10))
  .flatMap((f) => fs.readFileSync(path.join(MIG_DIR, f), 'utf8').match(/INSERT INTO public\.feature_flags[\s\S]*?;/g) || [])
  .join(String.fromCharCode(10));

const OWNER = '11111111-1111-4111-8111-111111111111';
const DIRECTOR = '22222222-2222-4222-8222-222222222222';
const TEACHER = '33333333-3333-4333-8333-333333333333';
const STU = '44444444-4444-4444-8444-444444444444';
const LEGACY = '55555555-5555-4555-8555-555555555555';

async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, full_name text, active boolean NOT NULL DEFAULT true);
    CREATE FUNCTION public.my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT role FROM public.profiles WHERE id = auth.uid() AND active $$;
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
    INSERT INTO public.profiles VALUES
      ('${OWNER}', 'owner', 'Olive Owner', true), ('${DIRECTOR}', 'director', 'Dee', true),
      ('${TEACHER}', 'teacher', 'Tara', true), ('${STU}', 'student', 'Sam', true), ('${LEGACY}', 'admin', 'Legacy', true);
    -- Stand-ins for the guarded tables.
    CREATE TABLE public.student_avatar_items (student_id uuid, item_key text);
    CREATE TABLE public.chest_claims (student_id uuid, kind text);
    CREATE TABLE public.friend_requests (from_id uuid, to_id uuid);
    CREATE TABLE public.social_reactions (reactor_id uuid, reaction text);
    CREATE TABLE public.live_duels (id uuid PRIMARY KEY, kind text, ghost jsonb);
    CREATE TABLE public.live_duel_answers (duel_id uuid, student_id uuid, q_index int);
    CREATE TABLE public.royale_answers (game_id uuid, student_id uuid);
    CREATE TABLE public.tournament_entries (tournament_id uuid, student_id uuid);
    GRANT ALL ON public.royale_answers, public.tournament_entries TO authenticated;
    GRANT ALL ON public.student_avatar_items, public.chest_claims, public.friend_requests,
      public.social_reactions, public.live_duel_answers TO authenticated;
    INSERT INTO public.live_duels VALUES
      ('aaaaaaaa-0000-4000-8000-000000000001', 'quick', NULL),
      ('aaaaaaaa-0000-4000-8000-000000000002', 'ghost', '{"target":"best"}'),
      ('aaaaaaaa-0000-4000-8000-000000000003', 'tournament', NULL);
  `);
  await db.exec(SQL);
  if (LATER_FLAG_SQL) await db.exec(LATER_FLAG_SQL);
  return db;
}

async function as(db, uid, fn) {
  await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE; SET app.uid = '';`);
  }
}
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const setState = (db, key, st) => db.query('SELECT public.feature_flag_set($1, $2) r', [key, st]);

describe('feature_flags migration', () => {
  let db;
  before(async () => {
    db = await makeDb();
  });

  it('applies twice and keeps the owner\'s state', async () => {
    await as(db, OWNER, () => setState(db, 'memoriad', 'off'));
    await db.exec(SQL);
    assert.equal((await one(db, `SELECT state FROM public.feature_flags WHERE key = 'memoriad'`)).state, 'off');
    await as(db, OWNER, () => setState(db, 'memoriad', 'everyone'));
  });

  it('seeds every registry key with the same default, and nothing else', async () => {
    const { rows } = await db.query('SELECT key, state FROM public.feature_flags ORDER BY key');
    const fresh = await makeDb();
    const seeded = (await fresh.query('SELECT key, state FROM public.feature_flags')).rows;
    assert.deepEqual(new Set(seeded.map((r) => r.key)), new Set(FEATURE_REGISTRY.map((f) => f.key)));
    for (const f of FEATURE_REGISTRY) {
      assert.equal(seeded.find((r) => r.key === f.key).state, f.default, f.key);
    }
    assert.equal(rows.length, FEATURE_REGISTRY.length);
    for (const k of ['weak_spot_drills', 'skill_heatmap', 'exam_readiness', 'rush_mode', 'virtual_abacus']) {
      assert.equal(seeded.find((r) => r.key === k).state, 'owner_only', k);
    }
  });

  it('signed-in users can read the list; anonymous callers cannot', async () => {
    const list = await as(db, STU, () => db.query('SELECT * FROM public.feature_flags_list()'));
    assert.equal(list.rows.length, FEATURE_REGISTRY.length);
    assert.equal(list.rows[0].updated_by_name, null, 'students do not see who changed it');
    await db.exec(`SET ROLE anon;`);
    await assert.rejects(db.query('SELECT * FROM public.feature_flags_list()'), /permission denied/);
    await db.exec(`RESET ROLE;`);
    // The table itself is not readable directly.
    await assert.rejects(as(db, STU, () => db.query('SELECT * FROM public.feature_flags')), /permission denied/);
  });

  it('only the owner (or legacy admin) can change a switch', async () => {
    for (const uid of [STU, TEACHER, DIRECTOR]) {
      await assert.rejects(as(db, uid, () => setState(db, 'live_duels', 'off')), /Only the owner/);
    }
    await assert.rejects(as(db, STU, () => db.query(`UPDATE public.feature_flags SET state = 'off'`)), /permission denied/);
    const r = (await as(db, OWNER, () => one(db, `SELECT public.feature_flag_set('live_duels', 'owner_only') r`))).r;
    assert.deepEqual(r, { key: 'live_duels', label: 'Live duels', state: 'owner_only', previous: 'everyone' });
    const back = (await as(db, LEGACY, () => one(db, `SELECT public.feature_flag_set('live_duels', 'everyone') r`))).r;
    assert.equal(back.previous, 'owner_only');
  });

  it('rejects bad states and unknown keys', async () => {
    await assert.rejects(as(db, OWNER, () => setState(db, 'live_duels', 'maybe')), /State must be/);
    await assert.rejects(as(db, OWNER, () => setState(db, 'no_such_thing', 'off')), /Unknown feature switch/);
  });

  it('audits every real change, with the actor', async () => {
    await db.exec('DELETE FROM public.feature_flag_audit');
    await as(db, OWNER, async () => {
      await setState(db, 'seasons', 'off');
      await setState(db, 'seasons', 'off'); // no change, no audit row
      await setState(db, 'seasons', 'everyone');
    });
    const { rows } = await db.query('SELECT actor_id, actor_role, key, before_state, after_state FROM public.feature_flag_audit ORDER BY id');
    assert.deepEqual(rows, [
      { actor_id: OWNER, actor_role: 'owner', key: 'seasons', before_state: 'everyone', after_state: 'off' },
      { actor_id: OWNER, actor_role: 'owner', key: 'seasons', before_state: 'off', after_state: 'everyone' },
    ]);
    const hist = await as(db, OWNER, () => db.query('SELECT * FROM public.feature_flag_audit_recent(10)'));
    assert.equal(hist.rows.length, 2);
    assert.equal(hist.rows[0].actor_name, 'Olive Owner');
    await assert.rejects(as(db, STU, () => db.query('SELECT * FROM public.feature_flag_audit_recent(10)')), /Only the owner/);
    await assert.rejects(as(db, STU, () => db.query('SELECT * FROM public.feature_flag_audit')), /permission denied/);
    const owned = await as(db, OWNER, () => db.query(`SELECT updated_by_name FROM public.feature_flags_list() WHERE key = 'seasons'`));
    assert.equal(owned.rows[0].updated_by_name, 'Olive Owner');
  });

  it('feature_allowed / feature_allowed_for follow the state', async () => {
    await as(db, OWNER, () => setState(db, 'rush_mode', 'owner_only'));
    assert.equal((await as(db, OWNER, () => one(db, `SELECT public.feature_allowed('rush_mode') a`))).a, true);
    assert.equal((await as(db, STU, () => one(db, `SELECT public.feature_allowed('rush_mode') a`))).a, false);
    assert.equal((await as(db, STU, () => one(db, `SELECT public.feature_allowed('not_registered') a`))).a, true);
    assert.equal((await one(db, `SELECT public.feature_allowed_for('rush_mode', '${OWNER}') a`)).a, true);
    assert.equal((await one(db, `SELECT public.feature_allowed_for('rush_mode', '${STU}') a`)).a, false);
    // Only the service role may ask about someone else.
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.feature_allowed_for('rush_mode', '${OWNER}')`)), /permission denied/);
  });

  it('refuses user writes to features that are off, but not service-role writes', async () => {
    await as(db, OWNER, () => setState(db, 'avatar_store', 'off'));
    await assert.rejects(
      as(db, STU, () => db.query(`INSERT INTO public.student_avatar_items VALUES ('${STU}', 'hat')`)),
      /switched off/
    );
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.chest_claims VALUES ('${STU}', 'daily')`)), /switched off/);
    await db.query(`INSERT INTO public.student_avatar_items VALUES ('${STU}', 'starter')`); // no auth.uid(): API / cron
    await as(db, OWNER, () => setState(db, 'avatar_store', 'owner_only'));
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.student_avatar_items VALUES ('${STU}', 'hat')`)), /switched off/);
    await as(db, OWNER, () => db.query(`INSERT INTO public.student_avatar_items VALUES ('${OWNER}', 'hat')`));
    await as(db, OWNER, () => setState(db, 'avatar_store', 'everyone'));
    await as(db, STU, () => db.query(`INSERT INTO public.student_avatar_items VALUES ('${STU}', 'hat')`));

    await as(db, OWNER, () => setState(db, 'friends_feed', 'off'));
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.friend_requests VALUES ('${STU}', '${OWNER}')`)), /switched off/);
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.social_reactions VALUES ('${STU}', 'clap')`)), /switched off/);
    await as(db, OWNER, () => setState(db, 'friends_feed', 'everyone'));
    await as(db, STU, () => db.query(`INSERT INTO public.friend_requests VALUES ('${STU}', '${OWNER}')`));
  });

  it('live duel answers follow live_duels, ghost-race answers follow ghost_race', async () => {
    const quick = 'aaaaaaaa-0000-4000-8000-000000000001';
    const ghost = 'aaaaaaaa-0000-4000-8000-000000000002';
    const answer = (duel) => as(db, STU, () => db.query(`INSERT INTO public.live_duel_answers VALUES ('${duel}', '${STU}', 0)`));
    await as(db, OWNER, () => setState(db, 'live_duels', 'off'));
    await assert.rejects(answer(quick), /switched off/);
    await answer(ghost);
    await as(db, OWNER, async () => {
      await setState(db, 'live_duels', 'everyone');
      await setState(db, 'ghost_race', 'off');
    });
    await answer(quick);
    await assert.rejects(answer(ghost), /switched off/);
    await as(db, OWNER, () => setState(db, 'ghost_race', 'everyone'));
    await as(db, OWNER, () => setState(db, 'tournaments', 'off'));
    await assert.rejects(answer('aaaaaaaa-0000-4000-8000-000000000003'), /switched off/);
    await answer(quick);
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.tournament_entries VALUES ('${quick}', '${STU}')`)), /switched off/);
    await as(db, OWNER, () => setState(db, 'tournaments', 'everyone'));
    await answer('aaaaaaaa-0000-4000-8000-000000000003');
    await as(db, OWNER, () => setState(db, 'battle_royale', 'off'));
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.royale_answers VALUES ('${quick}', '${STU}')`)), /switched off/);
    await as(db, OWNER, () => setState(db, 'battle_royale', 'everyone'));
    await as(db, STU, () => db.query(`INSERT INTO public.royale_answers VALUES ('${quick}', '${STU}')`));
  });
});

describe('shared registry and decisions', () => {
  const owner = { role: 'admin', network_role: 'owner' };
  const director = { role: 'admin', network_role: 'director' };
  const student = { role: 'student' };

  it('registry keys are unique snake_case with valid defaults', () => {
    const keys = FEATURE_REGISTRY.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length);
    for (const f of FEATURE_REGISTRY) {
      assert.match(f.key, /^[a-z][a-z0-9_]{1,47}$/);
      assert.ok(['everyone', 'owner_only', 'off'].includes(f.default), f.key);
    }
  });

  it('owner is the owner role or legacy admin, not a director', () => {
    assert.equal(isOwnerProfile(owner), true);
    assert.equal(isOwnerProfile({ role: 'owner' }), true);
    assert.equal(isOwnerProfile({ role: 'admin' }), true);
    assert.equal(isOwnerProfile({ role: 'admin', network_role: 'admin' }), true);
    assert.equal(isOwnerProfile(director), false);
    assert.equal(isOwnerProfile(student), false);
    assert.equal(isOwnerProfile(null), false);
  });

  it('visibility per state', () => {
    const flags = normalizeFlags([
      { key: 'memoriad', state: 'off' },
      { key: 'leagues', state: 'owner_only' },
      { key: 'progress', state: 'bogus' },
    ]);
    assert.equal(featureState(flags, 'progress'), 'everyone', 'bad states fall back to the default');
    assert.equal(isVisibleFor('memoriad', owner, flags), false);
    assert.equal(isVisibleFor('leagues', owner, flags), true);
    assert.equal(isPreviewFor('leagues', owner, flags), true);
    assert.equal(isVisibleFor('leagues', student, flags), false);
    assert.equal(isVisibleFor('leagues', director, flags), false);
    assert.equal(isVisibleFor('progress', student, flags), true);
    assert.equal(isVisibleFor('unknown_key', student, flags), true);
    assert.equal(isVisibleFor('rush_mode', student, null), false, 'defaults apply before loading');
    assert.equal(isVisibleFor('rush_mode', owner, null), true);
    assert.ok(hiddenKeys(student, flags).includes('memoriad'));
  });

  it('maps pages to features, including clean URLs', () => {
    assert.equal(featureForPath('/pages/live-duel.html'), 'live_duels');
    assert.equal(featureForPath('/pages/store'), 'avatar_store');
    assert.equal(featureForPath('/pages/memoriad-play.html?x=1'), 'memoriad');
    assert.equal(featureForPath('/pages/student.html'), null);
  });

  it('student navigation drops links to hidden pages', () => {
    setFeatureSnapshot(null);
    const all = getRoleNavItems('student').map((i) => i.id);
    assert.ok(all.includes('student-store') && all.includes('student-memoriad'));
    setFeatureSnapshot({ avatar_store: 'off', memoriad: 'owner_only', friends_feed: 'everyone' });
    assert.equal(isHrefHiddenForStudent('/pages/store.html'), true);
    const ids = getRoleNavItems('student').map((i) => i.id);
    assert.ok(!ids.includes('student-store'));
    assert.ok(!ids.includes('student-memoriad'));
    assert.ok(ids.includes('student-friends'));
    const rail = resolveRailItems({ role: 'student' }, '/pages/student.html');
    assert.ok(!rail.byId.has('student-store'));
    // Staff navigation is not filtered.
    assert.ok(getRoleNavItems('admin').length > 0);
    setFeatureSnapshot(null);
  });

  it('Feature switches link is in the admin rail for the owner only', () => {
    assert.ok(resolveRailItems({ role: 'admin', network_role: 'owner' }, '/pages/admin.html').byId.has('admin-features'));
    assert.ok(!resolveRailItems({ role: 'admin', network_role: 'director' }, '/pages/admin.html').byId.has('admin-features'));
  });
});

describe('browser helper', () => {
  const owner = { role: 'admin', network_role: 'owner' };
  const student = { role: 'student' };

  it('CSS hides hidden blocks and tags owner previews', () => {
    const flags = normalizeFlags({ dash_my_xp: 'off', dash_stars: 'owner_only' });
    const css = featureCss(student, flags);
    assert.match(css, /\[data-feature~="dash_my_xp"\]/);
    assert.match(css, /\[data-feature~="dash_stars"\]/);
    assert.match(css, /display:none!important/);
    const ownerCss = featureCss(owner, flags);
    assert.match(ownerCss, /\[data-feature~="dash_my_xp"\][^{]*\{display:none/);
    assert.doesNotMatch(ownerCss.split('\n')[0], /dash_stars/);
    assert.match(ownerCss, /content:"Preview"/);
  });

  it('gates a hidden page with a friendly coming-soon page', () => {
    setFeatureSnapshot(null);
    const main = { innerHTML: 'page' };
    const doc = { title: 'Store', querySelector: () => main, body: main, getElementById: () => null };
    // Default switches: store visible.
    assert.equal(gateCurrentPage(student, { pathname: '/pages/store.html', doc }), true);
    assert.equal(main.innerHTML, 'page');
    assert.equal(gateCurrentPage(student, { pathname: '/pages/student.html', doc }), true);
    const html = comingSoonHtml('avatar_store', student);
    assert.match(html, /Avatar store and chests is coming soon/);
    assert.match(html, /\/pages\/student\.html/);
    assert.doesNotMatch(html, /feature-switches/);
    assert.match(comingSoonHtml('avatar_store', owner), /feature-switches\.html/);
  });

  it('owner page groups rows in order with a 3-way control', () => {
    const rows = [
      { key: 'b', label: 'B', group_name: 'Play', state: 'off', sort_order: 2 },
      { key: 'a', label: 'A <x>', group_name: 'Play', state: 'everyone', sort_order: 1 },
      { key: 'c', label: 'C', group_name: 'Rewards', state: 'owner_only', sort_order: 0 },
    ];
    const groups = groupRows(rows);
    assert.deepEqual(groups.map((g) => g.name), ['Rewards', 'Play']);
    assert.deepEqual(groups[1].items.map((r) => r.key), ['a', 'b']);
    const html = listHtml(rows);
    assert.equal((html.match(/type="radio"/g) || []).length, 9);
    assert.match(html, /A &lt;x&gt;/);
    assert.match(html, /value="off" data-key="b" checked/);
  });
});

describe('API check', () => {
  const resStub = () => {
    const res = { code: 0, body: null };
    res.status = (c) => { res.code = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    return res;
  };

  it('maps duel actions to features', () => {
    assert.equal(DRILL_ACTION_FEATURES.live_queue, 'live_duels');
    assert.equal(DRILL_ACTION_FEATURES.live_ghost, 'ghost_race');
    assert.equal(DRILL_ACTION_FEATURES.duel_create, 'duels');
    assert.equal(DRILL_ACTION_FEATURES.royale_join, 'battle_royale');
    assert.equal(DRILL_ACTION_FEATURES.tournament_check_in, 'tournaments');
    assert.equal(DRILL_ACTION_FEATURES.start, undefined);
  });

  it('refuses when the database says no, allows when it cannot answer', async () => {
    const calls = [];
    const off = { rpc: async (name, args) => { calls.push([name, args]); return { data: false, error: null }; } };
    const res = resStub();
    assert.equal(await refuseIfFeatureOff({ action: 'live_queue', db: off, userId: 'u1', res }), true);
    assert.equal(res.code, 403);
    assert.equal(res.body.code, 'feature_off');
    assert.deepEqual(calls[0], ['feature_allowed_for', { p_key: 'live_duels', p_user: 'u1' }]);

    const res2 = resStub();
    assert.equal(await refuseIfFeatureOff({ action: 'start', db: off, userId: 'u1', res: res2 }), false);
    assert.equal(res2.code, 0);

    const missing = { rpc: async () => ({ data: null, error: { message: 'function does not exist' } }) };
    assert.equal(await featureAllowedFor(missing, 'live_duels', 'u1'), true);
    const throws = { rpc: async () => { throw new Error('network'); } };
    assert.equal(await featureAllowedFor(throws, 'live_duels', 'u1'), true);
    // Caller-scoped client: falls back to feature_allowed().
    const scoped = { rpc: async (name) => (name === 'feature_allowed_for' ? { error: { message: 'permission denied' } } : { data: false, error: null }) };
    assert.equal(await featureAllowedFor(scoped, 'live_duels', 'u1'), false);
  });
});
