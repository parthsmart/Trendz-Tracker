/**
 * National Competition practice: papers, marking, sheet layout (js/nationalPractice.js,
 * js/nationalSheet.js) and saving (migration 80 in PGlite).
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  NATIONAL_KEYS,
  NATIONAL_LEVELS,
  NATIONAL_SECONDS,
  NATIONAL_SET_COUNT,
  buildNationalPaper,
  formatNationalAnswer,
  getNationalPaper,
  markNationalAnswer,
  markNationalPaper,
  nationalKey,
  nationalLevelFor,
  parseNationalKey,
} from '../js/nationalPractice.js';
import { LIST_ROWS, paperHtml, sectionStarts, sheetLayout } from '../js/nationalSheet.js';
import { bestNationalBySet } from '../js/nationalPracticeData.js';
import { SIMPLE_ACTIVITY_KEYS } from '../js/simplePractice.js';
import { STUDENT_LEVELS } from '../shared/levels.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const eachPaper = (fn) => NATIONAL_LEVELS.forEach((l) => l.papers.forEach((p) => fn(l, p)));

describe('papers', () => {
  it('have the totals of the 2026 question breakup', () => {
    assert.deepEqual(
      Object.fromEntries(NATIONAL_LEVELS.map((l) => [l.code, l.total])),
      { ka1: 600, bud: 1100, l1: 1100, l2: 760, l3: 760, l4: 560, l5: 500, l6: 420 }
    );
  });

  it('give every student level a paper; Graduate and above use Level 6, KA-2 and KA-3 use Bud', () => {
    for (const level of STUDENT_LEVELS) assert.ok(nationalLevelFor(level), level);
    for (const level of ['Level 6', 'Graduate', 'Master', 'Grandmaster']) assert.equal(nationalLevelFor(level).code, 'l6');
    for (const level of ['KA-2', 'KA-3']) assert.equal(nationalLevelFor(level).code, 'bud');
    assert.equal(nationalLevelFor(null), null);
  });

  it('are the same every time, and different from set to set', () => {
    eachPaper((l, p) => {
      const one = JSON.stringify(buildNationalPaper(l.code, p.no, 1));
      assert.equal(one, JSON.stringify(buildNationalPaper(l.code, p.no, 1)));
      assert.notEqual(one, JSON.stringify(buildNationalPaper(l.code, p.no, 2)));
    });
    assert.throws(() => buildNationalPaper('l4', 1, 15));
    assert.throws(() => buildNationalPaper('l9', 1, 1));
  });

  it('have correct answers and never go below zero, in all sets', () => {
    eachPaper((l, p) => {
      for (let set = 1; set <= NATIONAL_SET_COUNT; set += 1) {
        const qs = buildNationalPaper(l.code, p.no, set);
        assert.equal(qs.length, p.total);
        for (const q of qs) {
          if (q.kind === 'sum') {
            let run = 0;
            for (const n of q.numbers) {
              run += n;
              assert.ok(run >= 0 && n !== 0);
            }
            assert.equal(run, q.answer);
          } else if (q.kind === 'div') {
            assert.equal(q.b * q.answer + q.remainder, q.a);
            assert.ok(q.remainder < q.b && q.answer >= 1);
            if (q.exact) assert.equal(q.remainder, 0);
          } else {
            assert.equal(q.kind === 'rev' ? q.product / q.a : q.a * q.b, q.answer);
          }
        }
      }
    });
  });

  it('keep the digits each section promises', () => {
    const p = getNationalPaper('l6', 3);
    const qs = buildNationalPaper('l6', 3, 5);
    for (const q of qs) {
      const [, a, b] = /^(\d)D ÷ (\d)D$/.exec(p.sections[q.section].label);
      assert.equal(String(q.a).length, Number(a));
      assert.equal(String(q.b).length, Number(b));
    }
  });
});

describe('marking', () => {
  const div = { kind: 'div', a: 35, b: 4, answer: 8, remainder: 3 };
  const dec = { kind: 'sum', numbers: [40, 50], places: 2, answer: 90 };

  it('needs quotient and remainder; an empty remainder means 0', () => {
    assert.equal(markNationalAnswer(div, '8', '3'), 'correct');
    assert.equal(markNationalAnswer(div, '8', ''), 'wrong');
    assert.equal(markNationalAnswer(div, '', '3'), 'wrong');
    assert.equal(markNationalAnswer({ ...div, a: 32, remainder: 0 }, '8', ''), 'correct');
    assert.equal(formatNationalAnswer(div), '8 R 3');
  });

  it('reads decimals exactly', () => {
    for (const ok of ['0.9', '.90', '0.900', '00.9']) assert.equal(markNationalAnswer(dec, ok), 'correct', ok);
    for (const bad of ['0.91', '0.901', '9', '.', '0.9.0']) assert.equal(markNationalAnswer(dec, bad), 'wrong', bad);
  });

  it('never counts a blank as wrong', () => {
    const qs = buildNationalPaper('l1', 2, 1);
    const answers = { 1: { a: String(qs[0].answer) }, 2: { a: '999' }, 3: { a: '  ' } };
    const r = markNationalPaper(qs, answers);
    assert.deepEqual([r.correct, r.wrong, r.blank, r.answered, r.accuracy], [1, 1, 398, 2, 50]);
    assert.equal(markNationalPaper(qs, {}).accuracy, null);
    assert.equal(markNationalPaper(qs, {}).wrong, 0);
  });
});

describe('paper on screen', () => {
  const WIDTHS = [375, 820, 1366];
  const heading = { level: 'Level 4', set: 1 };

  it('has every question exactly once on one page, at every screen width', () => {
    for (const width of WIDTHS) {
      eachPaper((l, p) => {
        const qs = buildNationalPaper(l.code, p.no, 1);
        const html = paperHtml(p, qs, { answers: {}, layout: sheetLayout(width), heading });
        const seen = [...html.matchAll(/data-no="(\d+)" data-part="a"/g)].map((m) => Number(m[1]));
        assert.deepEqual(seen.sort((a, b) => a - b), qs.map((q) => q.no));
        assert.ok(!/is-(correct|wrong|blank)|np-pen/.test(html), 'nothing is marked while the clock runs');
      });
    }
  });

  it('has whole rows: every section fills the columns of every layout', () => {
    for (const { perLine, groups } of WIDTHS.map(sheetLayout)) {
      eachPaper((l, p) => {
        for (const s of p.sections) assert.equal(s.count % (p.no === 1 ? perLine : LIST_ROWS), 0);
        assert.ok(groups * LIST_ROWS <= 40);
      });
    }
  });

  it('is marked with a red pen: ticks, the right answer next to a wrong one, nothing on a blank', () => {
    const paper = getNationalPaper('l4', 3);
    const qs = buildNationalPaper('l4', 3, 1);
    const answers = { 1: { a: String(qs[0].answer), r: String(qs[0].remainder) }, 2: { a: '9999' } };
    const result = markNationalPaper(qs, answers);
    const html = paperHtml(paper, qs, { answers, layout: sheetLayout(1366), heading, marks: result.marks, result, time: '4:00' });
    assert.equal(html.match(/✓/g).length, 1);
    assert.ok(html.includes(`✗ ${formatNationalAnswer(qs[1])}</span>`));
    assert.equal(html.match(/✗/g).length, 1);
    assert.match(html, /<b>198<\/b> left blank \(not counted as wrong\)/);
  });

  it('can jump to each kind of question', () => {
    assert.deepEqual(sectionStarts(getNationalPaper('l4', 3)), [{ label: '2D ÷ 1D', no: 1 }, { label: '3D ÷ 1D', no: 101 }]);
  });

  it('keeps the best score of each set', () => {
    const row = (correct, time_seconds, set_no = 1) => ({ activity_key: 'nat_l4_1', set_no, correct, time_seconds });
    const best = bestNationalBySet([row(10, 50), row(12, 90), row(12, 80), row(3, 5, 2), { activity_key: 'table_2', correct: 9 }]);
    assert.equal(best.get('nat_l4_1|1').time_seconds, 80);
    assert.equal(best.size, 2);
  });
});

describe('migration 80', () => {
  const STU = '44444444-4444-4444-8444-444444444444';
  const TEACH = '22222222-2222-4222-8222-222222222222';
  const OFF = '55555555-5555-4555-8555-555555555555';
  const SQL = read('supabase/migrations/80_national_practice.sql');
  let db;
  const log = (uid, key, set, correct, answered, skipped, time = 60) =>
    db.transaction(async (tx) => {
      await tx.query(`SELECT set_config('app.uid', $1, true)`, [uid]);
      await tx.exec('SET LOCAL ROLE authenticated');
      return (await tx.query('SELECT public.national_practice_log($1,$2,$3,$4,$5,$6) r', [key, set, correct, answered, skipped, time])).rows[0].r;
    });

  before(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth, public TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, active boolean);
      INSERT INTO public.profiles VALUES ('${STU}', 'student', true), ('${TEACH}', 'teacher', true), ('${OFF}', 'student', false);
      CREATE TABLE public.feature_flags (key text PRIMARY KEY, label text, group_name text, description text, state text, sort_order int);
      INSERT INTO public.feature_flags VALUES ('staff_practice', '', '', '', 'everyone', 1);
      CREATE FUNCTION public.feature_allowed(p text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT COALESCE((SELECT state = 'everyone' FROM public.feature_flags WHERE key = p), true) $$;
      CREATE FUNCTION public.is_practising_staff(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT role = 'teacher' FROM public.profiles WHERE id = p $$;
      CREATE TABLE public.simple_practice_results (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL,
        activity_key text NOT NULL, source text NOT NULL, correct integer NOT NULL, total integer NOT NULL, time_seconds integer,
        practiced_on date NOT NULL DEFAULT current_date, created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT simple_practice_activity_check CHECK (activity_key <> ''));
      INSERT INTO public.simple_practice_results (student_id, activity_key, source, correct, total) VALUES ('${STU}', 'table_2', 'online', 5, 6);
    `);
    await db.exec(SQL);
    await db.exec(SQL); // safe to run twice
  });

  it('starts as owner only and refuses others until it is switched on', async () => {
    await assert.rejects(log(STU, 'nat_l4_1', 1, 10, 20, 140), /switched off/);
    await db.exec(`UPDATE public.feature_flags SET state = 'everyone' WHERE key = 'national_practice'`);
    await db.exec(SQL);
    assert.equal((await db.query(`SELECT state FROM public.feature_flags WHERE key = 'national_practice'`)).rows[0].state, 'everyone');
  });

  it('knows the same paper sizes as the website', async () => {
    for (const key of NATIONAL_KEYS) {
      const { code, no } = parseNationalKey(key);
      assert.equal(nationalKey(code, no), key);
      assert.equal((await db.query('SELECT public.national_paper_size($1) n', [key])).rows[0].n, getNationalPaper(code, no).total, key);
      const r = await log(STU, key, 14, 1, 1, getNationalPaper(code, no).total - 1);
      assert.deepEqual([r.activity_key, r.set_no, r.correct, r.total, r.source], [key, 14, 1, 1, 'online']);
    }
  });

  it('saves for students and practising staff only', async () => {
    assert.equal((await log(TEACH, 'nat_l6_3', 2, 100, 110, 10)).skipped, 10);
    await assert.rejects(log(OFF, 'nat_l6_3', 2, 100, 110, 10), /Only active students/);
    await assert.rejects(log('', 'nat_l6_3', 2, 100, 110, 10), /Not allowed/);
  });

  it('refuses numbers that do not fit the paper', async () => {
    await assert.rejects(log(STU, 'nat_l6_3', 2, 100, 110, 11), /does not match/);
    await assert.rejects(log(STU, 'nat_l6_3', 2, 0, 0, 120), /does not match/);
    await assert.rejects(log(STU, 'nat_l6_3', 2, 111, 110, 10), /Correct must be/);
    await assert.rejects(log(STU, 'nat_l6_3', 15, 1, 110, 10), /Set must be/);
    await assert.rejects(log(STU, 'table_2', 1, 1, 110, 10), /Unknown/);
    await assert.rejects(log(STU, 'nat_l6_3', 2, 1, 110, 10, NATIONAL_SECONDS + 1), /Time must be/);
  });

  it('still accepts every Simple key, and no half-filled competition row', async () => {
    const insert = (key) => db.query(`INSERT INTO public.simple_practice_results (student_id, activity_key, source, correct, total) VALUES ('${STU}', $1, 'online', 1, 1)`, [key]);
    for (const key of SIMPLE_ACTIVITY_KEYS) await insert(key);
    await assert.rejects(insert('nat_l4_1'), /simple_practice_activity_check/);
    await assert.rejects(insert('other'), /simple_practice_activity_check/);
  });

  it('rolls back without losing scores', async () => {
    const count = async () => (await db.query('SELECT count(*)::int n FROM public.simple_practice_results')).rows[0].n;
    const n = await count();
    await db.exec(read('supabase/rollbacks/80_national_practice_rollback.sql'));
    assert.equal(await count(), n);
    await assert.rejects(log(STU, 'nat_l4_1', 1, 10, 20, 140), /does not exist/);
  });
});
