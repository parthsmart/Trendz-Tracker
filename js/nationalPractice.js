/**
 * Trendz Tracker - National Competition practice, the papers (js/nationalPractice.js)
 *
 * Follows the institute's "Ques Breakup to National Competition 2026":
 * - Every level has its own three papers. Paper 1 is plus and minus, Paper 2 is
 *   multiplication, Paper 3 is reverse dodging (8 x _ = 56) and / or division.
 * - KA-2 and KA-3 use the Bud paper. Graduate, Master and Grandmaster use the Level 6 paper.
 * - Each paper has sets 1 to 14. A set is made from its number, so Set 3 has the same
 *   questions for everybody, every time (like the printed sheets).
 * - Number sizes and the share of minus rows copy the institute's practice sheets.
 *
 * Marking: only answered questions are marked. A blank is "left blank", never wrong.
 *
 * Pure functions, no DOM. The page is js/nationalPracticePage.js. The database function
 * national_practice_log (migration 80) knows the same paper keys and question counts.
 */
import { generateSimpleQuestion } from './flashSimple.js';

export const NATIONAL_SET_COUNT = 14;

/** Questions on one page of a paper. Every count in the breakup is a multiple of 20. */
export const NATIONAL_PAGE_SIZE = 40;

const TYPES = {
  // Plus and minus. minus = chance that a row after the first is a minus row.
  '1d3r_easy': { label: '1D 3R', kind: 'sum', easy: true, rows: 3 },
  '1d4r_easy': { label: '1D 4R', kind: 'sum', easy: true, rows: 4 },
  '1d4r': { label: '1D 4R', kind: 'sum', min: 1, max: 9, rows: 4, minus: 0.34 },
  '2d2r': { label: '2D 2R', kind: 'sum', min: 10, max: 99, rows: 2, minus: 0.27 },
  '2d3r': { label: '2D 3R', kind: 'sum', min: 10, max: 99, rows: 3, minus: 0.35 },
  '2d4r': { label: '2D 4R', kind: 'sum', min: 10, max: 99, rows: 4, minus: 0.34 },
  '3d2r': { label: '3D 2R', kind: 'sum', min: 100, max: 999, rows: 2, minus: 0.28 },
  '3d3r': { label: '3D 3R', kind: 'sum', min: 100, max: 999, rows: 3, minus: 0.32 },
  '4d2r': { label: '4D 2R', kind: 'sum', min: 1000, max: 9999, rows: 2, minus: 0.3 },
  dec0: { label: 'Decimal 0.23', kind: 'sum', min: 10, max: 99, rows: 4, minus: 0.35, places: 2 },
  dec1: { label: 'Decimal 1.23', kind: 'sum', min: 101, max: 999, rows: 3, minus: 0.32, places: 2 },
  // Multiplication
  md25: { label: 'Mix dodging', kind: 'mul', a: [2, 5], b: [2, 9] },
  md29: { label: 'Mix dodging', kind: 'mul', a: [2, 9], b: [2, 9] },
  '2dx1d': { label: '2D × 1D', kind: 'mul', a: [10, 99], b: [2, 9] },
  '3dx1d': { label: '3D × 1D', kind: 'mul', a: [100, 999], b: [2, 9] },
  '4dx1d': { label: '4D × 1D', kind: 'mul', a: [1000, 9999], b: [2, 9] },
  '2dx2d': { label: '2D × 2D', kind: 'mul', a: [10, 99], b: [10, 99] },
  // Reverse dodging: a x _ = product
  rev25: { label: 'Reverse dodging', kind: 'rev', a: [2, 5], b: [2, 9] },
  rev29: { label: 'Reverse dodging', kind: 'rev', a: [2, 9], b: [2, 9] },
  // Division. exact = never a remainder (as in the Level 6 sheets).
  '2d/1d': { label: '2D ÷ 1D', kind: 'div', a: [10, 99], b: [2, 9] },
  '3d/1d': { label: '3D ÷ 1D', kind: 'div', a: [100, 999], b: [2, 9] },
  '4d/1d': { label: '4D ÷ 1D', kind: 'div', a: [1000, 9999], b: [2, 9] },
  '4d/1d_exact': { label: '4D ÷ 1D', kind: 'div', a: [1000, 9999], b: [2, 9], exact: true },
  '3d/2d_exact': { label: '3D ÷ 2D', kind: 'div', a: [100, 999], b: [11, 99], exact: true },
  '4d/2d_exact': { label: '4D ÷ 2D', kind: 'div', a: [1000, 9999], b: [11, 99], exact: true },
};

const TITLES = { 1: '+ / −', 2: 'Multiplication', rev: 'Reverse dodging', div: 'Division' };

function paper(no, sections) {
  const kind = TYPES[sections[0][0]].kind;
  return Object.freeze({
    no,
    title: no === 3 ? TITLES[kind] : TITLES[no],
    sections: Object.freeze(sections.map(([type, count]) => Object.freeze({ type, count, label: TYPES[type].label }))),
    total: sections.reduce((n, s) => n + s[1], 0),
  });
}

function level(code, label, one, two, three) {
  const papers = Object.freeze([paper(1, one), paper(2, two), paper(3, three)]);
  return Object.freeze({ code, label, papers, total: papers.reduce((n, p) => n + p.total, 0) });
}

/** The breakup, one entry per competition level. */
export const NATIONAL_LEVELS = Object.freeze([
  level('ka1', 'KA-1', [['1d3r_easy', 200]], [['md25', 200]], [['rev25', 200]]),
  level('bud', 'Bud', [['1d4r_easy', 300]], [['md29', 400]], [['rev29', 400]]),
  level('l1', 'Level 1', [['1d4r', 300]], [['md29', 400]], [['rev29', 400]]),
  level('l2', 'Level 2', [['1d4r', 40], ['2d2r', 80], ['2d3r', 40]], [['md29', 200]], [['rev29', 400]]),
  level(
    'l3',
    'Level 3',
    [['1d4r', 40], ['2d2r', 40], ['2d3r', 20], ['2d4r', 20], ['3d2r', 40]],
    [['md29', 40], ['2dx1d', 80], ['3dx1d', 80]],
    [['rev29', 400]]
  ),
  level(
    'l4',
    'Level 4',
    [['1d4r', 20], ['2d2r', 40], ['2d3r', 20], ['2d4r', 20], ['3d2r', 20], ['3d3r', 20], ['4d2r', 20]],
    [['md29', 40], ['2dx1d', 80], ['3dx1d', 80]],
    [['2d/1d', 100], ['3d/1d', 100]]
  ),
  level(
    'l5',
    'Level 5',
    [['1d4r', 20], ['2d2r', 20], ['2d3r', 20], ['2d4r', 20], ['3d2r', 20], ['4d2r', 20], ['dec0', 20], ['dec1', 20]],
    [['2dx1d', 20], ['3dx1d', 40], ['4dx1d', 40], ['2dx2d', 40]],
    [['2d/1d', 80], ['3d/1d', 60], ['4d/1d', 60]]
  ),
  level(
    'l6',
    'Level 6',
    [['1d4r', 20], ['2d2r', 20], ['2d3r', 20], ['2d4r', 20], ['3d2r', 20], ['4d2r', 20], ['dec0', 20], ['dec1', 20]],
    [['2dx1d', 20], ['3dx1d', 40], ['4dx1d', 40], ['2dx2d', 40]],
    [['2d/1d', 40], ['3d/1d', 20], ['4d/1d_exact', 20], ['3d/2d_exact', 20], ['4d/2d_exact', 20]]
  ),
]);

const STUDENT_LEVEL_TO_CODE = Object.freeze({
  'KA-1': 'ka1',
  'KA-2': 'bud',
  'KA-3': 'bud',
  'Level 1': 'l1',
  'Level 2': 'l2',
  'Level 3': 'l3',
  'Level 4': 'l4',
  'Level 5': 'l5',
  'Level 6': 'l6',
  Graduate: 'l6',
  Master: 'l6',
  Grandmaster: 'l6',
});

export function getNationalLevel(code) {
  return NATIONAL_LEVELS.find((l) => l.code === code) || null;
}

/** The competition level for a student level, or null when the student has no level yet. */
export function nationalLevelFor(studentLevel) {
  return getNationalLevel(STUDENT_LEVEL_TO_CODE[studentLevel]);
}

export function getNationalPaper(code, no) {
  return getNationalLevel(code)?.papers.find((p) => p.no === Number(no)) || null;
}

/** Key saved with a score, e.g. "nat_l4_2". */
export function nationalKey(code, no) {
  return `nat_${code}_${no}`;
}

export const NATIONAL_KEYS = Object.freeze(NATIONAL_LEVELS.flatMap((l) => l.papers.map((p) => nationalKey(l.code, p.no))));

export function parseNationalKey(key) {
  const m = /^nat_([a-z0-9]+)_([123])$/.exec(String(key || ''));
  return m && getNationalPaper(m[1], m[2]) ? { code: m[1], no: Number(m[2]) } : null;
}

/* -------------------------------------------------------------- questions */

/** Repeatable random numbers (mulberry32) from a text seed. */
export function seededRandom(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function int(random, lo, hi) {
  return lo + Math.floor(random() * (hi - lo + 1));
}

/** Rows are whole numbers; decimals are kept in hundredths so sums stay exact. */
function makeSum(t, random) {
  if (t.easy) {
    const numbers = generateSimpleQuestion(1, t.rows, { random });
    return { kind: 'sum', numbers, places: 0, answer: numbers.reduce((a, n) => a + n, 0) };
  }
  const numbers = [int(random, t.min, t.max)];
  let run = numbers[0];
  while (numbers.length < t.rows) {
    const minus = random() < t.minus && run >= t.min;
    const n = minus ? -int(random, t.min, Math.min(t.max, run)) : int(random, t.min, t.max);
    numbers.push(n);
    run += n;
  }
  return { kind: 'sum', numbers, places: t.places || 0, answer: run };
}

function makeQuestion(t, random) {
  if (t.kind === 'sum') return makeSum(t, random);
  let b = int(random, ...t.b);
  if (t.kind === 'div') {
    const [lo, hi] = t.a;
    if (!t.exact) {
      const a = int(random, lo, hi);
      return { kind: 'div', a, b, answer: Math.floor(a / b), remainder: a % b, exact: false };
    }
    const q = int(random, Math.max(2, Math.ceil(lo / b)), Math.floor(hi / b));
    return { kind: 'div', a: b * q, b, answer: q, remainder: 0, exact: true };
  }
  const a = int(random, ...t.a);
  if (t.kind === 'rev') return { kind: 'rev', a, product: a * b, answer: b };
  return { kind: 'mul', a, b, answer: a * b };
}

function sameQuestion(x, y) {
  if (x.kind === 'sum') return x.numbers.join() === y.numbers.join();
  return x.a === y.a && (x.kind === 'rev' ? x.answer === y.answer : x.b === y.b);
}

/** Every question of one paper: `{ no: 1.., section, kind, ..., answer }`. Same input, same paper. */
export function buildNationalPaper(code, no, setNo) {
  const p = getNationalPaper(code, no);
  if (!p) throw new Error(`Unknown National Competition paper: ${code} ${no}`);
  const set = Number(setNo);
  if (!Number.isInteger(set) || set < 1 || set > NATIONAL_SET_COUNT) throw new Error(`Unknown set: ${setNo}`);
  const random = seededRandom(`trendz-national-${code}-${no}-${set}`);
  const questions = [];
  p.sections.forEach((section, index) => {
    const t = TYPES[section.type];
    for (let i = 0; i < section.count; i += 1) {
      let q = null;
      // No repeats close together: small tables have only 32 or 64 different questions.
      for (let attempt = 0; attempt < 30; attempt += 1) {
        q = makeQuestion(t, random);
        const near = questions.slice(-12).filter((x) => x.kind === q.kind);
        if (!near.some((x) => sameQuestion(x, q))) break;
      }
      questions.push({ no: questions.length + 1, section: index, ...q });
    }
  });
  return questions;
}

/** A row of a sum as printed on the sheet: 0.23, -4, 1.05. */
export function formatNationalNumber(n, places = 0) {
  return places ? (n / 10 ** places).toFixed(places) : String(n);
}

/** "4 + 5 − 3", "27 × 6", "8 × _ = 56" or "35 ÷ 4", for the formula bar. */
export function formatNationalQuestion(q) {
  if (q.kind === 'mul') return `${q.a} × ${q.b}`;
  if (q.kind === 'rev') return `${q.a} × _ = ${q.product}`;
  if (q.kind === 'div') return `${q.a} ÷ ${q.b}`;
  return q.numbers
    .map((n, i) => {
      const text = formatNationalNumber(Math.abs(n), q.places);
      return i === 0 ? text : `${n < 0 ? '−' : '+'} ${text}`;
    })
    .join(' ');
}

export function formatNationalAnswer(q) {
  if (q.kind === 'div') return q.remainder ? `${q.answer} R ${q.remainder}` : String(q.answer);
  return q.kind === 'sum' ? formatNationalNumber(q.answer, q.places) : String(q.answer);
}

/* --------------------------------------------------------------- marking */

/** Whole number in units of 10^-places, or null when the text is not such a number. */
function parseUnits(raw, places) {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(String(raw).trim());
  if (!m || (!m[1] && !m[2])) return null;
  const extra = (m[2] || '').slice(places);
  if (/[1-9]/.test(extra)) return null;
  return Number(m[1] || 0) * 10 ** places + Number((m[2] || '').slice(0, places).padEnd(places, '0') || 0);
}

/**
 * 'blank' | 'correct' | 'wrong'. `given` is the typed text and `rem` the typed remainder
 * (division only; an empty remainder means 0).
 */
export function markNationalAnswer(q, given, rem = '') {
  const text = String(given ?? '').trim();
  const remText = String(rem ?? '').trim();
  if (!text && !remText) return 'blank';
  if (parseUnits(text, q.places || 0) !== q.answer) return 'wrong';
  if (q.kind === 'div' && parseUnits(remText || '0', 0) !== q.remainder) return 'wrong';
  return 'correct';
}

/**
 * Marks a paper. `answers` is { [question no]: { a: '12', r: '3' } }.
 * accuracy is out of the answered questions, so blanks never lower it.
 */
export function markNationalPaper(questions, answers = {}) {
  const marks = {};
  const count = { correct: 0, wrong: 0, blank: 0 };
  const sections = [];
  for (const q of questions) {
    const given = answers[q.no] || {};
    const mark = markNationalAnswer(q, given.a, given.r);
    marks[q.no] = mark;
    count[mark] += 1;
    sections[q.section] ??= { correct: 0, wrong: 0, blank: 0, total: 0 };
    sections[q.section][mark] += 1;
    sections[q.section].total += 1;
  }
  const answered = count.correct + count.wrong;
  return {
    ...count,
    answered,
    total: questions.length,
    accuracy: answered ? Math.round((count.correct / answered) * 100) : null,
    marks,
    sections,
  };
}

export function countAnswered(answers = {}) {
  return Object.values(answers).filter((x) => String(x?.a ?? '').trim() || String(x?.r ?? '').trim()).length;
}
