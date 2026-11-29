/**
 * Avatar & store: coins, purchases, chests, cards, titles and avatar visibility.
 * Runs the avatar store migration (NN_avatar_store.sql) in PGlite on top of small stand-ins for the
 * tables and helpers it uses from earlier migrations.
 */

import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { ART_VALUES, CARD_ART, avatarSvg, itemPreviewSvg, isLookToken, lookToken, parseLookToken, lookTokenDataUri, cardArtSvg } from '../shared/avatarArt.js';
import { ITEMS, ITEM_META, rarityFor, CARDS, TITLES, CHEST_ODDS } from '../shared/avatarCatalogue.js';
import { EMOTE_PACKS, EXTRA_SLOTS, fxHtml, abacusSkinCss, runnerSvg, petSvg } from '../shared/storeArt.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => /^\d+_avatar_store\.sql$/.test(f));
const SQL = fs.readFileSync(path.join(ROOT, 'supabase/migrations', MIGRATION), 'utf8');
const CATALOGUE = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => /^\d+_store_catalogue\.sql$/.test(f));
const SQL2 = fs.readFileSync(path.join(ROOT, 'supabase/migrations', CATALOGUE), 'utf8');
const ITEMS_44 = new Set([...SQL.matchAll(/\('([a-z_]+\.[a-z0-9_]+)', '[a-z_]+', '/g)].map((m) => m[1]));
const ROLLBACK2 =fs.readFileSync(path.join(ROOT, 'supabase/rollbacks', CATALOGUE.replace(/\.sql$/, '_rollback.sql')), 'utf8');

const STU = '11111111-1111-4111-8111-111111111111';
const STU2 = '22222222-2222-4222-8222-222222222222';
const TEACHER = '33333333-3333-4333-8333-333333333333';
const PHOTO = `${STU}/abc.jpg`;

const LOOK = {
  skin: 4, hair: 'curly', hair_color: 'black', outfit: 'kurta', outfit_color: 'green',
  headwear: 'hijab', headwear_color: 'teal', accessories: ['freckles'], background: 'mint', frame: 'none',
};

async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL DEFAULT 'student', active boolean NOT NULL DEFAULT true, avatar_path text);
    CREATE TABLE public.student_xp_events (id serial PRIMARY KEY, student_id uuid, activity_key text, label text, correct int, total int,
      day date, xp int, is_personal_best boolean DEFAULT false, first_best boolean DEFAULT false);
    CREATE TABLE public.badge_catalogue (key text PRIMARY KEY, name text, icon text, sort_order int DEFAULT 0);
    CREATE TABLE public.student_badges (student_id uuid, badge_key text);
    CREATE TABLE public.test_rules (leaderboard_names text);
    INSERT INTO public.test_rules VALUES ('full_name');
    CREATE FUNCTION public.xp_season_tier(p bigint) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
      SELECT jsonb_build_object('rank', CASE WHEN p >= 2500 THEN 4 WHEN p >= 1000 THEN 3 WHEN p >= 300 THEN 2 ELSE 1 END) $$;
    CREATE FUNCTION public.competition_rules() RETURNS TABLE(leaderboard_names text) LANGUAGE sql STABLE AS $$ SELECT leaderboard_names FROM public.test_rules $$;
    CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION public.is_teacher(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = u AND role = 'teacher') $$;
    CREATE FUNCTION public.xp_can_view(s uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT s = auth.uid() OR public.is_teacher(auth.uid()) $$;
    INSERT INTO public.profiles (id, role, avatar_path) VALUES ('${STU}', 'student', '${PHOTO}'), ('${STU2}', 'student', NULL), ('${TEACHER}', 'teacher', NULL);
    INSERT INTO public.badge_catalogue VALUES ('first_round', 'First round', '🎯', 1), ('pb_10', 'Record breaker', '⚡', 2), ('streak_30', 'Streak', '🔥', 3);
    -- Stand-ins used by the store catalogue migration.
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT COALESCE((SELECT state = 'everyone' FROM public.feature_flags WHERE key = p_key), true) $$;
    CREATE TABLE public.test_season (theme text);
    CREATE FUNCTION public.season_bounds(p_day date) RETURNS TABLE(s_from date, s_to date, themed_id bigint, name text, theme text)
      LANGUAGE sql STABLE AS $$ SELECT p_day, p_day, NULL::bigint, NULL::text, (SELECT theme FROM public.test_season LIMIT 1) $$;
    CREATE TABLE public.journey_sessions (student_id uuid, kind text, passed boolean);
    CREATE TABLE public.season_podiums (season date, student_id uuid, place smallint);
    CREATE TABLE public.live_duels (id uuid PRIMARY KEY, a_id uuid, b_id uuid, status text, a_last_emote_at timestamptz, b_last_emote_at timestamptz);
    CREATE TABLE public.test_sent (id serial, topic text, event text, payload jsonb);
    CREATE FUNCTION public.live_duel_send(p_topic text, p_event text, p_payload jsonb) RETURNS void LANGUAGE sql AS $$
      INSERT INTO public.test_sent (topic, event, payload) VALUES (p_topic, p_event, p_payload) $$;
  `);
  await db.exec(SQL);
  await db.exec(SQL2);
  return db;
}

async function as(db, uid, fn) {
  await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SET app.uid = '';`); }
}
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const today = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
async function practise(db, student, xp, extra = {}) {
  const e = { activity_key: 'cat:abc:t60', label: 'Addition', correct: 10, total: 10, ...extra };
  await db.query(`INSERT INTO public.student_xp_events (student_id, activity_key, label, correct, total, day, xp)
                  VALUES ($1, $2, $3, $4, $5, ${extra.day || today}, $6)`, [student, e.activity_key, e.label, e.correct, e.total, xp]);
}
const balance = async (db, student) => Number((await one(db, 'SELECT balance FROM public.coin_balance($1)', [student])).balance);

describe('avatar store migration', () => {
  let db;
  before(async () => { db = await makeDb(); });

  it('applies twice without error and keeps one copy of the catalogue', async () => {
    await db.exec(SQL);
    await db.exec(SQL2);
    assert.equal(Number((await one(db, 'SELECT count(*) c FROM public.avatar_items')).c), ITEMS.length);
    assert.equal(Number((await one(db, 'SELECT count(*) c FROM public.collectible_cards')).c), 24);
  });

  it('earns coins only from practice: 1 coin per 10 XP', async () => {
    assert.equal(await balance(db, STU), 0);
    await practise(db, STU, 255);
    assert.equal(await balance(db, STU), 25);
    await practise(db, STU, 400, { day: "date '2026-11-01'" }); // before coins started
    assert.equal(await balance(db, STU), 25);
  });

  it('daily chest: locked before practice, then granted once however often it is claimed', async () => {
    await assert.rejects(as(db, STU2, () => db.query(`SELECT public.chest_claim('daily')`)), /Finish a practice round today/);
    await practise(db, STU2, 50);
    const first = (await as(db, STU2, () => one(db, `SELECT public.chest_claim('daily') r`))).r;
    assert.equal(first.already, false);
    assert.ok(first.coins >= 15 && first.coins <= 25);
    const again = (await as(db, STU2, () => one(db, `SELECT public.chest_claim('daily') r`))).r;
    const withPeriod = (await as(db, STU2, () => one(db, `SELECT public.chest_claim('daily', $1) r`, [first.period]))).r;
    for (const r of [again, withPeriod]) {
      assert.equal(r.already, true);
      assert.equal(r.coins, first.coins);
      assert.deepEqual(r.card, first.card);
    }
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.chest_claims WHERE student_id = $1`, [STU2])).c), 1);
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.student_coin_ledger WHERE student_id = $1 AND reason = 'chest'`, [STU2])).c), 1);
    assert.equal(await balance(db, STU2), 5 + first.coins + first.duplicate_coins);
  });

  it('level-up chest pays 40 coins per tier, lowest tier first, each once per season', async () => {
    await practise(db, STU2, 1000); // season XP 1050 -> rank 3
    const t2 = (await as(db, STU2, () => one(db, `SELECT public.chest_claim('levelup') r`))).r;
    assert.equal(t2.coins, 80);
    assert.match(t2.period, /:tier2$/);
    assert.ok(t2.card, 'level-up chests always hold a card');
    const t3 = (await as(db, STU2, () => one(db, `SELECT public.chest_claim('levelup') r`))).r;
    assert.equal(t3.coins, 120);
    assert.match(t3.period, /:tier3$/);
    await assert.rejects(as(db, STU2, () => db.query(`SELECT public.chest_claim('levelup')`)), /Reach a new tier/);
    // A retry of an earlier period returns the saved result.
    const retry = (await as(db, STU2, () => one(db, `SELECT public.chest_claim('levelup', $1) r`, [t2.period]))).r;
    assert.equal(retry.already, true);
    assert.equal(retry.coins, 80);
  });

  it('weekly chest opens only after all 3 quests', async () => {
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.chest_claim('weekly')`)), /all 3 weekly quests/);
    const status = (await as(db, STU, () => one(db, 'SELECT public.avatar_store_state() s'))).s.chests.weekly;
    assert.equal(status.quests.length, 3);
    assert.equal(status.ready, false);
  });

  it('students cannot write coins, cards, items or claims directly', async () => {
    const attempts = [
      `INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref) VALUES ('${STU}', 9999, 'adjust', 'x')`,
      `INSERT INTO public.student_cards (student_id, card_key) VALUES ('${STU}', 'ramanujan')`,
      `INSERT INTO public.student_avatar_items (student_id, item_key) VALUES ('${STU}', 'headwear.crown')`,
      `INSERT INTO public.chest_claims (student_id, kind, period, coins) VALUES ('${STU}', 'daily', 'day:2099-01-01', 999)`,
      `UPDATE public.student_style SET look_token = 'look:1|0|short|black|tee|blue|crown|gold|none|galaxy|gold' WHERE student_id = '${STU}'`,
    ];
    for (const sql of attempts) await assert.rejects(as(db, STU, () => db.query(sql)), /permission denied/);
    await assert.rejects(as(db, STU, () => db.query(`SELECT * FROM public.coin_balance('${STU}')`)), /permission denied/);
  });

  it('buying with too few coins is refused and changes nothing', async () => {
    const b = await balance(db, STU);
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.avatar_buy('headwear.crown')`)), /more coins/);
    assert.equal(await balance(db, STU), b);
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.student_avatar_items WHERE student_id = $1 AND item_key = 'headwear.crown'`, [STU])).c), 0);
  });

  it('the ledger guard refuses any spend that would go negative, even from a trusted writer', async () => {
    const b = await balance(db, STU);
    await assert.rejects(db.query(`INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref) VALUES ($1, $2, 'adjust', 'test:overspend')`, [STU, -(b + 1)]), /Not enough coins/);
    assert.equal(await balance(db, STU), b);
  });

  it('buying the same item twice charges once', async () => {
    await practise(db, STU, 2000); // +200 coins
    const b = await balance(db, STU);
    const a = (await as(db, STU, () => one(db, `SELECT public.avatar_buy('hair.spiky') r`))).r;
    const again = (await as(db, STU, () => one(db, `SELECT public.avatar_buy('hair.spiky') r`))).r;
    assert.equal(a.already, false);
    assert.equal(again.already, true);
    assert.equal(await balance(db, STU), b - 60);
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.student_coin_ledger WHERE student_id = $1 AND ref = 'buy:hair.spiky'`, [STU])).c), 1);
    // Free items are never charged.
    const free = (await as(db, STU, () => one(db, `SELECT public.avatar_buy('headwear.hijab') r`))).r;
    assert.equal(free.already, true);
    assert.equal(await balance(db, STU), b - 60);
  });

  it('saving an avatar checks ownership and returns the same token as the browser', async () => {
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.avatar_save($1::jsonb)`, [JSON.stringify({ ...LOOK, headwear: 'crown' })])), /not yours yet/);
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.avatar_save($1::jsonb)`, [JSON.stringify({ ...LOOK, accessories: ['freckles', 'star', 'glasses'] })])), /up to 2/);
    const r = (await as(db, STU, () => one(db, `SELECT public.avatar_save($1::jsonb) r`, [JSON.stringify(LOOK)]))).r;
    assert.equal(r.mode, 'avatar');
    assert.equal(r.token, lookToken(LOOK));
    assert.deepEqual(parseLookToken(r.token), { ...LOOK });
  });

  it('avatar_visible shows the avatar when chosen, and the old photo rules otherwise', async () => {
    const token = lookToken(LOOK);
    const seen = async (viewer) => (await as(db, viewer, () => one(db, `SELECT public.my_avatar($1) v`, [STU]))).v;
    assert.equal(await seen(STU), token);
    await db.exec(`UPDATE public.test_rules SET leaderboard_names = 'student_code'`);
    const asOther = (await as(db, STU2, () => one(db, `SELECT public.avatar_visible($1, $2) v`, [STU, PHOTO]).catch(() => null)));
    assert.equal(asOther, null, 'avatar_visible is not callable by students directly');
    const direct = (await one(db, `SELECT public.avatar_visible($1, $2) v`, [STU, PHOTO])).v;
    assert.equal(direct, null, 'no signed-in user sees nothing');
    await as(db, STU, () => db.query(`SELECT public.avatar_save(NULL, 'photo')`));
    assert.equal(await seen(STU), PHOTO, 'own photo when photo is chosen');
    await as(db, STU, () => db.query(`SELECT public.avatar_save(NULL, 'avatar')`));
    await db.exec(`UPDATE public.test_rules SET leaderboard_names = 'full_name'`);
  });

  it('a student without a saved look cannot switch to avatar', async () => {
    await assert.rejects(as(db, STU2, () => db.query(`SELECT public.avatar_save(NULL, 'avatar')`)), /Build your avatar first/);
    const st = (await as(db, STU2, () => one(db, 'SELECT public.avatar_store_state() s'))).s;
    assert.equal(st.style.mode, 'photo');
  });

  it('titles are earned, never bought; showcase holds up to 3 earned badges', async () => {
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.profile_style_save('default', 'plain', 'speed_demon', '{}')`)), /Earn that title first/);
    await db.exec(`INSERT INTO public.student_badges VALUES ('${STU}', 'pb_10'), ('${STU}', 'first_round')`);
    await as(db, STU, () => db.query(`SELECT public.profile_style_save('default', 'plain', 'speed_demon', '{pb_10,first_round}')`));
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.profile_style_save('default', 'plain', NULL, '{streak_30}')`)), /badges you have earned/);
    await assert.rejects(as(db, STU, () => db.query(`SELECT public.profile_style_save('rainbow', 'plain', NULL, '{}')`)), /not yours yet/);
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.avatar_items WHERE slot = 'title'`)).c), 0);
    const st = (await as(db, STU, () => one(db, 'SELECT public.avatar_store_state() s'))).s;
    assert.equal(st.style.title, 'speed_demon');
    assert.deepEqual(st.style.showcase, ['pb_10', 'first_round']);
  });

  it('division titles need 25 accurate division rounds', async () => {
    const has = async () => (await one(db, `SELECT 'division_king' IN (SELECT public.titles_unlocked($1)) v`, [STU])).v;
    for (let i = 0; i < 24; i++) await practise(db, STU, 1, { activity_key: 'cat:division:t60', label: 'Division', correct: 9, total: 10 });
    assert.equal(await has(), false);
    await practise(db, STU, 1, { activity_key: 'cat:x:t60', label: 'Division', correct: 8, total: 10 });
    assert.equal(await has(), false, '80% does not count');
    await practise(db, STU, 1, { activity_key: 'cat:division:t60', label: 'Division', correct: 10, total: 10 });
    assert.equal(await has(), true);
  });

  it('hides card facts until the card is found, and teachers can view a student', async () => {
    const st = (await as(db, TEACHER, () => one(db, 'SELECT public.avatar_store_state($1) s', [STU]))).s;
    assert.equal(st.is_self, false);
    assert.equal(st.cards.length, 24);
    assert.ok(st.cards.every((c) => (c.copies > 0) === (c.fact !== null)));
    await assert.rejects(as(db, STU2, () => db.query('SELECT public.avatar_store_state($1)', [STU])), /Access denied/);
  });

  it('chest odds add up to 100% and match the browser copy', async () => {
    const odds = (await one(db, 'SELECT public.chest_odds() o')).o;
    assert.deepEqual(odds, CHEST_ODDS);
    for (const k of ['daily', 'weekly', 'levelup']) {
      assert.equal(Object.values(odds[k].rarity).reduce((a, b) => a + b, 0), 100, k);
    }
  });

  it('the browser catalogue copy matches the database exactly', async () => {
    const items = (await db.query('SELECT key, name, cost FROM public.avatar_items ORDER BY slot, sort_order, key')).rows.map((r) => [r.key, r.name, r.cost]);
    assert.deepEqual(items, ITEMS);
    const cards = (await db.query('SELECT key, number, name, rarity, subtitle, fact FROM public.collectible_cards ORDER BY number')).rows.map((r) => [r.key, r.number, r.name, r.rarity, r.subtitle, r.fact]);
    assert.deepEqual(cards, CARDS);
    const titles = (await db.query('SELECT key, name, how, badge_key, rule FROM public.title_catalogue ORDER BY sort_order')).rows.map((r) => [r.key, r.name, r.how, r.badge_key, r.rule]);
    assert.deepEqual(titles, TITLES);
    const meta = (await db.query('SELECT key, cost, rarity, unlock, how, season_theme FROM public.avatar_items ORDER BY key')).rows;
    for (const r of meta) {
      const m = ITEM_META[r.key] || {};
      assert.equal(r.rarity, m.rarity || rarityFor(r.cost), `rarity ${r.key}`);
      assert.equal(r.unlock, m.unlock ?? null, `unlock ${r.key}`);
      assert.equal(r.how, m.how ?? null, `how ${r.key}`);
      assert.equal(r.season_theme, m.season ?? null, `season ${r.key}`);
    }
  });
});

describe('store catalogue migration', () => {
  let db;
  const RICH = '44444444-4444-4444-8444-444444444444';
  const OTHER = '55555555-5555-4555-8555-555555555555';
  const DUEL = '66666666-6666-4666-8666-666666666666';
  const state = async (uid = RICH) => (await as(db, uid, () => one(db, 'SELECT public.avatar_store_state() s'))).s;
  const buy = (key, uid = RICH) => as(db, uid, async () => (await one(db, 'SELECT public.avatar_buy($1) r', [key])).r);
  const NEW_KEYS = ITEMS.map(([k]) => k).filter((k) => !ITEMS_44.has(k));
  before(async () => {
    db = await makeDb();
    await db.exec(`INSERT INTO public.profiles (id, role) VALUES ('${RICH}', 'student'), ('${OTHER}', 'student');
      INSERT INTO public.live_duels VALUES ('${DUEL}', '${RICH}', '${OTHER}', 'live', NULL, NULL);`);
    await practise(db, RICH, 60000); // 6000 coins
  });

  it('adds about 100 items on every shelf, priced common to legendary', async () => {
    assert.ok(NEW_KEYS.length >= 90, `${NEW_KEYS.length} new items`);
    const slots = new Set(ITEMS.map(([k]) => k.split('.')[0]));
    for (const s of [...EXTRA_SLOTS, 'emote_pack']) assert.ok(slots.has(s), s);
    const rows = (await db.query('SELECT rarity, min(cost)::int lo, max(cost)::int hi FROM public.avatar_items WHERE key = ANY ($1) AND cost > 0 GROUP BY 1', [NEW_KEYS])).rows;
    const band = Object.fromEntries(rows.map((b) => [b.rarity, b]));
    assert.deepEqual(Object.keys(band).sort(), ['common', 'epic', 'legendary', 'rare']);
    assert.ok(band.common.hi <= 150, 'commons cost 1-2 days of practice');
    assert.ok(band.legendary.lo >= 1200 && band.legendary.hi <= 1500, 'legendaries cost about a month');
  });

  it('keeps existing prices, free items and purchases', async () => {
    const crown = await one(db, `SELECT cost, rarity, unlock FROM public.avatar_items WHERE key = 'headwear.crown'`);
    assert.deepEqual(crown, { cost: 400, rarity: 'rare', unlock: null });
    await buy('hair.spiky');
    await db.exec(SQL2); // re-applying never touches what students own
    assert.equal((await buy('hair.spiky')).already, true);
    assert.equal((await buy('headwear.hijab')).already, true, 'free items stay free');
  });

  it('earned items cannot be bought, and unlock from the real achievement', async () => {
    await assert.rejects(buy('frame.flame'), /You earn this one/);
    await assert.rejects(buy('pet.beetle'), /You earn this one/);
    let s = await state();
    assert.equal(s.items.find((i) => i.key === 'frame.flame').owned, false);
    await db.exec(`INSERT INTO public.student_badges VALUES ('${RICH}', 'streak_30');
                   INSERT INTO public.journey_sessions VALUES ('${RICH}', 'boss', false);`);
    s = await state();
    assert.equal(s.items.find((i) => i.key === 'frame.flame').owned, true);
    assert.equal(s.items.find((i) => i.key === 'pet.beetle').owned, false, 'a failed boss round does not count');
    await db.exec(`INSERT INTO public.journey_sessions VALUES ('${RICH}', 'boss', true)`);
    assert.equal((await state()).items.find((i) => i.key === 'pet.beetle').owned, true);
    const r = (await as(db, RICH, () => one(db, `SELECT public.avatar_save($1::jsonb) r`, [JSON.stringify({ ...LOOK, frame: 'flame' })]))).r;
    assert.match(r.token, /\|flame$/);
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.student_coin_ledger WHERE ref = 'buy:frame.flame'`)).c), 0);
  });

  it('season items sell only during their season', async () => {
    await assert.rejects(buy('background.season_ocean'), /next Ocean season/);
    await db.exec(`INSERT INTO public.test_season VALUES ('ocean')`);
    assert.equal((await state()).season_theme, 'ocean');
    assert.equal((await buy('background.season_ocean')).already, false);
    await assert.rejects(buy('background.season_space'), /next Space season/);
    await db.exec(`DELETE FROM public.test_season`);
  });

  it('Featured: 5 buyable items a week, 20% off', async () => {
    const s = await state();
    assert.equal(s.featured.keys.length, 5);
    const feat = s.items.filter((i) => i.featured);
    assert.equal(feat.length, 5);
    for (const i of feat) {
      assert.ok(i.cost > 0 && !i.unlock && !i.season, i.key);
      assert.equal(i.price, Math.round((i.cost * 0.8) / 5) * 5);
    }
    const pick = feat.find((i) => !i.owned);
    const before = await balance(db, RICH);
    const r = await buy(pick.key);
    assert.equal(r.price, pick.price);
    assert.equal(await balance(db, RICH), before - pick.price);
    const nextWeek = (await db.query(`SELECT public.store_featured(public.ist_week_start(public.ist_today()) + 7) k`)).rows.map((x) => x.k);
    assert.notDeepEqual(nextWeek, s.featured.keys, 'the shelf rotates');
  });

  it('wearing extras needs ownership, and the switch can turn the shelves off', async () => {
    await assert.rejects(as(db, RICH, () => db.query(`SELECT public.store_equip('pet', 'cat')`)), /not yours yet/);
    await buy('pet.cat');
    await buy('runner.rocket');
    await as(db, RICH, () => db.query(`SELECT public.store_equip('pet', 'cat')`));
    await as(db, RICH, () => db.query(`SELECT public.store_equip('runner', 'rocket')`));
    let mine = (await as(db, RICH, () => one(db, 'SELECT public.my_store_extras() m'))).m;
    assert.deepEqual(mine.extras, { pet: 'cat', runner: 'rocket' });
    await as(db, RICH, () => db.query(`SELECT public.store_equip('runner', NULL)`));
    assert.deepEqual((await state()).style.extras, { pet: 'cat' });
    await assert.rejects(as(db, RICH, () => db.query(`SELECT public.store_equip('hair', 'short')`)), /Unknown shelf/);
    await db.exec(`INSERT INTO public.feature_flags (key, state) VALUES ('store_extras', 'off')
                   ON CONFLICT (key) DO UPDATE SET state = 'off'`);
    await assert.rejects(as(db, RICH, () => db.query(`SELECT public.store_equip('pet', 'cat')`)), /switched off/);
    await assert.rejects(buy('pet.pup'), /switched off/);
    mine = (await as(db, RICH, () => one(db, 'SELECT public.my_store_extras() m'))).m;
    assert.equal(mine.enabled, false);
    assert.ok(!(await state()).items.some((i) => i.slot === 'pet'), 'extras shelves are hidden');
    await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'store_extras'`);
  });

  it('pack emotes work in live duels only once the pack is owned', async () => {
    const emote = async (e) => (await as(db, RICH, () => one(db, 'SELECT public.live_duel_emote($1, $2) r', [DUEL, e]))).r;
    assert.equal((await emote('gg')).ok, true);
    await db.exec(`UPDATE public.live_duels SET a_last_emote_at = NULL`);
    assert.equal((await emote('brain')).code, 'BAD_EMOTE');
    assert.equal((await emote('hello there')).code, 'BAD_EMOTE', 'no free text');
    await buy('emote_pack.brainy');
    assert.equal((await emote('brain')).ok, true);
    const sent = await one(db, `SELECT payload FROM public.test_sent ORDER BY id DESC LIMIT 1`);
    assert.deepEqual(sent.payload, { side: 'a', emote: 'brain' });
    for (const [pack, emotes] of Object.entries(EMOTE_PACKS)) {
      for (const e of Object.keys(emotes)) assert.equal((await one(db, 'SELECT public.live_duel_emote_pack($1) p', [e])).p, pack, e);
    }
    const mine = (await as(db, RICH, () => one(db, 'SELECT public.my_store_extras() m'))).m;
    assert.deepEqual(mine.emote_packs, ['brainy']);
  });

  it('chests can drop a store item, once, and the odds stay published', async () => {
    assert.equal((await one(db, 'SELECT public.chest_odds() o')).o.weekly.item_chance, 15);
    // Force a drop for this test only; re-applying the migration puts the real odds back.
    await db.exec(`CREATE OR REPLACE FUNCTION public.chest_odds() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
      SELECT jsonb_build_object('daily', jsonb_build_object('coins_min', 15, 'coins_max', 25, 'card_chance', 0, 'item_chance', 100,
        'rarity', jsonb_build_object('common', 100, 'rare', 0, 'epic', 0, 'legendary', 0)), 'duplicate_coins', jsonb_build_object()) $f$`);
    await practise(db, OTHER, 10);
    const c = (await as(db, OTHER, () => one(db, `SELECT public.chest_claim('daily') r`))).r;
    assert.ok(c.item && c.item.rarity === 'common', JSON.stringify(c.item));
    const row = await one(db, `SELECT cost, unlock, season_theme FROM public.avatar_items WHERE key = $1`, [c.item.key]);
    assert.ok(row.cost > 0 && row.unlock === null && row.season_theme === null);
    const again = (await as(db, OTHER, () => one(db, `SELECT public.chest_claim('daily') r`))).r;
    assert.equal(again.already, true);
    assert.deepEqual(again.item, c.item);
    assert.equal(Number((await one(db, `SELECT count(*) c FROM public.student_avatar_items WHERE student_id = $1`, [OTHER])).c), 1);
    assert.equal((await buy(c.item.key, OTHER)).already, true, 'a dropped item is owned');
    await db.exec(SQL2);
    assert.deepEqual((await one(db, 'SELECT public.chest_odds() o')).o, CHEST_ODDS);
  });

  it('new titles follow flash, boss and Rush records, never coins', async () => {
    const has = async (k) => (await one(db, `SELECT $2 IN (SELECT public.titles_unlocked($1)) v`, [RICH, k])).v;
    assert.equal(await has('boss_buster'), true);
    assert.equal(await has('rush_racer'), false);
    await db.query(`INSERT INTO public.student_xp_events (student_id, activity_key, correct, total, day, xp, is_personal_best, first_best)
                    VALUES ($1, 'act:rush:classic', 30, 32, ${today}, 0, true, false)`, [RICH]);
    assert.equal(await has('rush_racer'), true);
    assert.equal((await state()).items.find((i) => i.key === 'runner.flame').owned, true);
    for (let i = 0; i < 49; i++) await practise(db, RICH, 0, { activity_key: 'flash:3:5', correct: 9, total: 10 });
    assert.equal(await has('flash_wizard'), false);
    await practise(db, RICH, 0, { activity_key: 'flash:3:5', correct: 10, total: 10 });
    assert.equal(await has('flash_wizard'), true);
  });

  it('rollback switches the new items off and keeps every purchase', async () => {
    const owned = Number((await one(db, 'SELECT count(*) c FROM public.student_avatar_items')).c);
    await db.exec(ROLLBACK2);
    assert.equal((await buy('hair.spiky')).already, true);
    await assert.rejects(buy('pet.pup'), /not in the shop/);
    assert.equal((await state()).items.some((i) => i.key === 'frame.flame'), false);
    assert.equal(Number((await one(db, 'SELECT count(*) c FROM public.student_avatar_items')).c), owned);
    await db.exec(SQL2);
    assert.equal((await state()).items.find((i) => i.key === 'pet.cat').owned, true);
  });
});

describe('avatar art', () => {
  it('draws every item in the catalogue and every card', () => {
    for (const [key] of ITEMS) {
      const [slot, value] = key.split('.');
      assert.ok(ART_VALUES[slot]?.includes(value), `no art for ${key}`);
    }
    for (const [key] of CARDS) assert.ok(CARD_ART[key], `no art for card ${key}`);
    assert.equal(Object.keys(CARD_ART).length, CARDS.length);
  });

  it('keeps free choices for every skin tone and hijab, turban and patka', () => {
    const free = new Set(ITEMS.filter((i) => i[2] === 0).map((i) => i[0]));
    for (const k of ['headwear.hijab', 'headwear.turban', 'headwear.patka', 'headwear.none']) assert.ok(free.has(k), k);
    assert.ok(!ITEMS.some(([k]) => k.startsWith('skin')), 'skin tones are never sold');
  });

  it('keeps card facts short and the art free of outside images', () => {
    for (const c of CARDS) assert.ok(c[5].length <= 320, c[0]);
    for (const [key] of CARDS) {
      const svg = cardArtSvg(key, key);
      assert.ok(svg.startsWith('<svg'), key);
      assert.ok(!/<image|href=["']http|xlink:href/i.test(svg), `${key} must not load outside images`);
    }
  });

  it('draws the store extras with no outside images', () => {
    for (const k of ['hamster', 'phoenix', 'beetle']) assert.ok(petSvg(k).startsWith('<svg'), k);
    assert.equal(runnerSvg('nope'), '');
    assert.match(abacusSkinCss('neon'), /\.ab-frame\[data-skin="neon"\]/);
    assert.equal(abacusSkinCss('wood'), '', 'the default skin needs no CSS');
    assert.match(fxHtml('victory', 'crown'), /sfx-hero/);
    assert.equal(fxHtml('victory', 'nope'), null);
    for (const [key] of ITEMS) {
      if (![...EXTRA_SLOTS, 'emote_pack'].includes(key.split('.')[0])) continue;
      const svg = itemPreviewSvg(key);
      assert.ok(svg.startsWith('<svg') && !/<image|href=["']http|undefined/i.test(svg), key);
    }
  });

  it('round-trips tokens and turns them into image URLs', () => {
    const t = lookToken({ ...LOOK, accessories: ['glasses', 'freckles'] });
    assert.equal(t, 'look:1|4|curly|black|kurta|green|hijab|teal|freckles+glasses|mint|none');
    assert.ok(isLookToken(t));
    assert.ok(!isLookToken(`${STU}/abc.jpg`));
    assert.ok(!isLookToken('look:1|<script>'));
    assert.match(lookTokenDataUri(t), /^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
    assert.equal(lookTokenDataUri('nope'), null);
  });

  it('hides hair under the hijab and draws every part combination', () => {
    const withHijab = avatarSvg({ ...LOOK, hair: 'afro', hair_color: 'pink' });
    assert.ok(!withHijab.includes('#EC6FA9'), 'hair is hidden under a hijab');
    for (const hair of ART_VALUES.hair) for (const headwear of ART_VALUES.headwear) {
      const svg = avatarSvg({ ...LOOK, hair, headwear, accessories: ['glasses', 'pencil'] });
      assert.ok(svg.endsWith('</svg>') && !svg.includes('undefined'), `${hair}/${headwear}`);
    }
  });
});

describe('store extras in play', () => {
  it('shows the bought runner and pack emotes in live duels', async () => {
    const view = await import('../js/liveDuelView.js');
    const plain = view.buildLanesHtml({ mine: 2, theirs: 1 });
    assert.match(plain, /🏃/);
    const skinned = view.buildLanesHtml({ mine: 2, theirs: 1, myRunner: 'rocket' });
    assert.match(skinned, /ld-runner-skin/);
    assert.match(skinned, /<svg/);
    assert.equal((skinned.match(/🏃/g) || []).length, 1, 'only my lane changes');
    const bar = view.buildEmoteBarHtml(false, ['brainy']);
    assert.match(bar, /data-emote="abacus"/);
    assert.doesNotMatch(view.buildEmoteBarHtml(false, []), /data-emote="abacus"/);
    assert.equal(view.emoteIcon('zap'), '⚡');
    assert.equal(view.emoteIcon('thumbs'), '👍');
    assert.equal(view.emoteIcon('nope'), '');
  });

  it('swaps only the correct-answer sound for a pack', async () => {
    const { soundSpecFor, SOUND_SPECS } = await import('../js/feedback.js');
    assert.notDeepEqual(soundSpecFor('correct', 'chime'), SOUND_SPECS.correct);
    assert.deepEqual(soundSpecFor('correct', 'classic'), SOUND_SPECS.correct);
    assert.deepEqual(soundSpecFor('wrong', 'chime'), SOUND_SPECS.wrong);
    assert.deepEqual(soundSpecFor('correct', null), SOUND_SPECS.correct);
  });
});
