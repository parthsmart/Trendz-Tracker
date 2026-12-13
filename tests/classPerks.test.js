/**
 * Migration 68: class perks paid in coins, run by heads for their centre.
 * On PGlite with stubs shaped like production (coin ledger + guard, reward tables,
 * centre stamp). Covers: seeded perks behind the switch, coin spend and refund,
 * overdraft refused, head/teacher/other-centre rights, XP items unchanged, rollback.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { buildRewardShopHtml, buildRewardAdminHtml, currencyLabel } from '../js/arenaView.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SQL_68 = read('supabase/migrations/68_class_perks.sql');
const ROLLBACK_68 = read('supabase/rollbacks/68_class_perks_rollback.sql');

const OWNER = '11111111-1111-4111-8111-111111111111';
const HEAD = '22222222-2222-4222-8222-222222222222';
const TEACHER = '33333333-3333-4333-8333-333333333333';
const STU = '44444444-4444-4444-8444-444444444444';
const STU2 = '55555555-5555-4555-8555-555555555555';
const STU_K = '66666666-6666-4666-8666-666666666666';
const HEAD_K = '77777777-7777-4777-8777-777777777777';
const NORTH = 'eeeeeeee-0000-4000-8000-000000000001';
const KOTA = 'eeeeeeee-0000-4000-8000-000000000002';

async function makeDb({ flag = 'everyone' } = {}) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.centres (id uuid PRIMARY KEY, name text);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, full_name text, student_code text, level text,
      centre_id uuid, active boolean NOT NULL DEFAULT true);
    CREATE TABLE public.teacher_student_assignments (teacher_id uuid, student_id uuid);
    CREATE FUNCTION public.my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT role FROM public.profiles WHERE id = auth.uid() AND active $$;
    CREATE FUNCTION public.my_centre() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT centre_id FROM public.profiles WHERE id = auth.uid() AND active $$;
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
    CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
    CREATE FUNCTION public.is_network_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT COALESCE(public.my_role() IN ('owner', 'director', 'admin'), false) $$;
    CREATE FUNCTION public.is_centre_admin(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT public.is_network_admin() OR (public.my_role() IN ('centre_head', 'vice_centre_head') AND public.my_centre() = p) $$;
    CREATE FUNCTION public.profile_centre(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT centre_id FROM public.profiles WHERE id = p $$;
    CREATE FUNCTION public.is_teacher_assigned_to_student(t uuid, s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.teacher_student_assignments WHERE teacher_id = t AND student_id = s) $$;
    CREATE FUNCTION public.xp_can_view(s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT s = auth.uid() OR public.my_role() <> 'student' $$;
    CREATE FUNCTION public.content_centre_ok(p_centre uuid, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT p_centre IS NULL OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user
        AND (p.centre_id = p_centre OR p.role IN ('owner', 'director', 'admin'))) $$;
    CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
    CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
        WHEN 'off' THEN false WHEN 'owner_only' THEN public.is_owner() ELSE true END $$;
    CREATE TABLE public.student_xp_events (student_id uuid, xp int, day date);
    CREATE TABLE public.reward_credits (student_id uuid, amount int);
    CREATE FUNCTION public.coin_start_date() RETURNS date LANGUAGE sql IMMUTABLE AS $$ SELECT date '2026-11-28' $$;
    CREATE TABLE public.student_coin_ledger (id bigserial PRIMARY KEY, student_id uuid NOT NULL REFERENCES public.profiles(id),
      delta int NOT NULL CHECK (delta <> 0), reason text NOT NULL, ref text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (student_id, ref));
    ALTER TABLE public.student_coin_ledger ADD CONSTRAINT student_coin_ledger_reason_check CHECK (reason IN ('chest', 'buy', 'duplicate', 'adjust'));
    CREATE FUNCTION public.coin_balance(p_student uuid) RETURNS TABLE(practice bigint, ledger bigint, balance bigint)
      LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT p.v, l.v, p.v + l.v
        FROM (SELECT (COALESCE(sum(xp), 0) / 10)::bigint AS v FROM public.student_xp_events
               WHERE student_id = p_student AND day >= public.coin_start_date()) p,
             (SELECT COALESCE(sum(delta), 0)::bigint AS v FROM public.student_coin_ledger WHERE student_id = p_student) l $$;
    CREATE FUNCTION public.trg_coin_ledger_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN
      IF NEW.delta < 0 AND (SELECT balance FROM public.coin_balance(NEW.student_id)) < 0 THEN
        RAISE EXCEPTION 'Not enough coins.' USING ERRCODE = 'P0001';
      END IF;
      RETURN NULL;
    END $$;
    CREATE CONSTRAINT TRIGGER coin_ledger_guard AFTER INSERT ON public.student_coin_ledger
      FOR EACH ROW EXECUTE FUNCTION public.trg_coin_ledger_guard();
    CREATE TABLE public.reward_items (id bigserial PRIMARY KEY, name text NOT NULL, icon text NOT NULL DEFAULT '🎁',
      description text, cost int NOT NULL CHECK (cost BETWEEN 1 AND 1000000), stock int, active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), centre_id uuid);
    CREATE TABLE public.reward_redemptions (id bigserial PRIMARY KEY, student_id uuid NOT NULL, item_id bigint,
      item_name text NOT NULL, item_icon text NOT NULL DEFAULT '🎁', cost int NOT NULL CHECK (cost > 0),
      status text NOT NULL DEFAULT 'requested', requested_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz, decided_by uuid, note text);
    CREATE FUNCTION public.content_centre_stamp() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN
      IF auth.uid() IS NOT NULL AND NOT public.is_network_admin() THEN
        IF TG_OP = 'UPDATE' THEN NEW.centre_id := OLD.centre_id; ELSE NEW.centre_id := public.my_centre(); END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER content_centre_stamp BEFORE INSERT OR UPDATE ON public.reward_items
      FOR EACH ROW EXECUTE FUNCTION public.content_centre_stamp();
    INSERT INTO public.centres VALUES ('${NORTH}', 'North'), ('${KOTA}', 'Kota');
    INSERT INTO public.profiles (id, role, full_name, student_code, centre_id) VALUES
      ('${OWNER}', 'owner', 'Olive', NULL, NULL), ('${HEAD}', 'centre_head', 'Hari', NULL, '${NORTH}'),
      ('${HEAD_K}', 'centre_head', 'Kavi', NULL, '${KOTA}'),
      ('${TEACHER}', 'teacher', 'Tara', NULL, '${NORTH}'), ('${STU}', 'student', 'Sam', 'BAR_01', '${NORTH}'),
      ('${STU2}', 'student', 'Ria', 'BAR_02', '${NORTH}'), ('${STU_K}', 'student', 'Kiran', 'KTA_01', '${KOTA}');
    INSERT INTO public.teacher_student_assignments VALUES ('${TEACHER}', '${STU}');
    -- Sam: 1500 XP since coins began = 150 coins. Ria: 300 XP = 30 coins.
    INSERT INTO public.student_xp_events VALUES ('${STU}', 1500, '2026-12-01'), ('${STU2}', 300, '2026-12-01'), ('${STU_K}', 2000, '2026-12-01');
    -- An old XP item from before.
    INSERT INTO public.reward_items (name, icon, cost) VALUES ('Pencil set', '✏️', 100);
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
  `);
  await db.exec(SQL_68);
  await db.exec(`UPDATE public.feature_flags SET state = '${flag}' WHERE key = 'class_perks'`);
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
const shop = (db, uid) => as(db, uid, () => one(db, `SELECT public.reward_shop() s`)).then((r) => r.s);
const itemId = async (db, name) => (await one(db, `SELECT id FROM public.reward_items WHERE name = $1`, [name])).id;
const request = (db, uid, id) => as(db, uid, () => one(db, `SELECT public.reward_request($1) r`, [id])).then((r) => r.r);
const coins = async (db, uid) => Number((await one(db, `SELECT balance FROM public.coin_balance($1)`, [uid])).balance);

describe('68_class_perks migration', () => {
  let db;
  before(async () => { db = await makeDb(); });

  it('applies twice; seeds seven coin perks once; old XP item stays XP', async () => {
    await db.exec(SQL_68);
    const rows = (await db.query(`SELECT currency, count(*)::int n FROM public.reward_items GROUP BY 1 ORDER BY 1`)).rows;
    assert.deepEqual(rows, [{ currency: 'coins', n: 7 }, { currency: 'xp', n: 1 }]);
  });

  it('students see coins and the perks; spending takes coins through the ledger', async () => {
    const s = await shop(db, STU);
    assert.equal(Number(s.coins), 150);
    assert.equal(s.items.filter((i) => i.currency === 'coins').length, 7);
    const r = await request(db, STU, await itemId(db, 'Front-row seat for a week'));
    assert.equal(r.currency, 'coins');
    assert.equal(Number(r.balance), 50);
    assert.equal(await coins(db, STU), 50);
    const led = await one(db, `SELECT delta, reason, ref FROM public.student_coin_ledger WHERE student_id = $1`, [STU]);
    assert.equal(led.delta, -100);
    assert.equal(led.reason, 'reward');
    // XP balance is untouched by coin spending.
    assert.equal(Number((await shop(db, STU)).balance), 1500);
  });

  it('refuses a perk the student cannot afford, with the coins still to go', async () => {
    await assert.rejects(request(db, STU2, await itemId(db, 'Certificate of effort')), /170 more coins/);
    assert.equal(await coins(db, STU2), 30);
  });

  it('cancel and reject give the coins back once', async () => {
    const id = (await request(db, STU, await itemId(db, 'Pick the music for practice'))).id;
    assert.equal(await coins(db, STU), 10);
    await as(db, STU, () => db.query(`SELECT public.reward_cancel($1)`, [id]));
    assert.equal(await coins(db, STU), 50);
    const id2 = (await request(db, STU, await itemId(db, 'Pick the music for practice'))).id;
    await as(db, HEAD, () => db.query(`SELECT public.reward_decide($1, 'rejected', 'Next week')`, [id2]));
    assert.equal(await coins(db, STU), 50);
    await assert.rejects(as(db, HEAD, () => db.query(`SELECT public.reward_decide($1, 'rejected', NULL)`, [id2])), /already handled/);
    assert.equal(await coins(db, STU), 50);
  });

  it('heads and assigned teachers hand perks out; other centres and other teachers cannot', async () => {
    const reqs = (await as(db, HEAD, () => one(db, `SELECT public.reward_admin() a`))).a.requests;
    const waiting = reqs.find((r) => r.status === 'requested');
    assert.ok(waiting);
    await assert.rejects(as(db, HEAD_K, () => db.query(`SELECT public.reward_decide($1, 'given', NULL)`, [waiting.id])), /Access denied/);
    await assert.rejects(as(db, STU2, () => db.query(`SELECT public.reward_decide($1, 'given', NULL)`, [waiting.id])), /Access denied/);
    await as(db, TEACHER, () => db.query(`SELECT public.reward_decide($1, 'given', NULL)`, [waiting.id]));
    const kota = (await as(db, HEAD_K, () => one(db, `SELECT public.reward_admin() a`))).a;
    assert.equal(kota.requests.length, 0);
    await assert.rejects(as(db, TEACHER, () => db.query(`SELECT public.reward_admin()`)), /Only the owner, a director or a centre head/);
  });

  it('heads add perks for their centre only and cannot change shared ones', async () => {
    const id = (await as(db, HEAD, () => one(db,
      `SELECT public.reward_item_save(NULL, 'Extra game time', '🎮', NULL, 70, NULL, true) id`))).id;
    const row = await one(db, `SELECT centre_id, currency FROM public.reward_items WHERE id = $1`, [id]);
    assert.deepEqual([row.centre_id, row.currency], [NORTH, 'coins']);
    // Kota students do not see North's perk; North students do.
    assert.ok(!(await shop(db, STU_K)).items.some((i) => i.name === 'Extra game time'));
    assert.ok((await shop(db, STU2)).items.some((i) => i.name === 'Extra game time'));
    const shared = await itemId(db, 'Certificate of effort');
    await assert.rejects(as(db, HEAD, () => db.query(
      `SELECT public.reward_item_save($1, 'X', '🎁', NULL, 5, NULL, true)`, [shared])), /shared by the owner/);
    await assert.rejects(as(db, HEAD_K, () => db.query(
      `SELECT public.reward_item_save($1, 'X', '🎁', NULL, 5, NULL, true)`, [id])), /Reward not found/);
    const admin = (await as(db, HEAD, () => one(db, `SELECT public.reward_admin() a`))).a;
    assert.equal(admin.items.find((i) => i.id === Number(id) || String(i.id) === String(id)).can_edit, true);
    assert.equal(admin.items.find((i) => i.name === 'Certificate of effort').can_edit, false);
  });

  it('old XP items still spend XP', async () => {
    const r = await request(db, STU_K, await itemId(db, 'Pencil set'));
    assert.equal(r.currency, 'xp');
    assert.equal(Number((await shop(db, STU_K)).balance), 1900);
    assert.equal(await coins(db, STU_K), 200);
  });

  it('while the switch is Only me, students do not see or buy perks', async () => {
    const db2 = await makeDb({ flag: 'owner_only' });
    const s = await shop(db2, STU);
    assert.ok(s.items.every((i) => i.currency === 'xp'));
    await assert.rejects(request(db2, STU, await itemId(db2, 'Front-row seat for a week')), /not available/);
  });

  it('rollback hides coin perks and restores the owner-only shop, keeping rows', async () => {
    const db2 = await makeDb();
    await request(db2, STU, await itemId(db2, 'Front-row seat for a week'));
    await db2.exec(ROLLBACK_68);
    await assert.rejects(as(db2, HEAD, () => db2.query(`SELECT public.reward_admin()`)), /Access denied/);
    assert.equal((await one(db2, `SELECT count(*)::int n FROM public.reward_items WHERE currency = 'coins' AND active`)).n, 0);
    assert.equal((await one(db2, `SELECT count(*)::int n FROM public.reward_redemptions WHERE currency = 'coins'`)).n, 1);
    const fn = await one(db2, `SELECT count(*)::int n FROM pg_proc WHERE proname IN ('reward_refund', 'reward_can_decide', 'reward_staff_centre')`);
    assert.equal(fn.n, 0);
  });
});

describe('class perks in the Arena shop (js/arenaView.js)', () => {
  it('labels coins and XP', () => {
    assert.equal(currencyLabel('coins'), 'coins');
    assert.equal(currencyLabel('xp'), 'XP');
    assert.equal(currencyLabel(undefined), 'XP');
  });

  it('student shop shows coin perks with coins to go', () => {
    const html = buildRewardShopHtml({
      can_request: true, balance: 0, earned: 0, spent: 0, coins: 30,
      items: [{ id: 1, name: 'Front-row seat', icon: '🪑', cost: 100, currency: 'coins', stock: null }],
      redemptions: [{ id: 9, name: 'Pick the music', icon: '🎵', cost: 40, currency: 'coins', status: 'rejected', requested_at: '2026-12-12' }],
    });
    assert.ok(html.includes('Coins to spend'));
    assert.ok(html.includes('70 coins to go'));
    assert.ok(html.includes('40 coins'));
    assert.ok(html.includes('coins returned'));
  });

  it('staff view marks shared perks as owner-only edits', () => {
    const html = buildRewardAdminHtml({
      network: false, perks: true, requests: [],
      items: [{ id: 1, name: 'Certificate', icon: '📜', cost: 200, currency: 'coins', active: true, given: 0, can_edit: false },
        { id: 2, name: 'Extra game', icon: '🎮', cost: 70, currency: 'coins', active: true, given: 0, can_edit: true }],
    });
    assert.ok(html.includes('data-edit-item="2"'));
    assert.ok(!html.includes('data-edit-item="1"'));
    assert.ok(html.includes('All centres'));
  });
});
