/**
 * Shareable achievements, certificates and staff achievement alerts.
 *
 *  - migration 62 on PGlite with small stand-ins for the tables and helpers it uses
 *    (who sees which alert, cheers, share info, feature switches, rollback);
 *  - the pure helpers in js/shareCard.js and js/achievementAlertsView.js.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  shareCardModel,
  certificateModelFromMoment,
  momentFromLegacyBadge,
  collectibleShareModel,
  shareText,
  shareFileName,
  isCertificateMoment,
  wrapLines,
} from '../js/shareCard.js';
import { alertTimeLabel, alertsSummaryText, alertRowModel } from '../js/achievementAlertsView.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const MIGRATION_62 = read('supabase/migrations/62_achievement_sharing.sql');
const ROLLBACK_62 = read('supabase/rollbacks/62_achievement_sharing_rollback.sql');

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const C = { BAR: id(900), KOT: id(901) };
const P = {
  OWNER: id(1), HEAD: id(10), VICE: id(11), TCH: id(12), TCH2: id(15), STU: id(13), STU2: id(14),
  HEAD_K: id(20), STU_K: id(22),
};

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

  CREATE TABLE public.centres (id uuid PRIMARY KEY, name text NOT NULL, code text NOT NULL,
    status text NOT NULL DEFAULT 'active');
  CREATE TABLE public.profiles (
    id uuid PRIMARY KEY, full_name text, student_code text, role text NOT NULL, level text,
    centre_id uuid REFERENCES public.centres(id), active boolean NOT NULL DEFAULT true, deleted_at timestamptz);
  CREATE TABLE public.teacher_student_assignments (teacher_id uuid, student_id uuid);
  CREATE TABLE public.badge_catalogue (key text PRIMARY KEY, name text, icon text, description text,
    category text, sort_order int DEFAULT 0);
  CREATE TABLE public.student_badges (student_id uuid, badge_key text, earned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, badge_key));
  CREATE TABLE public.xp_awards (id bigserial PRIMARY KEY, kind text, period_start date, period_end date,
    level text, student_id uuid, xp bigint, created_at timestamptz DEFAULT now());
  CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text NOT NULL, group_name text NOT NULL DEFAULT 'Other',
    description text NOT NULL DEFAULT '', state text NOT NULL DEFAULT 'everyone', sort_order int NOT NULL DEFAULT 0);

  CREATE FUNCTION public.my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.role FROM public.profiles p WHERE p.id = auth.uid() AND p.active AND p.deleted_at IS NULL $$;
  CREATE FUNCTION public.my_centre() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.centre_id FROM public.profiles p WHERE p.id = auth.uid() AND p.active AND p.deleted_at IS NULL $$;
  CREATE FUNCTION public.is_network_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(public.my_role() IN ('owner', 'director', 'admin'), false) $$;
  CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
  CREATE FUNCTION public.is_centre_admin(p_centre uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.is_network_admin() OR COALESCE(p_centre IS NOT NULL
      AND public.my_role() IN ('centre_head', 'vice_centre_head') AND public.my_centre() = p_centre, false) $$;
  CREATE FUNCTION public.feature_allowed(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
      WHEN 'off' THEN false WHEN 'owner_only' THEN public.is_owner() ELSE true END $$;
  CREATE FUNCTION public.social_level_rank(p_level text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT array_position(ARRAY['KA-1', 'KA-2', 'KA-3', 'Level 1', 'Level 2', 'Level 3', 'Level 4',
      'Level 5', 'Level 6', 'Graduate', 'Master', 'Grandmaster'], p_level) $$;

  INSERT INTO public.centres VALUES ('${C.BAR}', 'Baran Centre', 'BAR'), ('${C.KOT}', 'Kota Centre', 'KOT');
  INSERT INTO public.profiles (id, full_name, student_code, role, level, centre_id) VALUES
    ('${P.OWNER}', 'Owner One', 'TZ_01', 'owner', NULL, NULL),
    ('${P.HEAD}', 'Head B', 'BAR_T01', 'centre_head', NULL, '${C.BAR}'),
    ('${P.VICE}', 'Vice B', 'BAR_T02', 'vice_centre_head', NULL, '${C.BAR}'),
    ('${P.TCH}', 'Teacher B', 'BAR_T03', 'teacher', NULL, '${C.BAR}'),
    ('${P.TCH2}', 'Teacher Other', 'BAR_T04', 'teacher', NULL, '${C.BAR}'),
    ('${P.STU}', 'Aarav Kumar Sharma', 'BAR_01', 'student', 'Level 2', '${C.BAR}'),
    ('${P.STU2}', 'Diya Jain', 'BAR_02', 'student', 'Level 1', '${C.BAR}'),
    ('${P.HEAD_K}', 'Head K', 'KOT_T01', 'centre_head', NULL, '${C.KOT}'),
    ('${P.STU_K}', 'Kabir Rao', 'KOT_01', 'student', 'Level 3', '${C.KOT}');
  INSERT INTO public.teacher_student_assignments VALUES ('${P.TCH}', '${P.STU}');
  INSERT INTO public.badge_catalogue (key, name, icon, description, category) VALUES
    ('streak_7', 'One-week streak', '📅', 'Reach a 7-day streak.', 'streak'),
    ('tier_gold', 'Gold rank', '🥇', 'Reach 3,000 XP.', 'rank'),
    ('star_month', 'Star of the Month', '⭐', 'Earn the most XP in your level in a month.', 'award');
  GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO authenticated;
`;

async function as(db, uid, role = 'authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(`SET ROLE ${role}`);
}

async function attempt(db, sql, params = []) {
  try {
    const { rows } = await db.query(sql, params);
    return { ok: true, rows };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function freshDb({ everyone = true } = {}) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(MIGRATION_62);
  if (everyone) await db.exec("UPDATE public.feature_flags SET state = 'everyone' WHERE key LIKE 'achievement_%'");
  // Achievements happen as the system (service role / triggers).
  await db.exec(`
    INSERT INTO public.student_badges (student_id, badge_key) VALUES ('${P.STU}', 'streak_7'), ('${P.STU_K}', 'streak_7');
    INSERT INTO public.student_badges (student_id, badge_key, earned_at) VALUES ('${P.STU2}', 'streak_7', now() - interval '5 days');
    INSERT INTO public.student_badges (student_id, badge_key) VALUES ('${P.STU}', 'star_month');
    UPDATE public.profiles SET level = 'Level 3' WHERE id = '${P.STU}';
    UPDATE public.profiles SET level = 'Level 1' WHERE id = '${P.STU_K}';
    INSERT INTO public.xp_awards (kind, period_start, period_end, level, student_id, xp)
      VALUES ('month', date_trunc('month', now() - interval '1 month')::date,
              (date_trunc('month', now()) - interval '1 day')::date, 'Level 3', '${P.STU}', 900),
             ('week', DATE '2020-01-06', DATE '2020-01-12', 'Level 3', '${P.STU}', 100);
  `);
  return db;
}

const alertsFor = async (db, uid) => {
  await as(db, uid);
  const { rows } = await db.query('SELECT public.staff_achievement_alerts() AS r');
  return rows[0].r;
};

describe('migration 62: achievement alerts', () => {
  it('writes one alert per new badge, level-up and recent award, and skips backfills and down-levels', async () => {
    const db = await freshDb();
    await as(db, null, 'postgres');
    const { rows } = await db.query('SELECT student_id, kind, ref, title, big FROM public.achievement_alerts ORDER BY id');
    const mine = rows.filter((r) => r.student_id === P.STU);
    assert.deepEqual(mine.map((r) => r.kind).sort(), ['award', 'badge', 'level_up']);
    assert.equal(mine.find((r) => r.kind === 'level_up').title, 'Reached Level 3');
    assert.equal(mine.find((r) => r.kind === 'award').title, 'Star of the Month');
    assert.ok(mine.every((r) => r.ref !== 'star_month'), 'award badge is left to the award trigger');
    assert.ok(!rows.some((r) => r.student_id === P.STU2), 'old badge is not news');
    assert.ok(!rows.some((r) => r.student_id === P.STU_K && r.kind === 'level_up'), 'moving down is not a level-up');
    assert.equal(rows.filter((r) => r.kind === 'award').length, 1, 'award for an old period is skipped');
  });

  it('shows each staff member only their own students', async () => {
    const db = await freshDb();
    const names = (r) => [...new Set(r.items.map((i) => i.code))].sort();
    assert.deepEqual(names(await alertsFor(db, P.TCH)), ['BAR_01']);
    assert.deepEqual(names(await alertsFor(db, P.TCH2)), []);
    assert.deepEqual(names(await alertsFor(db, P.HEAD)), ['BAR_01']);
    assert.deepEqual(names(await alertsFor(db, P.VICE)), ['BAR_01']);
    assert.deepEqual(names(await alertsFor(db, P.HEAD_K)), ['KOT_01']);
    assert.deepEqual(names(await alertsFor(db, P.OWNER)), ['BAR_01', 'KOT_01']);
    const stu = await alertsFor(db, P.STU);
    assert.equal(stu.enabled, false);
    assert.equal(stu.items.length, 0);
  });

  it('marks seen and cheers per staff member; students and other centres cannot', async () => {
    const db = await freshDb();
    const head = await alertsFor(db, P.HEAD);
    assert.equal(head.unread, 3);
    const award = head.items.find((i) => i.kind === 'award');
    await as(db, P.HEAD);
    await db.query('SELECT public.staff_achievement_alert_mark($1::bigint[], true)', [[award.id]]);
    let after = await alertsFor(db, P.HEAD);
    assert.equal(after.unread, 2);
    assert.equal(after.items.find((i) => i.id === award.id).cheered, true);
    assert.equal((await alertsFor(db, P.VICE)).unread, 3, 'vice head still has them unread');
    await as(db, P.HEAD);
    await db.query('SELECT public.staff_achievement_alert_mark()');
    after = await alertsFor(db, P.HEAD);
    assert.equal(after.unread, 0);
    assert.equal(after.items.find((i) => i.id === award.id).cheered, true, 'mark-all keeps the cheer');

    await as(db, P.HEAD_K);
    const { rows } = await db.query('SELECT public.staff_achievement_alert_mark($1::bigint[], true) AS n', [[award.id]]);
    assert.equal(rows[0].n, 0, 'other centre head cannot cheer');
    await as(db, P.STU);
    const r = await attempt(db, 'SELECT public.staff_achievement_alert_mark()');
    assert.equal(r.ok, false);
    const direct = await attempt(db, 'SELECT * FROM public.achievement_alerts');
    assert.equal(direct.ok, false, 'no direct table access');
  });

  it('share info: first name, centre and moments with cheers, only for allowed viewers', async () => {
    const db = await freshDb();
    await as(db, P.TCH);
    const alerts = (await db.query('SELECT public.staff_achievement_alerts() AS r')).rows[0].r;
    const lvl = alerts.items.find((i) => i.kind === 'level_up');
    await db.query('SELECT public.staff_achievement_alert_mark($1::bigint[], true)', [[lvl.id]]);

    await as(db, P.STU);
    const info = (await db.query('SELECT public.achievement_share_info() AS r')).rows[0].r;
    assert.equal(info.enabled, true);
    assert.equal(info.first_name, 'Aarav');
    assert.equal(info.full_name, 'Aarav Kumar Sharma');
    assert.equal(info.centre_name, 'Baran Centre');
    const ids = info.moments.map((m) => m.id);
    assert.ok(ids.includes('badge:streak_7'));
    assert.ok(ids.includes('level:Level 3'));
    assert.ok(ids.some((x) => x.startsWith('award:')));
    assert.ok(!ids.includes('badge:star_month'));
    assert.equal(info.moments.find((m) => m.id === 'level:Level 3').cheers, 1);

    await as(db, P.STU2);
    assert.equal((await attempt(db, 'SELECT public.achievement_share_info($1)', [P.STU])).ok, false);
    await as(db, P.HEAD_K);
    assert.equal((await attempt(db, 'SELECT public.achievement_share_info($1)', [P.STU])).ok, false);
    await as(db, P.HEAD);
    assert.equal((await attempt(db, 'SELECT public.achievement_share_info($1)', [P.STU])).ok, true);
  });

  it('starts owner_only: only the owner sees it until switched on', async () => {
    const db = await freshDb({ everyone: false });
    assert.equal((await alertsFor(db, P.HEAD)).enabled, false);
    assert.equal((await alertsFor(db, P.OWNER)).enabled, true);
    await as(db, P.STU);
    assert.equal((await db.query('SELECT public.achievement_share_info() AS r')).rows[0].r.enabled, false);
  });

  it('runs twice and rolls back cleanly', async () => {
    const db = await freshDb();
    await as(db, null, 'postgres');
    await db.exec('RESET ROLE');
    await db.exec(MIGRATION_62);
    await db.exec(ROLLBACK_62);
    const { rows } = await db.query("SELECT to_regclass('public.achievement_alerts') AS t");
    assert.equal(rows[0].t, null);
    await db.exec("UPDATE public.profiles SET level = 'Level 6' WHERE id = '" + P.STU + "'");
  });
});

describe('share card helpers', () => {
  const info = {
    first_name: 'Aarav', full_name: 'Aarav Kumar Sharma', centre_name: 'Baran Centre', level: 'Level 3',
    moments: [
      { id: 'badge:streak_7', kind: 'badge', key: 'streak_7', category: 'streak', title: 'One-week streak', icon: '📅', detail: 'Reach a 7-day streak.', at: '2026-12-10T10:00:00Z', big: false },
      { id: 'award:5', kind: 'award', key: 'month', category: 'award', title: 'Star of the Month', icon: '⭐', detail: 'Most XP in Level 3 · November 2026', at: '2026-11-30T18:30:00Z', big: true },
      { id: 'badge:tier_gold', kind: 'badge', key: 'tier_gold', category: 'rank', title: 'Gold rank', icon: '🥇', detail: '', at: '2026-12-01T10:00:00Z', big: true },
    ],
  };

  it('public card uses the first name and centre only', () => {
    const m = shareCardModel(info, info.moments[0]);
    assert.equal(m.name, 'Aarav');
    assert.equal(m.centre, 'Baran Centre');
    assert.ok(!JSON.stringify(m).includes('Sharma'));
    assert.equal(m.title, 'One-week streak');
    assert.match(m.date, /10 Dec 2026/);
  });

  it('certificate uses the full name and knows which moments get one', () => {
    const c = certificateModelFromMoment(info, info.moments[1]);
    assert.equal(c.name, 'Aarav Kumar Sharma');
    assert.equal(c.title, 'Star of the Month');
    assert.equal(isCertificateMoment(info.moments[0]), false);
    assert.equal(isCertificateMoment(info.moments[1]), true);
    assert.equal(isCertificateMoment(info.moments[2]), true);
    assert.equal(isCertificateMoment({ kind: 'level_up' }), true);
  });

  it('maps old ?badge= links to a moment', () => {
    assert.equal(momentFromLegacyBadge(info, 'tier_gold').id, 'badge:tier_gold');
    assert.equal(momentFromLegacyBadge(info, 'star_month').id, 'award:5');
    assert.equal(momentFromLegacyBadge(info, 'week_champion'), null);
  });

  it('collectible card share model', () => {
    const m = collectibleShareModel({ first_name: 'Aarav', centre_name: 'Baran Centre' },
      { key: 'ramanujan', number: 2, name: 'Srinivasa Ramanujan', rarity: 'legendary', subtitle: 'India · 1887–1920', copies: 1 });
    assert.equal(m.kind, 'card');
    assert.equal(m.name, 'Aarav');
    assert.match(m.title, /Ramanujan/);
    assert.equal(m.rarity, 'legendary');
  });

  it('text, file names and line wrapping', () => {
    assert.match(shareText(shareCardModel(info, info.moments[0])), /Aarav.*One-week streak.*Trendz/);
    assert.equal(shareFileName({ title: 'Star of the Month!' }, 'certificate'), 'trendz-certificate-star-of-the-month.png');
    const measure = (s) => s.length * 10;
    assert.deepEqual(wrapLines('one two three four', 100, measure), ['one two', 'three four']);
    assert.deepEqual(wrapLines('', 90, measure), []);
  });
});

describe('staff alert helpers', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  it('time labels', () => {
    assert.equal(alertTimeLabel('2026-12-12T11:59:30Z', now), 'Just now');
    assert.equal(alertTimeLabel('2026-12-12T11:00:00Z', now), '1 hr ago');
    assert.equal(alertTimeLabel('2026-12-11T10:00:00Z', now), 'Yesterday');
    assert.equal(alertTimeLabel('2026-12-05T10:00:00Z', now), '7 days ago');
  });
  it('summary and rows', () => {
    assert.equal(alertsSummaryText({ unread: 0, items: [] }), 'No new achievements in the last 30 days.');
    assert.equal(alertsSummaryText({ unread: 2, items: [{}, {}] }), '2 new');
    const row = alertRowModel({ id: 1, name: 'Aarav Kumar Sharma', code: 'BAR_01', title: 'Star of the Month', icon: '⭐', big: true, seen: false, cheered: false, at: '2026-12-12T11:00:00Z', student_id: 'x' }, now);
    assert.equal(row.headline, 'Aarav Kumar Sharma earned Star of the Month');
    assert.equal(row.isNew, true);
    assert.match(row.profileHref, /student=x/);
  });
});
