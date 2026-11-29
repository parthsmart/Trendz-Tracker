/**
 * Rush mode (shared/rush.js, api/_rush.js, migration NN_rush_mode.sql in PGlite) and the
 * virtual abacus value logic (shared/abacus.js).
 */

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

import {
  RUSH_DURATIONS,
  RUSH_MIX_KEYS,
  RUSH_STRIKES,
  generateRushQuestion,
  generateRushSet,
  gradeRushRun,
  isRushAnswerCorrect,
  resolveRushSettings,
  rushActivityName,
  rushBestsFromRows,
  rushMixesForLevel,
  rushPoolSize,
  rushTier,
  seededRng,
  updateRushBest,
} from '../shared/rush.js';
import { assessAttempt } from '../shared/fairPlay.js';
import { STUDENT_LEVELS } from '../shared/levels.js';
import { handleRushStart, handleRushSubmit } from '../api/_rush.js';
import { clearFairPlayCache } from '../api/_fairPlay.js';
import {
  ABACUS_MAX_RODS,
  ABACUS_MIN_RODS,
  abacusValue,
  anzanOpacity,
  clampRods,
  digitToRod,
  dragBead,
  emptyRods,
  generateAbacusSum,
  generateTargetNumber,
  kaSumSpec,
  maxAbacusValue,
  resizeRods,
  rodDigit,
  rodsForValue,
  setRodDigit,
  stepRod,
  tapBead,
} from '../shared/abacus.js';
import { FEATURE_REGISTRY } from '../shared/featureFlags.js';
import { DRILL_ACTION_FEATURES } from '../api/_featureFlags.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const RUSH_FILE = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => /_rush_mode\.sql$/.test(f));
const RUSH_SQL = read(`supabase/migrations/${RUSH_FILE}`);

const SYMBOL_OPS = { '+': (a, b) => a + b, '−': (a, b) => a - b, '×': (a, b) => a * b, '÷': (a, b) => a / b };

/* ============================================================ questions */

describe('rush question generation', () => {
  it('maps every level to a tier and keeps KA on add and subtract', () => {
    assert.equal(rushTier('KA-1'), 0);
    assert.equal(rushTier('KA-3'), 0);
    assert.equal(rushTier('Level 2'), 1);
    assert.equal(rushTier('Level 4'), 2);
    assert.equal(rushTier('Level 6'), 3);
    assert.equal(rushTier('Grandmaster'), 3);
    assert.equal(rushTier(null), 1);
    assert.deepEqual(rushMixesForLevel('KA-2'), ['add_sub']);
    assert.deepEqual(rushMixesForLevel('Level 3'), RUSH_MIX_KEYS);
  });

  it('gives whole, non-negative answers that match the printed sum, at every level and mix', () => {
    for (const level of STUDENT_LEVELS) {
      for (const mix of rushMixesForLevel(level)) {
        const set = generateRushSet({ mix, level, count: 300, rng: seededRng(level.length * 31 + mix.length) });
        assert.equal(set.length, 300);
        for (const q of set) {
          const [a, sym, b] = q.text.split(' ');
          const value = SYMBOL_OPS[sym](Number(a), Number(b));
          assert.equal(value, q.answer, `${level} ${q.text}`);
          assert.ok(Number.isInteger(q.answer) && q.answer >= 0, `${level} ${q.text}`);
        }
        for (let i = 1; i < set.length; i += 1) assert.notEqual(set[i].text, set[i - 1].text);
      }
    }
  });

  it('keeps KA sums to single digits and uses only the chosen operations', () => {
    const set = generateRushSet({ mix: 'add_sub', level: 'KA-1', count: 200, rng: seededRng(5) });
    for (const q of set) {
      const [a, sym, b] = q.text.split(' ');
      assert.ok(['+', '−'].includes(sym));
      assert.ok(Number(a) <= 9 && Number(b) <= 9 && Number(b) >= 1);
    }
    const md = generateRushSet({ mix: 'mul_div', level: 'Level 1', count: 200, rng: seededRng(6) });
    assert.ok(md.every((q) => q.op === 'mul' || q.op === 'div'));
    assert.ok(md.some((q) => q.op === 'mul') && md.some((q) => q.op === 'div'));
  });

  it('is repeatable with a seed', () => {
    const a = generateRushSet({ mix: 'mixed', level: 'Level 5', count: 20, rng: seededRng(42) });
    const b = generateRushSet({ mix: 'mixed', level: 'Level 5', count: 20, rng: seededRng(42) });
    assert.deepEqual(a, b);
    assert.throws(() => generateRushQuestion(seededRng(1), 'pow', 1));
  });

  it('sizes the pool beyond anything a person can answer', () => {
    assert.equal(rushPoolSize(60), 140);
    assert.equal(rushPoolSize(180), 380);
    assert.ok(rushPoolSize(9999) <= 400);
  });

  it('validates settings against the level', () => {
    assert.deepEqual(resolveRushSettings({ mix: 'mixed', seconds: 120, variant: 'survival' }, 'Level 3'), {
      ok: true, mix: 'mixed', seconds: 120, variant: 'survival',
    });
    assert.equal(resolveRushSettings({ mix: 'mixed', seconds: 120 }, 'KA-1').ok, false);
    assert.equal(resolveRushSettings({ mix: 'add_sub', seconds: 90 }, 'KA-1').ok, false);
    assert.equal(resolveRushSettings({ mix: 'add_sub', seconds: 60, variant: 'zen' }, 'KA-1').ok, false);
    assert.equal(resolveRushSettings({ mix: 'cubes', seconds: 60 }, 'Level 6').ok, false);
    assert.deepEqual(RUSH_DURATIONS, [60, 120, 180]);
  });

  it('names activities stably (XP and bests group by the name)', () => {
    assert.equal(rushActivityName({ variant: 'classic', mix: 'add_sub', seconds: 60 }), 'Rush · Add & subtract · 1 min');
    assert.equal(rushActivityName({ variant: 'survival', mix: 'mixed', seconds: 180 }), 'Rush · All four · 3 min · 3 strikes');
  });
});

/* ============================================================ scoring */

describe('rush scoring', () => {
  const expected = [5, 12, 7, 9, 30, 4, 8];

  it('auto-advance check accepts only the exact number', () => {
    assert.equal(isRushAnswerCorrect('12', 12), true);
    assert.equal(isRushAnswerCorrect(' 1,2 ', 12), true);
    assert.equal(isRushAnswerCorrect('1', 12), false);
    assert.equal(isRushAnswerCorrect('', 0), false);
    assert.equal(isRushAnswerCorrect('0', 0), true);
    assert.equal(isRushAnswerCorrect('12a', 12), false);
  });

  it('counts right, wrong and skipped in classic', () => {
    const g = gradeRushRun({
      expected,
      answers: [{ i: 0, a: '5' }, { i: 1, a: '11' }, { i: 2, skip: true }, { i: 3, a: '9' }, { i: 4, a: '' }],
    });
    assert.deepEqual(g, { ok: true, correct: 2, wrong: 2, skipped: 1, attempted: 4, seen: 5, score: 2, struckOut: false });
  });

  it('ends survival at the third strike and ignores anything after it', () => {
    const g = gradeRushRun({
      expected,
      variant: 'survival',
      answers: [{ i: 0, a: '1' }, { i: 1, a: '12' }, { i: 2, a: '1' }, { i: 3, skip: true }, { i: 4, a: '1' }, { i: 5, a: '4' }, { i: 6, a: '8' }],
    });
    assert.equal(g.struckOut, true);
    assert.equal(g.wrong, RUSH_STRIKES);
    assert.equal(g.correct, 1, 'answers after the third strike do not count');
    assert.equal(g.seen, 5);
  });

  it('classic never strikes out', () => {
    const g = gradeRushRun({ expected, answers: expected.map((_, i) => ({ i, a: '999' })) });
    assert.equal(g.struckOut, false);
    assert.equal(g.wrong, expected.length);
  });

  it('refuses tampered answer lists', () => {
    assert.equal(gradeRushRun({ expected, answers: [{ i: 1, a: '12' }, { i: 1, a: '12' }] }).ok, false);
    assert.equal(gradeRushRun({ expected, answers: [{ i: 2, a: '7' }, { i: 0, a: '5' }] }).ok, false);
    assert.equal(gradeRushRun({ expected, answers: [{ i: 99, a: '1' }] }).ok, false);
    assert.equal(gradeRushRun({ expected, answers: 'all right' }).ok, false);
    assert.equal(gradeRushRun({ expected: [1], answers: [{ i: 0 }, { i: 1 }] }).ok, false);
  });

  it('fair play rejects impossible runs and flags very fast ones', () => {
    assert.equal(assessAttempt({ kind: 'rush', attempted: 300, correct: 300, usedSeconds: 60 }).verdict, 'reject');
    const fast = assessAttempt({ kind: 'rush', attempted: 110, correct: 110, usedSeconds: 60 });
    assert.equal(fast.verdict, 'flag');
    assert.deepEqual(fast.reasons, ['too_fast']);
    assert.equal(assessAttempt({ kind: 'rush', attempted: 45, correct: 40, usedSeconds: 60 }).verdict, 'ok');
  });
});

/* ============================================================ personal bests */

describe('rush personal bests', () => {
  const run = { variant: 'classic', mix: 'add_sub', seconds: 60 };

  it('keeps one best per variant, mix and duration and needs a strictly higher score', () => {
    let r = updateRushBest({}, { ...run, score: 20 }, 't1');
    assert.equal(r.isNew, true);
    assert.equal(r.previous, null);
    r = updateRushBest(r.bests, { ...run, score: 20 }, 't2');
    assert.equal(r.isNew, false, 'a tie is not a new best');
    r = updateRushBest(r.bests, { ...run, score: 25 }, 't3');
    assert.equal(r.isNew, true);
    assert.equal(r.previous, 20);
    r = updateRushBest(r.bests, { ...run, seconds: 120, score: 10 }, 't4');
    assert.equal(r.isNew, true);
    assert.deepEqual(Object.keys(r.bests).sort(), ['classic:add_sub:120', 'classic:add_sub:60']);
    assert.equal(r.bests['classic:add_sub:60'].score, 25);
    assert.equal(updateRushBest(r.bests, { ...run, variant: 'survival', score: 0 }).isNew, false, 'zero is never a best');
  });

  it('reads my_rush_bests rows', () => {
    const map = rushBestsFromRows([
      { variant: 'classic', mix: 'mixed', seconds: 180, best: 40, at: 'x' },
      { variant: 'classic', mix: 'mixed', seconds: '180', best: 44, at: 'y' },
      null,
      { variant: 'survival', mix: 'add_sub', seconds: 60, best: 'bad' },
    ]);
    assert.deepEqual(map, { 'classic:mixed:180': { score: 44, at: 'y' } });
  });
});

/* ============================================================ API */

function fakeRes() {
  return {
    code: 200,
    body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

/** Minimal Supabase stand-in: enough of from()/insert/select/update/eq for _rush.js. */
function fakeDb() {
  const tables = { drill_sessions: [], activity_results: [], fair_play_thresholds: [], student_xp_events: [] };
  let n = 0;
  const db = {
    tables,
    rpcCalls: [],
    rpc(name, args) { this.rpcCalls.push([name, args]); return Promise.resolve({ data: null, error: null }); },
    from(table) {
      const rows = tables[table];
      let op = 'select';
      let payload = null;
      const filters = [];
      let single = false;
      let maybe = false;
      const q = {
        select() { return q; },
        insert(p) { op = 'insert'; payload = p; return q; },
        update(p) { op = 'update'; payload = p; return q; },
        eq(k, v) { filters.push((r) => r[k] === v); return q; },
        neq(k, v) { filters.push((r) => r[k] !== v); return q; },
        lt() { return q; },
        order() { return q; },
        limit() { return q; },
        single() { single = true; return q; },
        maybeSingle() { maybe = true; return q; },
        then(resolve) {
          let data;
          if (op === 'insert') {
            const row = { id: `id-${(n += 1)}`, ...payload };
            rows.push(row);
            data = single ? row : [row];
          } else {
            const hit = rows.filter((r) => filters.every((f) => f(r)));
            if (op === 'update') hit.forEach((r) => Object.assign(r, payload));
            data = single || maybe ? hit[0] || null : hit;
          }
          resolve({ data, error: single && !data ? { message: 'none' } : null });
        },
      };
      return q;
    },
  };
  return db;
}

describe('rush API', () => {
  const student = { id: 'stu-1', level: 'Level 3' };

  it('starts a run with answers on each question and stores the key', async () => {
    const db = fakeDb();
    const res = fakeRes();
    await handleRushStart({ body: { mix: 'mixed', seconds: 60, variant: 'classic' }, student, adminSupabase: db, res, now: 1_000_000 });
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(res.body.questions.length, rushPoolSize(60));
    const s = db.tables.drill_sessions[0];
    assert.equal(s.activity_type, 'rush');
    assert.deepEqual(s.expected, res.body.questions.map((q) => q.answer));
    assert.equal(s.settings.variant, 'classic');
  });

  it('refuses a mix above the level', async () => {
    const res = fakeRes();
    await handleRushStart({ body: { mix: 'mixed', seconds: 60 }, student: { id: 's', level: 'KA-1' }, adminSupabase: fakeDb(), res });
    assert.equal(res.code, 400);
  });

  async function startedRun(variant = 'classic', now = 1_000_000) {
    const db = fakeDb();
    const res = fakeRes();
    await handleRushStart({ body: { mix: 'add_sub', seconds: 60, variant }, student, adminSupabase: db, res, now });
    return { db, start: res.body };
  }

  it('regrades on the server, saves once and reports the personal best', async () => {
    clearFairPlayCache();
    const t0 = 1_000_000;
    const { db, start } = await startedRun('classic', t0);
    const answers = start.questions.slice(0, 30).map((q, i) => ({ i, a: i < 25 ? String(q.answer) : String(q.answer + 1) }));
    const res = fakeRes();
    await handleRushSubmit({ body: { session_id: start.session_id, answers }, student, adminSupabase: db, res, now: t0 + 63_500 });
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(res.body.correct, 25);
    assert.equal(res.body.wrong, 5);
    assert.equal(res.body.personal_best, true);
    assert.equal(res.body.previous_best, null);
    const saved = db.tables.activity_results[0];
    assert.equal(saved.activity_type, 'rush');
    assert.equal(saved.activity_name, 'Rush · Add & subtract · 1 min');
    assert.equal(saved.total, 30);
    assert.equal(saved.time_seconds, 60);

    const again = fakeRes();
    await handleRushSubmit({ body: { session_id: start.session_id, answers }, student, adminSupabase: db, res: again, now: t0 + 64_000 });
    assert.equal(again.code, 400, 'a run is saved once');
    assert.equal(db.tables.activity_results.length, 1);
  });

  it('rejects an impossible run and saves nothing', async () => {
    clearFairPlayCache();
    const t0 = 2_000_000;
    const { db, start } = await startedRun('classic', t0);
    const answers = start.questions.slice(0, 130).map((q, i) => ({ i, a: String(q.answer) }));
    const res = fakeRes();
    await handleRushSubmit({ body: { session_id: start.session_id, answers }, student, adminSupabase: db, res, now: t0 + 33_000 });
    assert.equal(res.code, 400);
    assert.equal(res.body.code, 'FAIR_PLAY_REJECTED');
    assert.equal(db.tables.activity_results.length, 0);
  });

  it('flags a very fast run for review but saves it', async () => {
    clearFairPlayCache();
    const t0 = 3_000_000;
    const { db, start } = await startedRun('classic', t0);
    const answers = start.questions.slice(0, 115).map((q, i) => ({ i, a: String(q.answer) }));
    const res = fakeRes();
    await handleRushSubmit({ body: { session_id: start.session_id, answers }, student, adminSupabase: db, res, now: t0 + 63_100 });
    assert.equal(res.code, 200);
    assert.equal(res.body.under_review, true);
    assert.equal(db.rpcCalls.filter(([n]) => n === 'fair_play_open_review').length, 1);
  });

  it('refuses a late submit and runs that are not Rush', async () => {
    const t0 = 4_000_000;
    const { db, start } = await startedRun('survival', t0);
    const res = fakeRes();
    await handleRushSubmit({ body: { session_id: start.session_id, answers: [] }, student, adminSupabase: db, res, now: t0 + 120_000 });
    assert.equal(res.code, 400);
    db.tables.drill_sessions.push({ id: 'basics-1', student_id: student.id, activity_type: 'basics', status: 'open' });
    const res2 = fakeRes();
    await handleRushSubmit({ body: { session_id: 'basics-1', answers: [] }, student, adminSupabase: db, res: res2 });
    assert.equal(res2.code, 404);
  });

  it('survival time comes from the client only when it is shorter than the server clock', async () => {
    clearFairPlayCache();
    const t0 = 5_000_000;
    const { db, start } = await startedRun('survival', t0);
    const answers = [0, 1, 2].map((i) => ({ i, a: '-1' }));
    const res = fakeRes();
    await handleRushSubmit({ body: { session_id: start.session_id, answers, used_seconds: 500 }, student, adminSupabase: db, res, now: t0 + 13_000 });
    assert.equal(res.code, 200);
    assert.equal(res.body.struck_out, true);
    assert.equal(res.body.used_seconds, 10);
  });

  it('is behind the rush_mode switch', () => {
    assert.equal(DRILL_ACTION_FEATURES.rush_start, 'rush_mode');
    const rush = FEATURE_REGISTRY.find((f) => f.key === 'rush_mode');
    const abacus = FEATURE_REGISTRY.find((f) => f.key === 'virtual_abacus');
    assert.deepEqual(rush.paths, ['/pages/rush.html']);
    assert.deepEqual(abacus.paths, ['/pages/abacus.html']);
  });
});

/* ============================================================ SQL */

describe('rush SQL (PGlite)', () => {
  let db;
  const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
  const PEER = 'bbbbbbbb-0000-4000-8000-000000000002';
  const CHEAT = 'cccccccc-0000-4000-8000-000000000003';
  const OTHER_CENTRE = 'dddddddd-0000-4000-8000-000000000004';
  const OTHER_LEVEL = 'eeeeeeee-0000-4000-8000-000000000005';
  const C1 = '11111111-0000-4000-8000-000000000001';
  const C2 = '22222222-0000-4000-8000-000000000002';

  const as = async (uid, fn) => {
    await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
    try { return await fn(); } finally { await db.exec('RESET ROLE;'); }
  };
  const board = (uid, args = '60, \'classic\', \'add_sub\'') =>
    as(uid, async () => (await db.query(`SELECT * FROM public.rush_leaderboard(${args})`)).rows);

  async function addRun(student, correct, { variant = 'classic', mix = 'add_sub', seconds = 60, status = null, daysAgo = 0 } = {}) {
    await db.query(
      `INSERT INTO public.activity_results (student_id, activity_type, activity_name, correct, total, settings, fair_play_status, created_at)
       VALUES ($1, 'rush', 'x', $2, $2 + 2, $3, $4, now() - make_interval(days => $5))`,
      [student, correct, JSON.stringify({ variant, mix, seconds }), status, daysAgo],
    );
  }

  before(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, level text, full_name text, student_code text,
        active boolean DEFAULT true, leaderboard_visible boolean DEFAULT true, centre_id uuid);
      CREATE TABLE public.drill_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_type text,
        CONSTRAINT drill_sessions_activity_type_check CHECK (activity_type IN ('flash_anzan', 'element', 'basics', 'round', 'memoriad')));
      CREATE TABLE public.activity_results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, activity_type text,
        activity_name text, correct integer, total integer, settings jsonb, fair_play_status text, created_at timestamptz DEFAULT now(),
        CONSTRAINT activity_results_activity_type_check CHECK (activity_type IN ('flash_anzan', 'element', 'memoriad')));
      CREATE TABLE public.fair_play_thresholds (kind text, key text, level text, reject_spq numeric, flag_spq numeric, max_correct integer,
        PRIMARY KEY (kind, key, level),
        CONSTRAINT fair_play_thresholds_kind_check CHECK (kind IN ('basics', 'element', 'memoriad', 'flash', 'typed_round', 'typed_basics', 'duel')));
      CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.my_centre() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT centre_id FROM public.profiles WHERE id = auth.uid() $$;
      CREATE FUNCTION public.global_leaderboard_enabled() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
      CREATE FUNCTION public.display_name_for(p_name text, p_code text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT COALESCE(p_name, p_code) $$;
      CREATE FUNCTION public.period_bounds(p text) RETURNS TABLE(d_from date, d_to date) LANGUAGE sql STABLE AS $$
        SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date - 6, (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
    `);
    await db.exec(RUSH_SQL);
    await db.query(
      `INSERT INTO public.profiles (id, role, level, full_name, centre_id) VALUES
        ($1, 'student', 'Level 2', 'Me', $6), ($2, 'student', 'Level 2', 'Peer', $6), ($3, 'student', 'Level 2', 'Cheat', $6),
        ($4, 'student', 'Level 2', 'Far', $7), ($5, 'student', 'Level 3', 'Older', $6)`,
      [ME, PEER, CHEAT, OTHER_CENTRE, OTHER_LEVEL, C1, C2],
    );
    await addRun(ME, 20);
    await addRun(ME, 26);
    await addRun(ME, 30, { status: 'review' });
    await addRun(ME, 50, { daysAgo: 20 });
    await addRun(PEER, 28);
    await addRun(CHEAT, 90, { status: 'voided' });
    await addRun(CHEAT, 99, { status: 'review' });
    await addRun(OTHER_CENTRE, 40);
    await addRun(OTHER_LEVEL, 35);
    await addRun(PEER, 60, { seconds: 120 });
    await addRun(PEER, 33, { variant: 'survival' });
  });
  after(async () => { await db?.close(); });

  it('applies twice and allows the rush type', async () => {
    await db.exec(RUSH_SQL);
    await db.query("INSERT INTO public.drill_sessions (student_id, activity_type) VALUES ($1, 'rush')", [ME]);
    const t = (await db.query("SELECT reject_spq, flag_spq FROM public.fair_play_thresholds WHERE kind = 'rush'")).rows;
    assert.equal(t.length, 1);
    assert.equal(Number(t[0].flag_spq), 0.6);
  });

  it('ranks this week at my level and centre, without voided runs or others\' runs under review', async () => {
    const rows = await board(ME);
    assert.deepEqual(rows.map((r) => [r.rank, r.display_name, r.best, r.is_me]), [
      [1, 'Me', 30, true],
      [2, 'Peer', 28, false],
    ]);
    assert.equal(rows[0].student_id, null, 'students never get ids');
  });

  it('shows the other student their own run under review, not mine', async () => {
    const rows = await board(CHEAT);
    assert.deepEqual(rows.map((r) => [r.display_name, r.best]), [['Cheat', 99], ['Peer', 28], ['Me', 26]]);
  });

  it('keeps durations, variants and centres apart; global = every level of my centre', async () => {
    assert.deepEqual((await board(ME, "120, 'classic', 'add_sub'")).map((r) => r.best), [60]);
    assert.deepEqual((await board(ME, "60, 'survival', 'add_sub'")).map((r) => r.best), [33]);
    const all = await board(ME, "60, 'classic', 'add_sub', 'week', NULL, 10, 'global'");
    assert.deepEqual(all.map((r) => r.display_name), ['Older', 'Me', 'Peer']);
    await assert.rejects(board(ME, "90, 'classic', 'add_sub'"), /Unknown Rush duration/);
    await assert.rejects(board(ME, "60, 'classic', 'cubes'"), /Unknown operation mix/);
  });

  it('my_rush_bests returns one best per setting, never voided', async () => {
    const rows = await as(CHEAT, async () => (await db.query('SELECT * FROM public.my_rush_bests()')).rows);
    assert.deepEqual(rows.map((r) => [r.variant, r.mix, r.seconds, r.best, r.runs]), [['classic', 'add_sub', 60, 99, 1]]);
    const mine = await as(ME, async () => (await db.query('SELECT * FROM public.my_rush_bests()')).rows);
    assert.equal(mine[0].best, 50, 'all-time best');
    assert.equal(mine[0].runs, 4);
  });

  it('is closed to anon', async () => {
    await db.exec('SET ROLE anon;');
    try {
      await assert.rejects(db.query('SELECT * FROM public.my_rush_bests()'), /permission denied/);
    } finally {
      await db.exec('RESET ROLE;');
    }
  });
});

/* ============================================================ abacus */

describe('virtual abacus value logic', () => {
  it('reads digits from beads: upper bead 5, lower beads 1 each', () => {
    assert.equal(rodDigit({ upper: 0, lower: 0 }), 0);
    assert.equal(rodDigit({ upper: 1, lower: 0 }), 5);
    assert.equal(rodDigit({ upper: 1, lower: 4 }), 9);
    for (let d = 0; d <= 9; d += 1) assert.equal(rodDigit(digitToRod(d)), d);
  });

  it('round-trips numbers on 5 to 13 rods and refuses what does not fit', () => {
    assert.equal(clampRods(3), ABACUS_MIN_RODS);
    assert.equal(clampRods(20), ABACUS_MAX_RODS);
    assert.equal(maxAbacusValue(13), 9_999_999_999_999);
    for (const n of [0, 7, 58, 1234, 99999, 4_070_605]) assert.equal(abacusValue(rodsForValue(n, 7)), n);
    assert.equal(abacusValue(rodsForValue(9_999_999_999_999, 13)), 9_999_999_999_999);
    assert.equal(rodsForValue(100000, 5), null);
    assert.equal(rodsForValue(-1, 7), null);
    assert.equal(rodsForValue(2.5, 7), null);
    assert.equal(emptyRods(9).length, 9);
  });

  it('taps beads like a finger on a real soroban', () => {
    let rods = emptyRods(5);
    rods = tapBead(rods, 4, 3); // push lower beads 1-3 up
    assert.equal(abacusValue(rods), 3);
    rods = tapBead(rods, 4, 2); // bead 2 counts: it and bead 3 drop
    assert.equal(abacusValue(rods), 1);
    rods = tapBead(rods, 4, 'upper');
    assert.equal(abacusValue(rods), 6);
    rods = tapBead(rods, 3, 4);
    assert.equal(abacusValue(rods), 46);
    rods = tapBead(rods, 4, 'upper');
    assert.equal(abacusValue(rods), 41);
    const before = rods;
    tapBead(before, 0, 1);
    assert.equal(abacusValue(before), 41, 'never mutates the input');
  });

  it('drags beads towards or away from the beam', () => {
    let rods = emptyRods(5);
    rods = dragBead(rods, 4, 2, true);
    assert.equal(abacusValue(rods), 2);
    rods = dragBead(rods, 4, 4, false);
    assert.equal(abacusValue(rods), 2, 'pulling a bead that is already away changes nothing');
    rods = dragBead(rods, 4, 1, false);
    assert.equal(abacusValue(rods), 0);
    rods = dragBead(rods, 4, 'upper', true);
    rods = dragBead(rods, 4, 'upper', true);
    assert.equal(abacusValue(rods), 5);
  });

  it('keyboard: set a rod, step with wrap, keep the value when resizing', () => {
    let rods = setRodDigit(emptyRods(5), 3, 7);
    assert.equal(abacusValue(rods), 70);
    rods = stepRod(rods, 3, 1);
    rods = stepRod(rods, 3, 1);
    rods = stepRod(rods, 3, 1);
    assert.equal(abacusValue(rods), 0, '9 -> 0 wraps without carrying');
    rods = stepRod(rods, 4, -1);
    assert.equal(abacusValue(rods), 9);
    const seven = rodsForValue(1234, 7);
    assert.equal(abacusValue(resizeRods(seven, 13)), 1234);
    assert.equal(resizeRods(seven, 13).length, 13);
    assert.equal(abacusValue(resizeRods(rodsForValue(123456, 7), 5)), 23456);
  });

  it('KA sums never go below zero and follow the level', () => {
    for (const level of ['KA-1', 'KA-2', 'KA-3']) {
      const spec = kaSumSpec(level);
      const rng = seededRng(level.charCodeAt(3));
      for (let k = 0; k < 300; k += 1) {
        const { rows, answer } = generateAbacusSum(level, rng);
        assert.ok(rows.length >= spec.rows[0] && rows.length <= spec.rows[1]);
        let total = 0;
        for (const n of rows) {
          total += n;
          assert.ok(total >= 0, `${level} ${rows}`);
          assert.ok(Math.abs(n) <= (spec.digits === 1 ? 9 : 99));
        }
        assert.equal(total, answer);
      }
    }
  });

  it('targets fit the frame', () => {
    const rng = seededRng(9);
    for (let k = 0; k < 200; k += 1) {
      const n = generateTargetNumber(9, 5, rng);
      assert.ok(n >= 0 && n <= 99999);
    }
    assert.ok(generateTargetNumber(1, 5, rng) <= 9);
  });

  it('Anzan fades the abacus over the chosen number of questions', () => {
    assert.deepEqual([0, 1, 2, 3, 4].map((i) => anzanOpacity(i, 4)), [1, 0.75, 0.5, 0.25, 0]);
    assert.equal(anzanOpacity(10, 4), 0);
    assert.equal(anzanOpacity(0, 0), 1);
  });
});
