/**
 * Rush mode: answer as many quick sums as you can in 1, 2 or 3 minutes (shared/rush.js).
 *
 * Pure logic shared by the browser (js/rush.js), the server (api/drill.js, action
 * 'rush_start' / 'rush_submit') and the tests:
 *   - which operation mixes suit a level, and the number ranges for each
 *   - question generation (seeded or random)
 *   - grading a run from the per-question answers the browser sends
 *   - the activity name that keys XP and personal bests
 *   - personal bests per variant + mix + duration (demo mode and the page summary)
 *
 * Classic: wrong answers count but the run goes on. Survival ("3 strikes"): the run
 * ends at the third wrong answer. Skips are free in both (they only cost time).
 */

import { normalizeLevel } from './levels.js';

export const RUSH_DURATIONS = Object.freeze([60, 120, 180]);
export const RUSH_VARIANTS = Object.freeze(['classic', 'survival']);
export const RUSH_STRIKES = 3;
export const RUSH_PREP_SECONDS = 3;
/** Server deadline beyond prep + duration, for slow networks. */
export const RUSH_GRACE_SECONDS = 15;
export const RUSH_MAX_ANSWER_LENGTH = 12;

export const RUSH_MIXES = Object.freeze({
  add_sub: Object.freeze({ label: 'Add & subtract', short: '+ −', ops: Object.freeze(['add', 'sub']) }),
  mul_div: Object.freeze({ label: 'Times & divide', short: '× ÷', ops: Object.freeze(['mul', 'div']) }),
  mixed: Object.freeze({ label: 'All four', short: '+ − × ÷', ops: Object.freeze(['add', 'sub', 'mul', 'div']) }),
});
export const RUSH_MIX_KEYS = Object.freeze(Object.keys(RUSH_MIXES));

const SYMBOL = { add: '+', sub: '−', mul: '×', div: '÷' };

/**
 * Number ranges per tier. Tier 0 = KA levels, 1 = Level 1–2, 2 = Level 3–4, 3 = Level 5 and up.
 * add/sub: [aMin, aMax, bMin, bMax]; mul: [aMin, aMax, bMin, bMax]; div: [divisorMin, divisorMax, quotientMin, quotientMax].
 */
export const RUSH_RANGES = Object.freeze([
  Object.freeze({ add: [1, 9, 1, 9], sub: [2, 9, 1, 9], mul: [2, 5, 2, 5], div: [2, 5, 1, 5] }),
  Object.freeze({ add: [10, 99, 1, 99], sub: [10, 99, 1, 99], mul: [2, 10, 2, 10], div: [2, 10, 1, 10] }),
  Object.freeze({ add: [10, 999, 10, 99], sub: [20, 999, 10, 99], mul: [11, 99, 2, 9], div: [2, 9, 2, 99] }),
  Object.freeze({ add: [100, 999, 10, 999], sub: [100, 999, 10, 999], mul: [11, 99, 11, 30], div: [2, 25, 2, 60] }),
]);

export function rushTier(level) {
  const lvl = normalizeLevel(level) || '';
  if (/^KA-/.test(lvl)) return 0;
  const m = /^Level (\d)$/.exec(lvl);
  if (m) return Number(m[1]) <= 2 ? 1 : Number(m[1]) <= 4 ? 2 : 3;
  if (['Graduate', 'Master', 'Grandmaster'].includes(lvl)) return 3;
  return 1;
}

/** Mixes offered at a level. KA students add and subtract only. */
export function rushMixesForLevel(level) {
  return rushTier(level) === 0 ? ['add_sub'] : [...RUSH_MIX_KEYS];
}

function randomRng() {
  return Math.random;
}

/** Deterministic 0..1 generator (mulberry32) so a seed always gives the same set. */
export function seededRng(seed) {
  let s = Number(seed) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function int(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** One question: { text, answer, op }. Answers are whole numbers ≥ 0. */
export function generateRushQuestion(rng, op, tier) {
  const r = RUSH_RANGES[Math.max(0, Math.min(3, tier))][op];
  if (!r) throw new Error(`Unknown operation ${op}`);
  let a;
  let b;
  let answer;
  if (op === 'add') {
    a = int(rng, r[0], r[1]);
    b = int(rng, r[2], r[3]);
    answer = a + b;
  } else if (op === 'sub') {
    a = int(rng, r[0], r[1]);
    b = int(rng, r[2], Math.min(r[3], a - 1));
    answer = a - b;
  } else if (op === 'mul') {
    a = int(rng, r[0], r[1]);
    b = int(rng, r[2], r[3]);
    if (rng() < 0.5) [a, b] = [b, a];
    answer = a * b;
  } else {
    const divisor = int(rng, r[0], r[1]);
    answer = int(rng, r[2], r[3]);
    a = divisor * answer;
    b = divisor;
  }
  return { text: `${a} ${SYMBOL[op]} ${b}`, answer, op };
}

export function rushPoolSize(seconds) {
  const s = Math.max(1, Number(seconds) || 60);
  // Two a second is far past anything humanly possible (the fair-play floor is 4 a second).
  return Math.min(400, s * 2 + 20);
}

/** A whole run's questions. Never repeats the previous question back to back. */
export function generateRushSet({ mix = 'add_sub', level = null, count = 100, rng = randomRng() } = {}) {
  const ops = (RUSH_MIXES[mix] || RUSH_MIXES.add_sub).ops;
  const tier = rushTier(level);
  const out = [];
  let guard = 0;
  while (out.length < count && guard < count * 20) {
    guard += 1;
    const op = ops[Math.floor(rng() * ops.length)];
    const q = generateRushQuestion(rng, op, tier);
    if (out.length && out[out.length - 1].text === q.text) continue;
    out.push(q);
  }
  return out;
}

/** Validates the settings for a new run against the student's level. */
export function resolveRushSettings({ mix, seconds, variant } = {}, level = null) {
  const sec = Number(seconds);
  if (!RUSH_DURATIONS.includes(sec)) return { ok: false, error: 'Pick 1, 2 or 3 minutes.' };
  const v = String(variant || 'classic');
  if (!RUSH_VARIANTS.includes(v)) return { ok: false, error: 'Unknown Rush mode.' };
  const m = String(mix || '');
  if (!RUSH_MIXES[m]) return { ok: false, error: 'Unknown operation mix.' };
  if (!rushMixesForLevel(level).includes(m)) return { ok: false, error: 'This operation mix is not open at your level yet.' };
  return { ok: true, mix: m, seconds: sec, variant: v };
}

export function rushModeKey({ variant, mix, seconds }) {
  return `${variant}:${mix}:${seconds}`;
}

export function rushDurationLabel(seconds) {
  const s = Number(seconds) || 0;
  return s % 60 === 0 ? `${s / 60} min` : `${s} s`;
}

/** The activity name saved on the result. XP and personal bests group by it, so it must stay stable. */
export function rushActivityName({ variant, mix, seconds }) {
  const mixLabel = (RUSH_MIXES[mix] || RUSH_MIXES.add_sub).label;
  return `Rush · ${mixLabel} · ${rushDurationLabel(seconds)}${variant === 'survival' ? ' · 3 strikes' : ''}`;
}

function cleanAnswer(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/[\s,]/g, '');
  if (!s || s.length > RUSH_MAX_ANSWER_LENGTH || !/^-?\d+$/.test(s)) return null;
  return Number(s);
}

/** Browser-side check while typing (auto-advance on the exact answer). */
export function isRushAnswerCorrect(typed, expected) {
  const n = cleanAnswer(typed);
  return n !== null && n === Number(expected);
}

/**
 * Grades a run.
 * @param {object} p
 * @param {number[]} p.expected  answers of the pool, in order
 * @param {Array<{i:number, a?:string|number|null, skip?:boolean}>} p.answers  one entry per question shown, in order
 * @param {'classic'|'survival'} [p.variant]
 * @returns {{ ok:true, correct, wrong, skipped, attempted, seen, score, struckOut } | { ok:false, error }}
 */
export function gradeRushRun({ expected, answers, variant = 'classic' }) {
  if (!Array.isArray(expected)) return { ok: false, error: 'This run has no questions.' };
  if (!Array.isArray(answers)) return { ok: false, error: 'Answers must be a list.' };
  if (answers.length > expected.length) return { ok: false, error: 'More answers than questions.' };
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let struckOut = false;
  let last = -1;
  let seen = 0;
  for (const entry of answers) {
    const i = Number(entry?.i);
    if (!Number.isInteger(i) || i <= last || i >= expected.length) {
      return { ok: false, error: 'Answers are out of order.' };
    }
    last = i;
    if (struckOut) break;
    seen += 1;
    if (entry.skip === true) {
      skipped += 1;
      continue;
    }
    const n = cleanAnswer(entry.a);
    if (n !== null && n === Number(expected[i])) correct += 1;
    else {
      wrong += 1;
      if (variant === 'survival' && wrong >= RUSH_STRIKES) struckOut = true;
    }
  }
  return { ok: true, correct, wrong, skipped, attempted: correct + wrong, seen, score: correct, struckOut };
}

/**
 * Personal bests: { [modeKey]: { score, at } }. Returns the new map and whether this run beat it.
 * Ties do not count as a new best.
 */
export function updateRushBest(bests, run, at = new Date().toISOString()) {
  const map = { ...(bests && typeof bests === 'object' ? bests : {}) };
  const key = rushModeKey(run);
  const prev = map[key] ? Number(map[key].score) : null;
  const score = Math.max(0, Number(run.score) || 0);
  const isNew = score > 0 && (prev === null || score > prev);
  if (isNew) map[key] = { score, at };
  return { bests: map, isNew, previous: prev, key };
}

/** Rows from my_rush_bests() -> the same map shape. */
export function rushBestsFromRows(rows) {
  const map = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r) continue;
    const key = rushModeKey({ variant: r.variant, mix: r.mix, seconds: Number(r.seconds) });
    const score = Number(r.best);
    if (!Number.isFinite(score)) continue;
    if (!map[key] || score > map[key].score) map[key] = { score, at: r.at || null };
  }
  return map;
}
