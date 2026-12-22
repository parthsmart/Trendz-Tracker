/**
 * Fast reads (migration 74): the rewritten functions must answer exactly as before.
 *
 * PGlite on minimal tables, comparing the old bodies (kept in the rollback file) with the new:
 *  - streak_calc on many made-up histories: gaps, shields, to-do days, before/after the to-do rule, staff;
 *  - settle_once_a_day settles once per day and kind, retries after a failure, and is not callable by students;
 *  - indexes replace the per-visit full table scans.
 */

import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const M74 = read('supabase/migrations/74_fast_reads.sql');
const R74 = read('supabase/rollbacks/74_fast_reads_rollback.sql');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** One function's CREATE statement out of a migration file. */
function functionFrom(sql, name) {
  const at = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  assert.ok(at >= 0, name);
  const tag = sql.slice(at).match(/AS (\$\w*\$)/)[1];
  const open = sql.indexOf(tag, at);
  return `${sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length)};`;
}

const BASE = `
  CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('app.today', true), '')::date, '2026-12-22') $$;
  CREATE TABLE public.results (student_id uuid, total integer, entry_date date);
  CREATE TABLE public.activity_results (student_id uuid, total integer, created_at timestamptz);
  CREATE TABLE public.daily_todo_log (student_id uuid, day date, tasks_total integer, all_done boolean, PRIMARY KEY (student_id, day));
  CREATE TABLE public.competition_settings (key text PRIMARY KEY, value text);
  INSERT INTO public.competition_settings VALUES ('todo_streak_start', '2026-11-20');
  CREATE FUNCTION public.is_practising_staff(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT p = '${id(1)}' $$;
  CREATE TABLE public.settle_log (kind text);
  CREATE FUNCTION public.xp_settle_awards() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
    IF current_setting('app.fail', true) = 'yes' THEN RAISE EXCEPTION 'settling failed'; END IF;
    INSERT INTO public.settle_log VALUES ('awards'); END $$;
  CREATE FUNCTION public.league_settle() RETURNS void LANGUAGE sql AS $$ INSERT INTO public.settle_log VALUES ('league') $$;
`;

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];

describe('streak_calc: same answers, one query (migration 74)', () => {
  let db;
  before(async () => {
    db = new PGlite();
    await db.exec(BASE);
    await db.exec(`CREATE FUNCTION public._todo_status_on_internal(p_student uuid, p_day date) RETURNS TABLE (done boolean) LANGUAGE sql STABLE AS $$
      SELECT g <= (l.tasks_total * CASE WHEN l.all_done THEN 1 ELSE 0 END) FROM public.daily_todo_log l, generate_series(1, l.tasks_total) g
       WHERE l.student_id = p_student AND l.day = p_day $$;`);
    await db.exec(functionFrom(read('supabase/migrations/70_staff_practice.sql'), 'streak_day_counts'));
    await db.exec(functionFrom(R74, 'streak_calc').replace('public.streak_calc(', 'public.streak_calc_old('));
    await db.exec(functionFrom(M74, 'streak_calc'));
    // 80 students with 75 days each around the to-do rule start: 1 is staff, 80 never practised.
    await db.exec(`
      SELECT setseed(0.42);
      INSERT INTO public.results
        SELECT ('00000000-0000-4000-8000-' || lpad(s::text, 12, '0'))::uuid, CASE WHEN random() < 0.1 THEN 0 ELSE 10 END, date '2026-12-22' - d
          FROM generate_series(1, 79) s, generate_series(0, 75) d WHERE random() < 0.4 + (s % 7) * 0.09;
      INSERT INTO public.activity_results
        SELECT ('00000000-0000-4000-8000-' || lpad(s::text, 12, '0'))::uuid, 5, (date '2026-12-22' - d)::timestamp AT TIME ZONE 'UTC' + random() * interval '20 hours'
          FROM generate_series(1, 79) s, generate_series(1, 75) d WHERE random() < 0.4;
      INSERT INTO public.daily_todo_log
        SELECT ('00000000-0000-4000-8000-' || lpad(s::text, 12, '0'))::uuid, date '2026-12-22' - d, floor(random() * 4)::int, random() < 0.8
          FROM generate_series(1, 80) s, generate_series(0, 40) d WHERE random() < 0.95;`);
  });

  for (const today of ['2026-12-22', '2026-12-10', '2026-11-20', '2026-11-10']) {
    it(`matches the old function for 80 students on ${today}`, async () => {
      await db.query("SELECT set_config('app.today', $1, false)", [today]);
      const r = await one(db, `
        SELECT count(*) FILTER (WHERE n IS DISTINCT FROM o)::int AS different, count(DISTINCT n)::int AS kinds
          FROM (SELECT public.streak_calc(u)::text AS n, public.streak_calc_old(u)::text AS o
                  FROM (SELECT ('00000000-0000-4000-8000-' || lpad(s::text, 12, '0'))::uuid AS u FROM generate_series(1, 80) s) q) c`);
      assert.equal(r.different, 0);
      assert.ok(r.kinds > 5, 'the histories really differ');
    });
  }

  it('nobody and a student without practice get zeros', async () => {
    const zero = { current_streak: 0, best_streak: 0, shields: 0, active_today: false };
    assert.deepEqual(await one(db, 'SELECT * FROM public.streak_calc(NULL)'), zero);
    assert.deepEqual(await one(db, 'SELECT * FROM public.streak_calc($1)', [id(999)]), zero);
  });
});

describe('settle_once_a_day (migration 74)', () => {
  let db;
  const settled = async () => (await db.query('SELECT kind, count(*)::int AS n FROM public.settle_log GROUP BY 1 ORDER BY 1')).rows;
  before(async () => {
    db = new PGlite();
    await db.exec(BASE);
    await db.exec(M74.slice(M74.indexOf('CREATE TABLE IF NOT EXISTS public.settle_runs'), M74.indexOf('CREATE OR REPLACE FUNCTION public.star_of_month(')));
  });

  it('settles each kind once a day', async () => {
    for (let i = 0; i < 3; i += 1) await db.exec("SELECT public.settle_once_a_day('awards'); SELECT public.settle_once_a_day('league')");
    assert.deepEqual(await settled(), [{ kind: 'awards', n: 1 }, { kind: 'league', n: 1 }]);
    await db.exec("SET app.today = '2026-12-23'; SELECT public.settle_once_a_day('awards'); SELECT public.settle_once_a_day('awards')");
    assert.deepEqual(await settled(), [{ kind: 'awards', n: 2 }, { kind: 'league', n: 1 }]);
  });

  it('a failed settle is tried again', async () => {
    await db.exec("SET app.today = '2026-12-24'; SET app.fail = 'yes'");
    await assert.rejects(db.exec("SELECT public.settle_once_a_day('awards')"), /settling failed/);
    await db.exec("SET app.fail = 'no'; SELECT public.settle_once_a_day('awards')");
    assert.equal((await settled())[0].n, 3);
  });

  it('students cannot call it or read its table', async () => {
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.exec("SELECT public.settle_once_a_day('awards')"), /permission denied/);
    await assert.rejects(db.exec('SELECT * FROM public.settle_runs'), /permission denied/);
    await db.exec('RESET ROLE');
  });
});

describe('migration 74 file', () => {
  it('no page view settles awards or leagues directly any more', () => {
    for (const name of ['star_of_month', 'my_profile', 'league_board']) {
      const body = functionFrom(M74, name);
      assert.match(body, /settle_once_a_day/, name);
      assert.doesNotMatch(body, /PERFORM public\.(xp_settle_awards|league_settle)\(/, name);
    }
  });

  it('the rollback restores every function the migration replaces, and drops what it added', () => {
    const made = (sql) => [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map((m) => m[1]);
    const restored = new Set(made(R74));
    const dropped = new Set([...R74.matchAll(/DROP FUNCTION IF EXISTS public\.(\w+)\(/g)].map((m) => m[1]));
    for (const name of made(M74)) assert.ok(restored.has(name) !== dropped.has(name), name);
  });
});
