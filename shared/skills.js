/**
 * Trendz Tracker: per-skill training model (shared/skills.js)
 *
 * One pure, DOM-free module used by the practice pages (to log answers), the
 * weak-spot drill, the skill heatmap and the exam readiness line. The server
 * stores raw answers in `skill_attempts` and Leitner boxes in `skill_srs`
 * (supabase/migrations/NN_skill_training.sql); everything else is worked out here.
 *
 * Skill keys (lower case, at most 40 characters):
 *   mul:1x1:7x8      a times-table fact family (smaller factor first, 2..9)
 *   mul:3dx2d        n-digit × m-digit multiplication (bigger operand first)
 *   div:4d/2d        n-digit ÷ m-digit division
 *   add:2d:carry     two-number addition, with or without a carry ("simple")
 *   sub:3d:borrow    two-number subtraction, with or without a borrow ("simple")
 *   addsub:2d:5r     abacus-style list sums: digits of the widest row, row count
 *   sqrt:4d / cbrt:6d  roots, by digits of the radicand
 *   flash:2d:5r      Flash Anzan setting (digits, numbers shown)
 *   memoriad:calendar  Memoriad events that are not plain arithmetic
 *   jmcwc:fraction_add JMCWC main-round categories
 */

export const SKILL_KEY_RE = /^[a-z0-9:x/._-]{1,40}$/;

/** Operation groups shown as heatmap rows, in display order. */
export const SKILL_OPS = Object.freeze([
  { key: 'add', label: 'Addition' },
  { key: 'sub', label: 'Subtraction' },
  { key: 'addsub', label: 'Mixed sums' },
  { key: 'mul', label: 'Multiplication' },
  { key: 'div', label: 'Division' },
  { key: 'sqrt', label: 'Square roots' },
  { key: 'cbrt', label: 'Cube roots' },
  { key: 'flash', label: 'Flash Anzan' },
  { key: 'memoriad', label: 'Memoriad' },
  { key: 'jmcwc', label: 'JMCWC' },
]);

const OP_KEYS = new Set(SKILL_OPS.map((o) => o.key));

export function skillOp(key) {
  const op = String(key || '').split(':')[0];
  return OP_KEYS.has(op) ? op : 'other';
}

const digitsOf = (n) => String(Math.abs(Math.trunc(Number(n)))).length;

function hasCarry(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (x > 0 || y > 0) {
    if ((x % 10) + (y % 10) >= 10) return true;
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return false;
}

function hasBorrow(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y > 0) {
    if (x % 10 < y % 10) return true;
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return false;
}

/** Key for a × b, e.g. mulKey(8, 7) -> "mul:1x1:7x8", mulKey(345, 12) -> "mul:3dx2d". */
export function mulKey(a, b) {
  const x = Math.abs(Math.trunc(a));
  const y = Math.abs(Math.trunc(b));
  if (x >= 2 && x <= 9 && y >= 2 && y <= 9) return `mul:1x1:${Math.min(x, y)}x${Math.max(x, y)}`;
  const dx = digitsOf(x);
  const dy = digitsOf(y);
  return `mul:${Math.max(dx, dy)}dx${Math.min(dx, dy)}d`;
}

/**
 * Key for a list of signed numbers (abacus sums). Two numbers give add/sub keys
 * with carry/borrow; three or more give "addsub:<digits>d:<rows>r".
 */
export function sumKey(numbers) {
  const nums = (numbers || []).map(Number).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return null;
  const width = Math.max(...nums.map(digitsOf));
  if (nums.length === 2) {
    const [a, b] = nums;
    if (b >= 0) return `add:${width}d:${hasCarry(a, b) ? 'carry' : 'simple'}`;
    return `sub:${width}d:${hasBorrow(a, -b) ? 'borrow' : 'simple'}`;
  }
  return `addsub:${Math.min(width, 20)}d:${Math.min(nums.length, 50)}r`;
}

/** Normalises the many minus/times/divide glyphs used across the app. */
function normaliseText(text) {
  return String(text ?? '')
    .replace(/[\u2212\u2012\u2013\u2014]/g, '-')
    .replace(/[×✕✖*]/g, 'x')
    .replace(/÷/g, '/')
    .replace(/[,\u00a0]/g, '')
    .replace(/=\s*\??\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies one practice question into a skill key, or null when it is not
 * plain arithmetic we can train (fractions, words, ...).
 *
 * @param {string|object} question  text such as "7 × 8", "45 + 37", "3 − 1 + 5 + 2",
 *   "1234 ÷ 12", "√1764", "∛2197", or an object { kind:'table', a, b } /
 *   { kind:'sum', numbers } / { numbers } / { a, b, op }.
 * @param {{ source?: string, category?: string }} [ctx]  JMCWC passes its category key.
 */
export function classifyQuestion(question, ctx = {}) {
  if (ctx && ctx.category && /^[a-z_]{2,30}$/.test(ctx.category) && ctx.source === 'jmcwc') {
    return `jmcwc:${ctx.category}`;
  }
  if (question && typeof question === 'object') {
    if (question.kind === 'table' || (question.op === 'mul' && 'a' in question)) return mulKey(question.a, question.b);
    if (question.op === 'div' && 'a' in question) return `div:${digitsOf(question.a)}d/${digitsOf(question.b)}d`;
    if (Array.isArray(question.numbers)) return sumKey(question.numbers);
    if (question.text || question.question) return classifyQuestion(question.text || question.question, ctx);
    return null;
  }
  const s = normaliseText(question);
  if (!s) return null;
  let m = s.match(/^(?:√|sqrt)\s*\(?(\d+)\)?$/i);
  if (m) return `sqrt:${m[1].length}d`;
  m = s.match(/^(?:∛|cbrt)\s*\(?(\d+)\)?$/i);
  if (m) return `cbrt:${m[1].length}d`;
  m = s.match(/^(-?\d+)\s*x\s*(-?\d+)$/i);
  if (m) return mulKey(Number(m[1]), Number(m[2]));
  m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) return `div:${m[1].length}d/${m[2].length}d`;
  // A list of signed integers: "45 + 37", "3 - 1 + 5 + 2", "-4 +7".
  if (/^-?\d+(\s*[+-]\s*\d+)+$/.test(s)) {
    const nums = s.replace(/\s+/g, '').match(/[+-]?\d+/g).map(Number);
    return sumKey(nums);
  }
  return null;
}

/** Flash Anzan setting key, e.g. flashKey(2, 5) -> "flash:2d:5r". */
export function flashKey(digits, count) {
  return `flash:${Math.max(1, Math.min(20, Number(digits) || 1))}d:${Math.max(1, Math.min(50, Number(count) || 1))}r`;
}

/** Human label, e.g. "7 × 8 family", "3-digit × 2-digit", "2-digit addition with carry". */
export function skillLabel(key) {
  const k = String(key || '');
  let m = k.match(/^mul:1x1:(\d)x(\d)$/);
  if (m) return `${m[1]} × ${m[2]} family`;
  m = k.match(/^mul:(\d+)dx(\d+)d$/);
  if (m) return `${m[1]}-digit × ${m[2]}-digit`;
  m = k.match(/^div:(\d+)d\/(\d+)d$/);
  if (m) return `${m[1]}-digit ÷ ${m[2]}-digit`;
  m = k.match(/^add:(\d+)d:(carry|simple)$/);
  if (m) return `${m[1]}-digit addition${m[2] === 'carry' ? ' with carry' : ''}`;
  m = k.match(/^sub:(\d+)d:(borrow|simple)$/);
  if (m) return `${m[1]}-digit subtraction${m[2] === 'borrow' ? ' with borrow' : ''}`;
  m = k.match(/^addsub:(\d+)d:(\d+)r$/);
  if (m) return `${m[1]}-digit sums, ${m[2]} rows`;
  m = k.match(/^(sqrt|cbrt):(\d+)d$/);
  if (m) return `${m[1] === 'sqrt' ? 'Square' : 'Cube'} root of ${m[2]}-digit`;
  m = k.match(/^flash:(\d+)d:(\d+)r$/);
  if (m) return `Flash ${m[1]}-digit, ${m[2]} numbers`;
  m = k.match(/^(memoriad|jmcwc):([a-z_]+)$/);
  if (m) return `${m[1] === 'jmcwc' ? 'JMCWC' : 'Memoriad'} ${m[2].replace(/_/g, ' ')}`;
  return k;
}

// ---------------------------------------------------------------------------
// Per-skill statistics
// ---------------------------------------------------------------------------

export function median(values) {
  const v = (values || []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

/**
 * Turns raw attempts [{ skill_key, correct, ms, created_at }] into per-skill stats
 * { skill_key, op, attempts, correct, accuracy (0..1), median_ms, last_seen }.
 * Median time uses correct answers only (a fast wrong answer is not "fast").
 * The server RPC `skill_stats` returns the same shape; this is used in demo mode and tests.
 */
export function summariseAttempts(attempts) {
  const map = new Map();
  for (const a of attempts || []) {
    if (!a || !SKILL_KEY_RE.test(String(a.skill_key || ''))) continue;
    let s = map.get(a.skill_key);
    if (!s) {
      s = { skill_key: a.skill_key, op: skillOp(a.skill_key), attempts: 0, correct: 0, times: [], last_seen: null };
      map.set(a.skill_key, s);
    }
    s.attempts += 1;
    if (a.correct) {
      s.correct += 1;
      if (Number.isFinite(Number(a.ms)) && a.ms !== null) s.times.push(Number(a.ms));
    }
    if (a.created_at && (!s.last_seen || a.created_at > s.last_seen)) s.last_seen = a.created_at;
  }
  return [...map.values()].map(({ times, ...s }) => ({
    ...s,
    accuracy: s.attempts ? s.correct / s.attempts : 0,
    median_ms: median(times),
  }));
}

/** ISO week start (Monday, yyyy-mm-dd) of a timestamp. */
export function weekStart(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

/** Weekly trend [{ week, op, median_ms, accuracy, attempts }] (same shape as the RPC). */
export function weeklyTrend(attempts) {
  const map = new Map();
  for (const a of attempts || []) {
    const week = weekStart(a.created_at);
    if (!week) continue;
    const op = skillOp(a.skill_key);
    const id = `${week}|${op}`;
    let t = map.get(id);
    if (!t) { t = { week, op, attempts: 0, correct: 0, times: [] }; map.set(id, t); }
    t.attempts += 1;
    if (a.correct) { t.correct += 1; if (a.ms !== null && Number.isFinite(Number(a.ms))) t.times.push(Number(a.ms)); }
  }
  return [...map.values()]
    .map(({ times, correct, ...t }) => ({ ...t, accuracy: t.attempts ? correct / t.attempts : 0, median_ms: median(times) }))
    .sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : a.op < b.op ? -1 : 1));
}

// ---------------------------------------------------------------------------
// "Fast enough for my level"
// ---------------------------------------------------------------------------

/** Accuracy a skill needs to count as mastered. */
export const MASTERY_ACCURACY = 0.9;

/**
 * Level speed factor: younger levels get more time. Level 3–4 is the baseline (1.0).
 */
export function levelFactor(level) {
  const l = String(level || '');
  if (/^KA-/.test(l)) return 1.8;
  if (/^Level [12]$/.test(l)) return 1.4;
  if (/^Level [34]$/.test(l)) return 1.0;
  if (/^Level [56]$/.test(l)) return 0.85;
  if (/^(Graduate|Master|Grandmaster)$/.test(l)) return 0.7;
  return 1.0;
}

/**
 * Target median time (ms) for a skill at Level 3–4, before the level factor.
 * Rule of thumb from the abacus syllabus: about 1.5 s per digit-step of work
 * (digits × rows for sums, digits × digits for products), with a 2 s floor.
 */
export function baseTargetMs(key) {
  const k = String(key || '');
  let m;
  if (/^mul:1x1:/.test(k)) return 2500;
  if ((m = k.match(/^mul:(\d+)dx(\d+)d$/))) return Math.max(3000, 1500 * Number(m[1]) * Number(m[2]));
  if ((m = k.match(/^div:(\d+)d\/(\d+)d$/))) return Math.max(3000, 1500 * Math.max(1, Number(m[1]) - Number(m[2]) + 1) * Number(m[2]));
  if ((m = k.match(/^(add|sub):(\d+)d:(\w+)$/))) return Math.max(2000, 1200 * Number(m[2]) + (m[3] === 'simple' ? 0 : 800));
  if ((m = k.match(/^addsub:(\d+)d:(\d+)r$/))) return Math.max(2000, 700 * Number(m[1]) * Number(m[2]));
  if ((m = k.match(/^sqrt:(\d+)d$/))) return Math.max(3000, 2000 * Number(m[1]));
  if ((m = k.match(/^cbrt:(\d+)d$/))) return Math.max(3000, 1500 * Number(m[1]));
  if ((m = k.match(/^flash:(\d+)d:(\d+)r$/))) return 4000; // answer time after the last flash
  return 10000;
}

export function targetMs(key, level) {
  return Math.round(baseTargetMs(key) * levelFactor(level));
}

/** True when a stat row is both accurate and fast for the level. */
export function isMastered(stat, level) {
  if (!stat || stat.attempts < 5) return false;
  if (stat.accuracy < MASTERY_ACCURACY) return false;
  return stat.median_ms === null || stat.median_ms === undefined ? false : stat.median_ms <= targetMs(stat.skill_key, level);
}

/**
 * Weakness score 0..1 (higher = weaker), shown as the heatmap colour:
 *   weakness = 0.6 × (1 − accuracy) / (1 − 0.5)  [capped at 1, so 50% accuracy is fully red]
 *            + 0.4 × clamp(median / target − 1, 0, 1)  [twice the target time is fully slow]
 */
export function weakness(stat, level) {
  if (!stat || !stat.attempts) return null;
  const accPart = Math.min(1, Math.max(0, (1 - stat.accuracy) / 0.5));
  const ratio = stat.median_ms ? stat.median_ms / targetMs(stat.skill_key, level) : 1;
  const speedPart = Math.min(1, Math.max(0, ratio - 1));
  return Math.round((0.6 * accPart + 0.4 * speedPart) * 1000) / 1000;
}

/** Heatmap colour: green = mastered, red = weak, yellow = in between, grey = too few answers. */
export function heatColour(stat, level) {
  if (!stat || stat.attempts < 3) return 'grey';
  if (isMastered(stat, level)) return 'green';
  const w = weakness(stat, level);
  return w >= 0.35 ? 'red' : 'yellow';
}

// ---------------------------------------------------------------------------
// Spaced repetition (Leitner boxes)
// ---------------------------------------------------------------------------

/** Days until the next review for boxes 0..4. Box 4 = graduated (kept fresh every 2 weeks). */
export const LEITNER_DAYS = Object.freeze([0, 1, 3, 7, 14]);
export const GRADUATED_BOX = LEITNER_DAYS.length - 1;

function addDaysIso(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Moves one skill through the Leitner boxes after a drill.
 * - accurate (≥ 90%) AND fast (median ≤ level target): up one box.
 * - accuracy below 70%: back to box 0 (practise again tomorrow... or today).
 * - otherwise: stay in the same box, review again after that box's interval.
 * The next review is `today + LEITNER_DAYS[box]` (box 0 means "tomorrow" so a
 * failed skill never loops inside the same day).
 *
 * @param {{ box?: number, reviews?: number }|null} state
 * @param {{ correct: number, total: number, median_ms: number|null, skill_key: string }} outcome
 * @param {string} today  yyyy-mm-dd (India time)
 * @param {string} [level]
 */
export function nextReview(state, outcome, today, level) {
  const box = Math.max(0, Math.min(GRADUATED_BOX, Number(state?.box) || 0));
  const total = Number(outcome?.total) || 0;
  if (total <= 0) return { box, due_on: state?.due_on || today, reviews: Number(state?.reviews) || 0, graduated: box >= GRADUATED_BOX };
  const acc = (Number(outcome.correct) || 0) / total;
  const fast = outcome.median_ms !== null && outcome.median_ms !== undefined
    && outcome.median_ms <= targetMs(outcome.skill_key, level);
  let next = box;
  // Moving up needs at least 3 answers in this drill; one lucky answer is not enough.
  if (acc >= MASTERY_ACCURACY && fast && total >= 3) next = Math.min(GRADUATED_BOX, box + 1);
  else if (acc < 0.7) next = 0;
  const days = Math.max(1, LEITNER_DAYS[next]);
  return { box: next, due_on: addDaysIso(today, days), reviews: (Number(state?.reviews) || 0) + 1, graduated: next >= GRADUATED_BOX };
}

/** Skills the drill generator can make questions for. */
export function isDrillable(key) {
  return /^(mul:1x1:\dx\d|mul:\d+dx\d+d|div:\d+d\/\d+d|add:\d+d:(carry|simple)|sub:\d+d:(borrow|simple)|addsub:\d+d:\d+r|sqrt:\d+d|cbrt:\d+d)$/.test(String(key || ''))
    && !/(\d{2,})d/.test(String(key).replace(/^addsub:/, '')) // keep drills to ≤ 9-digit operands
    && !/addsub:\d+d:(\d{2,})r/.test(String(key));            // and ≤ 9 rows
}

/** Starter skills when a student has no data yet, by level. */
export function starterSkills(level) {
  const l = String(level || '');
  if (/^KA-/.test(l)) return ['add:1d:simple', 'sub:1d:simple', 'add:1d:carry', 'addsub:1d:4r'];
  if (/^Level [12]$/.test(l)) return ['add:2d:carry', 'sub:2d:borrow', 'mul:1x1:7x8', 'mul:1x1:6x7'];
  if (/^Level [34]$/.test(l)) return ['mul:2dx1d', 'div:3d/1d', 'mul:1x1:7x8', 'addsub:2d:5r'];
  return ['mul:3dx2d', 'div:4d/2d', 'sqrt:4d', 'mul:2dx2d'];
}

/**
 * Picks the skills for today's drill (at most `size`, default 4):
 * 1. skills whose Leitner review is due (oldest due date first, not graduated),
 * 2. then the weakest drillable skills with ≥ 3 answers that are not mastered,
 * 3. then starter skills for the level if the list is still short.
 * `focus` (from a readiness link) always goes first.
 *
 * @returns {string[]}
 */
export function pickDrillSkills({ stats = [], srs = [], today, level, size = 4, focus = null }) {
  const out = [];
  const push = (k) => { if (k && isDrillable(k) && !out.includes(k) && out.length < size) out.push(k); };
  if (focus) push(focus);
  const statByKey = new Map(stats.map((s) => [s.skill_key, s]));
  [...srs]
    .filter((r) => r.due_on && r.due_on <= today && Number(r.box) < GRADUATED_BOX)
    .sort((a, b) => (a.due_on < b.due_on ? -1 : a.due_on > b.due_on ? 1 : Number(a.box) - Number(b.box)))
    .forEach((r) => push(r.skill_key));
  const graduated = new Set(srs.filter((r) => Number(r.box) >= GRADUATED_BOX).map((r) => r.skill_key));
  const notDueYet = new Set(srs.filter((r) => r.due_on && r.due_on > today).map((r) => r.skill_key));
  stats
    .filter((s) => s.attempts >= 3 && !isMastered(s, level) && !graduated.has(s.skill_key) && !notDueYet.has(s.skill_key))
    .sort((a, b) => weakness(b, level) - weakness(a, level))
    .forEach((s) => push(s.skill_key));
  if (out.length < size) starterSkills(level).filter((k) => !graduated.has(k) && !notDueYet.has(k) && !isMastered(statByKey.get(k), level)).forEach(push);
  return out;
}

// ---------------------------------------------------------------------------
// Question generator for drillable skills
// ---------------------------------------------------------------------------

const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const nDigit = (rng, n) => (n <= 1 ? randInt(rng, 2, 9) : randInt(rng, 10 ** (n - 1), 10 ** n - 1));

/**
 * Makes one question for a skill key: { skill_key, text, answer, numbers? }.
 * Every generated question classifies back to the same key (tested).
 */
export function generateForSkill(key, rng = Math.random) {
  const k = String(key);
  let m;
  for (let tries = 0; tries < 60; tries += 1) {
    let q = null;
    if ((m = k.match(/^mul:1x1:(\d)x(\d)$/))) {
      const [a, b] = rng() < 0.5 ? [Number(m[1]), Number(m[2])] : [Number(m[2]), Number(m[1])];
      q = { text: `${a} × ${b}`, answer: a * b };
    } else if ((m = k.match(/^mul:(\d+)dx(\d+)d$/))) {
      const a = nDigit(rng, Number(m[1]));
      const b = nDigit(rng, Number(m[2]));
      q = { text: `${a} × ${b}`, answer: a * b };
    } else if ((m = k.match(/^div:(\d+)d\/(\d+)d$/))) {
      const b = nDigit(rng, Number(m[2]));
      const lo = Math.ceil(10 ** (Number(m[1]) - 1) / b);
      const hi = Math.floor((10 ** Number(m[1]) - 1) / b);
      if (hi < Math.max(2, lo)) return null;
      const quotient = randInt(rng, Math.max(2, lo), hi);
      q = { text: `${quotient * b} ÷ ${b}`, answer: quotient };
    } else if ((m = k.match(/^add:(\d+)d:(carry|simple)$/))) {
      const n = Number(m[1]);
      const a = n === 1 ? randInt(rng, 1, 9) : nDigit(rng, n);
      const b = n === 1 ? randInt(rng, 1, 9) : nDigit(rng, n);
      q = { text: `${a} + ${b}`, answer: a + b, numbers: [a, b] };
    } else if ((m = k.match(/^sub:(\d+)d:(borrow|simple)$/))) {
      const n = Number(m[1]);
      let a = n === 1 ? randInt(rng, 1, 9) : nDigit(rng, n);
      let b = n === 1 ? randInt(rng, 1, 9) : nDigit(rng, n);
      if (b > a) [a, b] = [b, a];
      q = { text: `${a} − ${b}`, answer: a - b, numbers: [a, -b] };
    } else if ((m = k.match(/^addsub:(\d+)d:(\d+)r$/))) {
      const n = Number(m[1]);
      const rows = Number(m[2]);
      const nums = [];
      let total = 0;
      for (let i = 0; i < rows; i += 1) {
        let v = n === 1 ? randInt(rng, 1, 9) : nDigit(rng, n);
        if (i > 0 && total - v >= 0 && rng() < 0.4) v = -v;
        nums.push(v);
        total += v;
      }
      if (digitsOf(Math.max(...nums.map(Math.abs))) !== n) continue;
      q = {
        text: nums.map((v, i) => (i === 0 ? String(v) : `${v < 0 ? '−' : '+'} ${Math.abs(v)}`)).join(' '),
        answer: total,
        numbers: nums,
      };
    } else if ((m = k.match(/^(sqrt|cbrt):(\d+)d$/))) {
      const p = m[1] === 'sqrt' ? 2 : 3;
      const n = Number(m[2]);
      const lo = Math.ceil((10 ** (n - 1)) ** (1 / p) - 1e-9);
      const hi = Math.floor((10 ** n - 1) ** (1 / p) + 1e-9);
      if (hi < Math.max(2, lo)) return null;
      const r = randInt(rng, Math.max(2, lo), hi);
      const v = r ** p;
      if (digitsOf(v) !== n) continue;
      q = { text: `${p === 2 ? '√' : '∛'}${v}`, answer: r };
    } else {
      return null;
    }
    if (classifyQuestion(q.numbers ? { numbers: q.numbers } : q.text) === k) return { skill_key: k, ...q };
  }
  return null;
}

/** Interleaves questions across skills (round robin) so the drill is not blocked. */
export function buildDrillQueue(skills, count, rng = Math.random) {
  const qs = [];
  if (!skills.length) return qs;
  for (let i = 0; qs.length < count && i < count * 4; i += 1) {
    const q = generateForSkill(skills[i % skills.length], rng);
    if (q) qs.push(q);
  }
  return qs;
}

/** Length of the daily drill (seconds). */
export const DRILL_SECONDS = 180;

/**
 * Summarises one drill run's answers per skill:
 * [{ skill_key, correct, total, median_ms }] — the input for nextReview().
 */
export function drillOutcomes(answers) {
  const map = new Map();
  for (const a of answers || []) {
    let o = map.get(a.skill_key);
    if (!o) { o = { skill_key: a.skill_key, correct: 0, total: 0, times: [] }; map.set(a.skill_key, o); }
    o.total += 1;
    if (a.correct) { o.correct += 1; if (Number.isFinite(a.ms)) o.times.push(a.ms); }
  }
  return [...map.values()].map(({ times, ...o }) => ({ ...o, median_ms: median(times) }));
}

// ---------------------------------------------------------------------------
// Exam readiness
// ---------------------------------------------------------------------------

/**
 * Official JMCWC main round (api/_jmcwcBlueprints.js, 2026.4 published papers):
 * one flat 7200-second paper; per sheet [category, questions, marks].
 * tests/skills.test.js checks this table against the blueprints so it cannot drift.
 */
export const JMCWC_DURATION_SECONDS = 7200;
export const JMCWC_SHEETS = Object.freeze({
  junior1: [['addition', 18, 75], ['subtraction', 18, 89], ['mixed', 14, 81], ['multiplication', 20, 94], ['division', 17, 90], ['brackets', 20, 112], ['prime_factors', 19, 113], ['hcf_lcm', 20, 123], ['fraction_add', 18, 105], ['fraction_sub', 18, 133], ['fraction_mul', 17, 128], ['fraction_div', 20, 121], ['approximation', 20, 156], ['remainder', 20, 68], ['ratio', 20, 98], ['square_root', 20, 105], ['inexact_square_root', 20, 106], ['next_square', 20, 70], ['cube_root', 23, 119], ['next_cube', 19, 62], ['calendar', 20, 90], ['elapsed_time', 19, 76], ['sum_squares', 20, 96]],
  junior2: [['addition', 18, 95], ['subtraction', 18, 82], ['mixed', 14, 101], ['multiplication', 20, 103], ['division', 17, 74], ['brackets', 20, 96], ['prime_factors', 19, 98], ['hcf_lcm', 20, 135], ['fraction_add', 20, 100], ['fraction_sub', 20, 120], ['fraction_mul', 17, 137], ['fraction_div', 20, 107], ['approximation', 20, 169], ['remainder', 20, 80], ['ratio', 20, 90], ['square_root', 20, 120], ['inexact_square_root', 20, 120], ['next_square', 20, 103], ['cube_root', 23, 142], ['next_cube', 19, 86], ['calendar', 20, 90], ['elapsed_time', 20, 127], ['sum_squares', 20, 94]],
  senior: [['addition', 18, 123], ['subtraction', 18, 117], ['mixed', 14, 102], ['multiplication', 20, 119], ['division', 17, 103], ['brackets', 20, 90], ['prime_factors', 19, 112], ['hcf_lcm', 20, 144], ['fraction_add', 20, 100], ['fraction_sub', 20, 119], ['fraction_mul', 17, 137], ['fraction_div', 20, 109], ['approximation', 20, 173], ['remainder', 20, 112], ['ratio', 20, 100], ['square_root', 20, 150], ['inexact_square_root', 20, 110], ['next_square', 20, 88], ['cube_root', 23, 143], ['next_cube', 20, 80], ['calendar', 20, 77], ['elapsed_time', 20, 98], ['sum_squares', 20, 89]],
});

/** Generic skills that stand in for a JMCWC sheet when there is no JMCWC practice yet. */
const JMCWC_FALLBACK = Object.freeze({
  addition: /^(add|addsub):/,
  subtraction: /^sub:/,
  mixed: /^addsub:/,
  multiplication: /^mul:/,
  division: /^div:/,
  square_root: /^sqrt:/,
  cube_root: /^cbrt:/,
});
/** Drill skill to send a student to from a JMCWC sheet. */
const JMCWC_DRILL = Object.freeze({
  addition: 'add:3d:carry', subtraction: 'sub:3d:borrow', mixed: 'addsub:3d:5r',
  multiplication: 'mul:3dx2d', division: 'div:4d/2d', square_root: 'sqrt:4d', cube_root: 'cbrt:6d',
});

/**
 * Official Memoriad events (memoriad.com rules, 2026): tasks and time limit.
 * `skill` is the skill key our classifier gives those questions.
 */
export const MEMORIAD_EVENTS = Object.freeze([
  { key: 'mul5', label: 'Multiplication 5d × 5d', skill: 'mul:5dx5d', tasks: 10, seconds: 300 },
  { key: 'mul8', label: 'Multiplication 8d × 8d', skill: 'mul:8dx8d', tasks: 10, seconds: 720 },
  { key: 'div', label: 'Division 10d ÷ 5d', skill: 'div:10d/5d', tasks: 10, seconds: 360 },
  { key: 'add', label: 'Additions 10 × 10d', skill: 'addsub:10d:10r', tasks: 10, seconds: 600 },
  { key: 'sqrt6', label: 'Square roots 6d', skill: 'sqrt:6d', tasks: 10, seconds: 900 },
  { key: 'sqrt8', label: 'Square roots 8d', skill: 'sqrt:8d', tasks: 10, seconds: 1080 },
  { key: 'sqrt10', label: 'Square roots 10d', skill: 'sqrt:10d', tasks: 10, seconds: 1320 },
  { key: 'calendar', label: 'Calendar dates', skill: 'memoriad:calendar', tasks: 75, seconds: 60 },
]);

/** A skill needs this many recent answers before it counts towards readiness. */
export const READINESS_MIN_ATTEMPTS = 5;

/**
 * Readiness of one event or sheet, 0..1, with its parts:
 *
 *   budget_ms  = official time ÷ tasks              (the pace a full paper needs)
 *   speed      = min(1, budget_ms ÷ median_ms)       (share of the paper you reach in time)
 *   readiness  = accuracy × speed                     (expected share of the maximum points)
 *
 * "Medal pace" = 100%: every task answered correctly inside the official time.
 * Memoriad scores c × T / t, so with fewer than all-correct the points are just the
 * correct answers reached in time — which is exactly accuracy × speed.
 */
export function paceScore(stat, budgetMs) {
  if (!stat || stat.attempts < READINESS_MIN_ATTEMPTS) return null;
  const speed = stat.median_ms ? Math.min(1, budgetMs / stat.median_ms) : 0;
  return { accuracy: stat.accuracy, speed, budget_ms: Math.round(budgetMs), median_ms: stat.median_ms, score: stat.accuracy * speed };
}

/** Merges stats for keys matching a pattern into one pseudo-stat (attempt-weighted). */
function pooled(stats, test) {
  const rows = stats.filter((s) => test(s.skill_key));
  if (!rows.length) return null;
  const attempts = rows.reduce((a, s) => a + s.attempts, 0);
  const correct = rows.reduce((a, s) => a + s.correct, 0);
  const timed = rows.filter((s) => s.median_ms);
  const w = timed.reduce((a, s) => a + s.attempts, 0);
  const med = w ? Math.round(timed.reduce((a, s) => a + s.median_ms * s.attempts, 0) / w) : null;
  return { attempts, correct, accuracy: attempts ? correct / attempts : 0, median_ms: med };
}

/**
 * JMCWC readiness for a group ('junior1' | 'junior2' | 'senior').
 * Each sheet's time budget is its share of the 7200 s paper by marks:
 *   sheet_seconds = 7200 × sheet_marks ÷ total_marks;  budget_ms = sheet_seconds ÷ questions.
 * Overall = marks-weighted mean of the sheets that have data (the line says how many).
 * Holding back = the 3 sheets losing the most marks: marks × (1 − readiness).
 */
export function jmcwcReadiness(stats, group = 'junior1') {
  const sheets = JMCWC_SHEETS[group] || JMCWC_SHEETS.junior1;
  const totalMarks = sheets.reduce((a, s) => a + s[2], 0);
  const parts = [];
  for (const [cat, questions, marks] of sheets) {
    const budget = (JMCWC_DURATION_SECONDS * 1000 * (marks / totalMarks)) / questions;
    let stat = stats.find((s) => s.skill_key === `jmcwc:${cat}`);
    if (!stat || stat.attempts < READINESS_MIN_ATTEMPTS) stat = JMCWC_FALLBACK[cat] ? pooled(stats, (k) => JMCWC_FALLBACK[cat].test(k)) : stat;
    const p = paceScore(stat, budget);
    if (p) parts.push({ key: cat, label: cat.replace(/_/g, ' '), marks, drill: JMCWC_DRILL[cat] || null, ...p });
  }
  return summarise(parts, sheets.length, (p) => p.marks);
}

/** Memoriad readiness over the official events the student has practised. */
export function memoriadReadiness(stats) {
  const parts = [];
  for (const ev of MEMORIAD_EVENTS) {
    const p = paceScore(stats.find((s) => s.skill_key === ev.skill), (ev.seconds * 1000) / ev.tasks);
    if (p) parts.push({ key: ev.key, label: ev.label, marks: 1, drill: isDrillable(ev.skill) ? ev.skill : null, ...p });
  }
  return summarise(parts, MEMORIAD_EVENTS.length, () => 1);
}

function summarise(parts, possible, weightOf) {
  if (!parts.length) return { score: null, percent: null, covered: 0, possible, parts, holding_back: [] };
  const w = parts.reduce((a, p) => a + weightOf(p), 0);
  const score = parts.reduce((a, p) => a + p.score * weightOf(p), 0) / w;
  const holding = [...parts]
    .filter((p) => p.score < 0.95)
    .sort((a, b) => weightOf(b) * (1 - b.score) - weightOf(a) * (1 - a.score))
    .slice(0, 3);
  return { score, percent: Math.round(score * 100), covered: parts.length, possible, parts, holding_back: holding };
}

/** "You're at 82% of medal pace" (or a nudge when there is not enough data). */
export function readinessLine(r, examLabel) {
  if (!r || r.percent === null) return `Practise a few more ${examLabel} questions to see your medal pace.`;
  return `You're at ${r.percent}% of ${examLabel} medal pace`;
}
