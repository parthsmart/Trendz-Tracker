/**
 * Skill training: classification, Leitner scheduler, drill picking/generation,
 * readiness maths, view markup, and the NN_skill_training.sql migration
 * (RLS / visibility, logging limits, drill XP) in PGlite.
 */
import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  GRADUATED_BOX, JMCWC_DURATION_SECONDS, JMCWC_SHEETS, MEMORIAD_EVENTS,
  buildDrillQueue, classifyQuestion, drillOutcomes, generateForSkill, heatColour, isDrillable,
  isMastered, jmcwcReadiness, memoriadReadiness, mulKey, nextReview, paceScore, pickDrillSkills,
  readinessLine, skillLabel, starterSkills, sumKey, summariseAttempts, targetMs, weeklyTrend,
} from '../shared/skills.js';
import { JMCWC_PAPERS } from '../api/_jmcwcBlueprints.js';
import { heatmapHtml, jmcwcGroupForLevel, readinessHtml, skillPanelHtml, skillReason, skillStatus } from '../js/skillsView.js';
import { fastestSeconds } from '../js/dashboardComponents.js';
import { toSkillRows, createAnswerClock } from '../js/skillData.js';
import { featureForPath } from '../shared/featureFlags.js';

const stat = (skill_key, attempts, accuracy, median_ms) => ({
  skill_key, attempts, correct: Math.round(attempts * accuracy), accuracy, median_ms, op: skill_key.split(':')[0],
});
function seeded(seed = 1) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

describe('classification', () => {
  it('names times-table facts small first and long multiplication by digits', () => {
    assert.equal(mulKey(8, 7), 'mul:1x1:7x8');
    assert.equal(classifyQuestion('7 × 8'), 'mul:1x1:7x8');
    assert.equal(classifyQuestion('8x7'), 'mul:1x1:7x8');
    assert.equal(classifyQuestion('345 × 27'), 'mul:3dx2d');
    assert.equal(classifyQuestion('27 * 345'), 'mul:3dx2d');
  });
  it('tells carries and borrows apart', () => {
    assert.equal(sumKey([47, 38]), 'add:2d:carry');
    assert.equal(sumKey([41, 23]), 'add:2d:simple');
    assert.equal(sumKey([52, -38]), 'sub:2d:borrow');
    assert.equal(sumKey([58, -23]), 'sub:2d:simple');
    assert.match(sumKey([12, 34, -5, 20]), /^addsub:2d:4r$/);
  });
  it('handles division, roots and JMCWC categories', () => {
    assert.equal(classifyQuestion('1234 ÷ 12'), 'div:4d/2d');
    assert.equal(classifyQuestion('√1764'), 'sqrt:4d');
    assert.equal(classifyQuestion('∛389017'), 'cbrt:6d');
    assert.equal(classifyQuestion('3/4 + 1/8', { source: 'jmcwc', category: 'fraction_add' }), 'jmcwc:fraction_add');
  });
  it('returns null for things it does not understand', () => {
    assert.equal(classifyQuestion(''), null);
    assert.equal(classifyQuestion('hello'), null);
    assert.equal(classifyQuestion(null), null);
  });
  it('gives every op a readable label', () => {
    assert.match(skillLabel('mul:1x1:7x8'), /7.*8/);
    assert.ok(skillLabel('div:4d/2d').length > 3);
  });
  it('turns page answers into safe rows', () => {
    const rows = toSkillRows([{ question: '7 × 8', correct: true, ms: 2300.4 }, { question: '??', correct: true }, { skill_key: 'BAD KEY', correct: true }]);
    assert.deepEqual(rows, [{ k: 'mul:1x1:7x8', c: true, ms: 2300 }]);
  });
  it('answer clock laps per question', () => {
    let t = 0;
    const c = createAnswerClock(() => t);
    c.start(); t = 1500; assert.equal(c.lap(), 1500);
    assert.equal(c.lap(), null);
    c.reset(); assert.equal(c.laps.length, 0);
  });
});

describe('stats', () => {
  it('median time uses correct answers only and weekly trend groups by op', () => {
    const now = new Date('2026-11-20T10:00:00Z').toISOString();
    const rows = [
      { skill_key: 'mul:1x1:7x8', correct: true, ms: 1000, created_at: now },
      { skill_key: 'mul:1x1:7x8', correct: true, ms: 3000, created_at: now },
      { skill_key: 'mul:1x1:7x8', correct: false, ms: 9000, created_at: now },
    ];
    const [s] = summariseAttempts(rows);
    assert.equal(s.attempts, 3);
    assert.equal(s.correct, 2);
    assert.equal(s.median_ms, 2000);
    const trend = weeklyTrend(rows);
    assert.equal(trend.length, 1);
    assert.equal(trend[0].op, 'mul');
  });
  it('colours: grey with few answers, green when mastered, red when weak', () => {
    const goal = targetMs('mul:1x1:7x8', 'Level 3');
    assert.equal(heatColour(stat('mul:1x1:7x8', 2, 1, 500), 'Level 3'), 'grey');
    assert.equal(heatColour(stat('mul:1x1:7x8', 10, 1, goal - 1), 'Level 3'), 'green');
    assert.equal(heatColour(stat('mul:1x1:7x8', 10, 0.3, goal * 4), 'Level 3'), 'red');
    assert.ok(isMastered(stat('mul:1x1:7x8', 10, 0.9, goal), 'Level 3'));
    assert.ok(!isMastered(stat('mul:1x1:7x8', 10, 0.9, goal + 1), 'Level 3'));
  });
  it('younger levels get more time', () => {
    assert.ok(targetMs('mul:1x1:7x8', 'KA-1') > targetMs('mul:1x1:7x8', 'Level 5'));
  });
});

describe('Leitner scheduler', () => {
  const today = '2026-11-28';
  it('moves up a box only when accurate and fast', () => {
    const fast = { skill_key: 'mul:1x1:7x8', correct: 10, total: 10, median_ms: 500 };
    const slow = { ...fast, median_ms: 60000 };
    assert.equal(nextReview({ box: 1 }, fast, today, 'Level 3').box, 2);
    assert.equal(nextReview({ box: 1 }, slow, today, 'Level 3').box, 1);
    assert.equal(nextReview({ box: 1 }, fast, today, 'Level 3').due_on, '2026-12-01');
  });
  it('needs 3 answers to move up', () => {
    assert.equal(nextReview({ box: 1 }, { skill_key: 'mul:1x1:7x8', correct: 2, total: 2, median_ms: 500 }, today, 'Level 3').box, 1);
  });
  it('drops to box 0 below 70% and graduates at the top box', () => {
    const bad = { skill_key: 'mul:1x1:7x8', correct: 3, total: 10, median_ms: 500 };
    const r = nextReview({ box: 3, reviews: 4 }, bad, today, 'Level 3');
    assert.equal(r.box, 0);
    assert.equal(r.due_on, '2026-11-29');
    assert.equal(r.reviews, 5);
    const g = nextReview({ box: GRADUATED_BOX - 1 }, { ...bad, correct: 10 }, today, 'Level 3');
    assert.equal(g.graduated, true);
  });
  it('a skill with no answers keeps its box', () => {
    assert.deepEqual(nextReview({ box: 2, due_on: '2026-11-30', reviews: 1 }, { total: 0 }, today, 'Level 3'),
      { box: 2, due_on: '2026-11-30', reviews: 1, graduated: false });
  });
  it('drill outcomes summarise per skill', () => {
    const o = drillOutcomes([
      { skill_key: 'a', correct: true, ms: 100 }, { skill_key: 'a', correct: false, ms: 900 }, { skill_key: 'b', correct: true, ms: 50 },
    ]);
    assert.deepEqual(o.find((x) => x.skill_key === 'a'), { skill_key: 'a', correct: 1, total: 2, median_ms: 100 });
  });
});

describe('drill picking and questions', () => {
  const today = '2026-11-28';
  it('focus first, then due reviews, then weakest, then starters', () => {
    const picked = pickDrillSkills({
      stats: [stat('mul:2dx1d', 10, 0.5, 20000), stat('mul:1x1:6x7', 10, 1, 300)],
      srs: [{ skill_key: 'add:2d:carry', box: 1, due_on: '2026-11-27' }, { skill_key: 'sub:2d:borrow', box: 2, due_on: '2026-12-05' }],
      today, level: 'Level 3', focus: 'div:4d/2d',
    });
    assert.deepEqual(picked.slice(0, 3), ['div:4d/2d', 'add:2d:carry', 'mul:2dx1d']);
    assert.ok(!picked.includes('sub:2d:borrow'), 'not-yet-due review is skipped');
    assert.ok(!picked.includes('mul:1x1:6x7'), 'mastered skill is skipped');
    assert.ok(picked.length <= 4);
  });
  it('new students get level starters', () => {
    assert.deepEqual(pickDrillSkills({ stats: [], srs: [], today, level: 'KA-2' }), starterSkills('KA-2'));
  });
  it('ignores focus keys it cannot drill', () => {
    assert.ok(!isDrillable('jmcwc:calendar'));
    assert.ok(!pickDrillSkills({ stats: [], srs: [], today, level: 'Level 1', focus: 'jmcwc:calendar' }).includes('jmcwc:calendar'));
  });
  it('every generated question classifies back to its skill and has the right answer', () => {
    const rng = seeded(7);
    const keys = ['mul:1x1:7x8', 'mul:3dx2d', 'mul:5dx5d', 'div:4d/2d', 'div:3d/1d', 'add:1d:carry', 'add:1d:simple', 'add:3d:carry',
      'sub:2d:borrow', 'sub:3d:simple', 'addsub:1d:4r', 'addsub:3d:5r', 'sqrt:4d', 'sqrt:6d', 'cbrt:6d',
      ...['KA-1', 'Level 1', 'Level 3', 'Level 6'].flatMap(starterSkills)];
    for (const k of keys) {
      for (let i = 0; i < 15; i += 1) {
        const q = generateForSkill(k, rng);
        assert.ok(q, `generates ${k}`);
        assert.equal(q.skill_key, k);
        const expr = q.text.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
        if (/^[√∛]/.test(expr)) {
          const v = Number(expr.slice(1));
          assert.equal(q.answer ** (expr[0] === '√' ? 2 : 3), v);
        } else {
          assert.equal(Function(`return (${expr})`)(), q.answer, `${k}: ${q.text}`);
        }
      }
    }
  });
  it('queue interleaves skills', () => {
    const q = buildDrillQueue(['mul:1x1:7x8', 'add:2d:carry'], 6, seeded(3));
    assert.equal(q.length, 6);
    assert.deepEqual(q.slice(0, 2).map((x) => x.skill_key), ['mul:1x1:7x8', 'add:2d:carry']);
  });
});

describe('exam readiness maths', () => {
  it('JMCWC sheet table matches the published blueprints', () => {
    for (const group of Object.keys(JMCWC_SHEETS)) {
      const sections = JMCWC_PAPERS[group].spec.sections;
      assert.deepEqual(JMCWC_SHEETS[group].map(([cat]) => cat), sections.map((s) => s.key), group);
      sections.forEach((s, i) => {
        assert.equal(JMCWC_SHEETS[group][i][1], s.questions.length, `${group} ${s.key} questions`);
        assert.equal(JMCWC_SHEETS[group][i][2], s.expectedTotal, `${group} ${s.key} marks`);
      });
    }
  });
  it('pace score = accuracy × min(1, budget / median)', () => {
    assert.equal(paceScore(stat('x', 4, 1, 1000), 1000), null);
    assert.equal(paceScore(stat('x', 10, 0.8, 2000), 1000).score, 0.4);
    assert.equal(paceScore(stat('x', 10, 0.8, 500), 1000).score, 0.8);
  });
  it('Memoriad: 8 of 10 right at official pace is 80%', () => {
    const ev = MEMORIAD_EVENTS.find((e) => e.key === 'mul5');
    const r = memoriadReadiness([stat(ev.skill, 10, 0.8, (ev.seconds * 1000) / ev.tasks)]);
    assert.equal(r.percent, 80);
    assert.equal(r.covered, 1);
    assert.equal(readinessLine(r, 'Memoriad'), "You're at 80% of Memoriad medal pace");
    assert.equal(r.holding_back[0].drill, 'mul:5dx5d');
  });
  it('JMCWC: marks-weighted, sheet budget from its share of 7200 s, worst sheets hold back', () => {
    const sheets = JMCWC_SHEETS.junior1;
    const total = sheets.reduce((a, s) => a + s[2], 0);
    const [, q, marks] = sheets.find((s) => s[0] === 'addition');
    const budget = (JMCWC_DURATION_SECONDS * 1000 * marks / total) / q;
    const r = jmcwcReadiness([
      stat('jmcwc:addition', 20, 1, budget),
      stat('jmcwc:fraction_sub', 20, 0.5, 1),
      stat('jmcwc:calendar', 20, 0.9, 1),
    ], 'junior1');
    const m = (c) => sheets.find((s) => s[0] === c)[2];
    const expected = (1 * m('addition') + 0.5 * m('fraction_sub') + 0.9 * m('calendar')) / (m('addition') + m('fraction_sub') + m('calendar'));
    assert.equal(r.percent, Math.round(expected * 100));
    assert.equal(r.holding_back[0].key, 'fraction_sub');
    assert.ok(!r.holding_back.some((p) => p.key === 'addition'));
  });
  it('JMCWC falls back to generic skills', () => {
    const r = jmcwcReadiness([stat('mul:3dx2d', 10, 1, 1)], 'senior');
    assert.equal(r.covered, 1);
    assert.equal(r.parts[0].key, 'multiplication');
  });
  it('no data means no number', () => {
    const r = jmcwcReadiness([], 'junior1');
    assert.equal(r.percent, null);
    assert.match(readinessLine(r, 'JMCWC'), /Practise/);
  });
});

describe('skill panel markup', () => {
  const data = { skills: [stat('mul:1x1:7x8', 10, 1, 400), stat('mul:3dx2d', 10, 0.4, 90000), stat('<b>', 1, 1, 1)], trend: [] };
  it('blocks carry the feature switch keys', () => {
    const html = skillPanelHtml(data, { level: 'Level 3', canDrill: true });
    assert.match(html, /data-feature="exam_readiness"/);
    assert.match(html, /data-feature="skill_heatmap"/);
  });
  it('heatmap shows the fact grid and escapes keys', () => {
    const html = heatmapHtml(data, { level: 'Level 3' });
    assert.match(html, /skp-grid/);
    assert.match(html, /skp-green/);
    assert.match(html, /skp-red/);
    assert.doesNotMatch(html, /<b><\/b>/);
  });
  it('says the result of each skill in words, with what is missing', () => {
    const L = 'Level 3';
    assert.equal(skillStatus(stat('mul:3dx2d', 10, 1, 5000), L), 'strong');
    assert.equal(skillStatus(stat('mul:3dx2d', 10, 0.4, 5000), L), 'practise');
    assert.equal(skillStatus(stat('mul:3dx2d', 10, 0.85, 5000), L), 'nearly');
    assert.equal(skillStatus(stat('mul:3dx2d', 4, 1, 5000), L), 'few');
    assert.equal(skillStatus(undefined, L), 'few');
    assert.equal(skillReason(stat('mul:3dx2d', 10, 0.8, 12000), L), '80% correct. Goal: 90%. Takes 12 sec for one question. Goal: 9 sec.');
  });
  it('counts strong skills and puts the weakest first', () => {
    const skills = [stat('div:4d/2d', 10, 1, 2000), stat('mul:3dx2d', 10, 0.85, 2000), stat('sqrt:4d', 10, 0.3, 2000), stat('add:2d:carry', 2, 1, 900)];
    const html = heatmapHtml({ skills }, { level: 'Level 3', canDrill: true });
    assert.match(html, /1 of 3 skills are strong/);
    assert.ok(html.indexOf('focus=sqrt') < html.indexOf('focus=mul'));
    assert.doesNotMatch(heatmapHtml({ skills }, { level: 'Level 3' }), /focus=/);
    assert.match(heatmapHtml({ skills: skills.slice(0, 1) }, { level: 'Level 3' }), /The 1 skill practised so far is strong/);
  });
  it('score sheet marks a fastest time only when times differ', () => {
    assert.equal(fastestSeconds([50, null, 45, 0]), 45);
    assert.equal(fastestSeconds([50, 50]), null);
    assert.equal(fastestSeconds([50, null]), null);
    assert.equal(fastestSeconds([]), null);
  });
  it('holding-back links go to the drill only when allowed', () => {
    const mem = { skills: [stat('mul:5dx5d', 10, 0.5, 30000)] };
    assert.match(readinessHtml(mem, { canDrill: true }), /skills\.html\?focus=mul%3A5dx5d/);
    assert.doesNotMatch(readinessHtml(mem, { canDrill: false }), /focus=/);
  });
  it('maps levels to JMCWC groups', () => {
    assert.equal(jmcwcGroupForLevel('KA-2'), 'junior1');
    assert.equal(jmcwcGroupForLevel('Level 4'), 'junior2');
    assert.equal(jmcwcGroupForLevel('Level 7'), 'senior');
  });
  it('drill page is behind weak_spot_drills', () => {
    assert.equal(featureForPath('/pages/skills.html'), 'weak_spot_drills');
  });
});

// ---------------------------------------------------------------------------
// Migration in PGlite
// ---------------------------------------------------------------------------

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => /^\d+_skill_training\.sql$/.test(f));
const SQL = fs.readFileSync(path.join(ROOT, 'supabase/migrations', MIGRATION), 'utf8');

const CENTRE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CENTRE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STU = '11111111-1111-4111-8111-111111111111';
const STU2 = '22222222-2222-4222-8222-222222222222';
const TEACHER = '33333333-3333-4333-8333-333333333333';
const HEAD_A = '44444444-4444-4444-8444-444444444444';
const HEAD_B = '55555555-5555-4555-8555-555555555555';
const OUTSIDER = '66666666-6666-4666-8666-666666666666';

async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, level text, centre_id uuid, head_of uuid);
    CREATE TABLE public.flags (key text PRIMARY KEY, mode text NOT NULL);
    CREATE TABLE public.student_xp_events (
      id bigserial PRIMARY KEY, student_id uuid NOT NULL, source text NOT NULL CHECK (source IN ('result', 'activity', 'jmcwc', 'duel')),
      source_id text NOT NULL, activity_key text, label text, correct int, total int, xp int NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (source, source_id));
    CREATE FUNCTION public.today_ist() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
    CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION public.feature_allowed(k text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT COALESCE((SELECT mode = 'everyone' FROM public.flags WHERE key = k), false) $$;
    CREATE FUNCTION public.xp_can_view(s uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT s = auth.uid() OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'teacher') $$;
    CREATE FUNCTION public.is_centre_admin(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND head_of = c) $$;
    CREATE FUNCTION public.xp_award(p_student uuid, p_source text, p_source_id text, p_key text, p_label text,
      p_correct integer, p_total integer, p_time numeric, p_day date, p_long boolean, p_pb_score numeric, p_score_label text, p_at timestamptz)
      RETURNS void LANGUAGE sql AS $$
      INSERT INTO public.student_xp_events (student_id, source, source_id, activity_key, label, correct, total, xp)
      VALUES (p_student, p_source, p_source_id, p_key, p_label, p_correct, p_total, 10 + p_correct)
      ON CONFLICT (source, source_id) DO NOTHING $$;
    INSERT INTO public.profiles (id, role, level, centre_id, head_of) VALUES
      ('${STU}', 'student', 'Level 3', '${CENTRE_A}', NULL),
      ('${STU2}', 'student', 'Level 1', '${CENTRE_B}', NULL),
      ('${TEACHER}', 'teacher', NULL, '${CENTRE_A}', NULL),
      ('${HEAD_A}', 'centre_head', NULL, '${CENTRE_A}', '${CENTRE_A}'),
      ('${HEAD_B}', 'centre_head', NULL, '${CENTRE_B}', '${CENTRE_B}'),
      ('${OUTSIDER}', 'parent', NULL, NULL, NULL);
    INSERT INTO public.flags VALUES ('skill_heatmap', 'everyone'), ('weak_spot_drills', 'everyone'), ('exam_readiness', 'off');
  `);
  await db.exec(SQL);
  return db;
}

async function as(db, uid, fn) {
  await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
  try { return await fn(); } finally { await db.exec("RESET ROLE; SET app.uid = '';"); }
}
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const items = (arr) => JSON.stringify(arr);

describe('skill training migration', () => {
  let db;
  before(async () => {
    db = await makeDb();
    await as(db, STU, () => db.query('SELECT public.skill_log($1, $2::jsonb)', ['basics', items([
      { k: 'mul:1x1:7x8', c: true, ms: 1200 }, { k: 'mul:1x1:7x8', c: true, ms: 1800 }, { k: 'mul:1x1:7x8', c: false, ms: 5000 },
    ])]));
    await as(db, STU2, () => db.query('SELECT public.skill_log($1, $2::jsonb)', ['simple', items([{ k: 'add:1d:carry', c: true, ms: 900 }])]));
  });

  it('applies twice', async () => {
    await db.exec(SQL);
    assert.equal(Number((await one(db, 'SELECT count(*) c FROM public.skill_attempts')).c), 4);
  });

  it('logs only good rows, only for students, and stores times safely', async () => {
    const n = await as(db, STU, () => one(db, 'SELECT public.skill_log($1, $2::jsonb) n', ['memoriad', items([
      { k: 'div:4d/2d', c: true, ms: 'abc' }, { k: 'DROP TABLE', c: true }, { k: 'sqrt:4d', c: 'yes' }, { k: 'sqrt:4d', c: false, ms: 99999999 },
    ])]));
    assert.equal(n.n, 2);
    const rows = (await db.query("SELECT skill_key, ms FROM public.skill_attempts WHERE source = 'memoriad' ORDER BY id")).rows;
    assert.deepEqual(rows, [{ skill_key: 'div:4d/2d', ms: null }, { skill_key: 'sqrt:4d', ms: null }]);
    assert.equal((await as(db, TEACHER, () => one(db, 'SELECT public.skill_log($1, $2::jsonb) n', ['basics', items([{ k: 'add:1d:carry', c: true }])]))).n, 0);
    await assert.rejects(as(db, STU, () => db.query('SELECT public.skill_log($1, $2::jsonb)', ['hacker', '[]'])), /Invalid/);
  });

  it('nobody writes the tables directly', async () => {
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.skill_attempts (student_id, skill_key, correct, source) VALUES ('${STU}', 'a', true, 'basics')`)), /permission/);
    await assert.rejects(as(db, STU, () => db.query(`INSERT INTO public.skill_srs (student_id, skill_key, due_on) VALUES ('${STU}', 'a', now())`)), /permission/);
  });

  it('caps a day at 3000 answers', async () => {
    await db.query(`INSERT INTO public.skill_attempts (student_id, skill_key, correct, source)
      SELECT '${STU2}', 'add:1d:carry', true, 'simple' FROM generate_series(1, 2997)`);
    const n = await as(db, STU2, () => one(db, 'SELECT public.skill_log($1, $2::jsonb) n', ['simple', items(Array.from({ length: 5 }, () => ({ k: 'add:1d:carry', c: true })))]));
    assert.equal(n.n, 2);
    await db.query(`DELETE FROM public.skill_attempts WHERE student_id = '${STU2}' AND ms IS NULL`);
  });

  it('students see only themselves; teacher and own centre head see the student; others do not', async () => {
    const seen = async (uid) => (await as(db, uid, () => db.query('SELECT DISTINCT student_id FROM public.skill_attempts ORDER BY 1'))).rows.map((r) => r.student_id);
    assert.deepEqual(await seen(STU), [STU]);
    assert.deepEqual(await seen(STU2), [STU2]);
    assert.deepEqual(await seen(TEACHER), [STU, STU2]);
    assert.deepEqual(await seen(HEAD_A), [STU]);
    assert.deepEqual(await seen(HEAD_B), [STU2]);
    assert.deepEqual(await seen(OUTSIDER), []);
  });

  it('skill_stats: median of correct answers, and access checks', async () => {
    const s = (await as(db, STU, () => one(db, 'SELECT public.skill_stats() s'))).s;
    assert.equal(s.student_id, STU);
    assert.equal(s.level, 'Level 3');
    const fact = s.skills.find((x) => x.skill_key === 'mul:1x1:7x8');
    assert.equal(fact.attempts, 3);
    assert.equal(fact.correct, 2);
    assert.equal(fact.median_ms, 1500);
    assert.ok(s.trend.some((t) => t.op === 'mul'));
    assert.ok((await as(db, HEAD_A, () => one(db, 'SELECT public.skill_stats($1) s', [STU]))).s);
    await assert.rejects(as(db, HEAD_B, () => db.query('SELECT public.skill_stats($1)', [STU])), /Access denied/);
    await assert.rejects(as(db, STU2, () => db.query('SELECT public.skill_stats($1)', [STU])), /Access denied/);
    await assert.rejects(as(db, OUTSIDER, () => db.query('SELECT public.skill_stats($1)', [STU])), /Access denied/);
    await db.exec('SET ROLE anon');
    try { await assert.rejects(db.query('SELECT public.skill_stats(NULL)'), /permission/); } finally { await db.exec('RESET ROLE'); }
  });

  it('skill_stats is off when all three switches are off', async () => {
    await db.query("UPDATE public.flags SET mode = 'off'");
    await assert.rejects(as(db, STU, () => db.query('SELECT public.skill_stats()')), /switched off/);
    await db.query("UPDATE public.flags SET mode = 'everyone' WHERE key IN ('skill_heatmap', 'weak_spot_drills')");
  });

  it('drill finish saves boxes, awards XP once a day, and rejects bad input', async () => {
    const today = (await one(db, 'SELECT public.today_ist()::text d')).d;
    const boxes = items([
      { k: 'mul:1x1:7x8', box: 1, due_on: today },
      { k: 'add:2d:carry', box: 4, due_on: today },
      { k: 'sqrt:4d', box: 2, due_on: '2099-01-01' },
      { k: 'sub:2d:borrow', box: 9, due_on: today },
    ]);
    const r1 = (await as(db, STU, () => one(db, 'SELECT public.skill_drill_finish($1::jsonb, 8, 10, 180) r', [boxes]))).r;
    assert.deepEqual(r1, { boxes: 2, xp: 18 });
    const srs = (await db.query(`SELECT skill_key, box, reviews, graduated_at IS NOT NULL g FROM public.skill_srs WHERE student_id = '${STU}' ORDER BY 1`)).rows;
    assert.deepEqual(srs, [{ skill_key: 'add:2d:carry', box: 4, reviews: 1, g: true }, { skill_key: 'mul:1x1:7x8', box: 1, reviews: 1, g: false }]);
    const r2 = (await as(db, STU, () => one(db, 'SELECT public.skill_drill_finish($1::jsonb, 10, 10, 120) r', [items([{ k: 'mul:1x1:7x8', box: 2, due_on: today }])]))).r;
    assert.deepEqual(r2, { boxes: 1, xp: 0 }, 'second drill the same day: boxes move, no new XP');
    assert.equal((await one(db, `SELECT reviews FROM public.skill_srs WHERE student_id = '${STU}' AND skill_key = 'mul:1x1:7x8'`)).reviews, 2);
    assert.equal(Number((await one(db, "SELECT count(*) c FROM public.student_xp_events WHERE source = 'skill'")).c), 1);
    await assert.rejects(as(db, TEACHER, () => db.query("SELECT public.skill_drill_finish('[]'::jsonb, 1, 1, 10)")), /Only students/);
    await assert.rejects(as(db, STU, () => db.query("SELECT public.skill_drill_finish('{}'::jsonb, 1, 1, 10)")), /Invalid/);
    // Other students' boxes stay private.
    assert.equal((await as(db, STU2, () => db.query('SELECT * FROM public.skill_srs'))).rows.length, 0);
    assert.equal((await as(db, HEAD_A, () => db.query('SELECT * FROM public.skill_srs'))).rows.length, 2);
  });

  it('drill finish respects the weak_spot_drills switch', async () => {
    await db.query("UPDATE public.flags SET mode = 'off' WHERE key = 'weak_spot_drills'");
    await assert.rejects(as(db, STU, () => db.query("SELECT public.skill_drill_finish('[]'::jsonb, 1, 1, 10)")), /switched off/);
    await db.query("UPDATE public.flags SET mode = 'everyone' WHERE key = 'weak_spot_drills'");
  });
});
