/**
 * Trendz Tracker — skill training data (js/skillData.js)
 *
 * - logSkillAnswers(source, items): fire-and-forget logging of answered
 *   questions into `skill_attempts` (RPC `skill_log`). Never throws, never
 *   blocks a practice page. Items: { question | skill_key, correct, ms }.
 * - createAnswerClock(): per-question timer for one-at-a-time players.
 * - loadSkillStats(studentId?): { level, today, skills, trend, srs } from RPC
 *   `skill_stats` (visibility is enforced in the database).
 * - finishDrill(boxes, correct, total, seconds): RPC `skill_drill_finish`.
 * Demo mode (no database) keeps everything in localStorage.
 */
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { classifyQuestion, summariseAttempts, weeklyTrend, SKILL_KEY_RE } from '../shared/skills.js';

const DEMO_KEY = 'trendz_demo_skill_attempts_v1';
const DEMO_SRS = 'trendz_demo_skill_srs_v1';

function readDemo(key) {
  try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
}
function writeDemo(key, rows) {
  try { localStorage.setItem(key, JSON.stringify(rows.slice(-5000))); } catch { /* storage full or blocked */ }
}

/** Today in India time (yyyy-mm-dd), used in demo mode. */
export function todayIst(now = Date.now()) {
  return new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Turns page answers into { k, c, ms } rows, dropping anything we cannot classify. */
export function toSkillRows(items, ctx = {}) {
  const rows = [];
  for (const it of items || []) {
    if (!it) continue;
    const k = it.skill_key || classifyQuestion(it.question, { ...ctx, category: it.category || ctx.category });
    if (!k || !SKILL_KEY_RE.test(k)) continue;
    const ms = Number.isFinite(it.ms) && it.ms >= 0 ? Math.min(600000, Math.round(it.ms)) : null;
    rows.push({ k, c: !!it.correct, ms });
  }
  return rows.slice(0, 300);
}

/** Logs answers; resolves to the number stored (0 on any problem). */
export async function logSkillAnswers(source, items, ctx = {}) {
  try {
    const rows = toSkillRows(items, { source, ...ctx });
    if (!rows.length) return 0;
    if (!isSupabaseConfigured()) {
      const now = new Date().toISOString();
      writeDemo(DEMO_KEY, [...readDemo(DEMO_KEY), ...rows.map((r) => ({ skill_key: r.k, correct: r.c, ms: r.ms, source, created_at: now }))]);
      return rows.length;
    }
    const supabase = await getSupabase();
    if (!supabase) return 0;
    const { data, error } = await supabase.rpc('skill_log', { p_source: source, p_items: rows });
    return error ? 0 : Number(data) || 0;
  } catch {
    return 0;
  }
}

/**
 * Per-question stopwatch: call start() when a question appears and lap() when
 * it is answered or skipped; lap() returns the ms since start().
 */
export function createAnswerClock(now = () => performance.now()) {
  let t0 = null;
  const laps = [];
  return {
    start() { t0 = now(); },
    lap() {
      const ms = t0 === null ? null : Math.max(0, Math.round(now() - t0));
      laps.push(ms);
      t0 = null;
      return ms;
    },
    laps,
    reset() { t0 = null; laps.length = 0; },
  };
}

/** Stats for one student (default: the signed-in student). */
export async function loadSkillStats(studentId = null, level = null) {
  if (!isSupabaseConfigured()) {
    const attempts = readDemo(DEMO_KEY);
    return { level, today: todayIst(), skills: summariseAttempts(attempts), trend: weeklyTrend(attempts), srs: readDemo(DEMO_SRS) };
  }
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The database is not connected.');
  const { data, error } = await supabase.rpc('skill_stats', { p_student: studentId || null, p_days: 56 });
  if (error) throw new Error(error.message || 'Could not load skills.');
  return {
    ...data,
    skills: (data?.skills || []).map((s) => ({ ...s, op: String(s.skill_key).split(':')[0], accuracy: Number(s.accuracy) })),
    trend: (data?.trend || []).map((t) => ({ ...t, accuracy: Number(t.accuracy) })),
  };
}

/** Saves Leitner boxes and awards the daily drill XP. Returns { boxes, xp }. */
export async function finishDrill(boxes, correct, total, seconds) {
  const payload = boxes.map((b) => ({ k: b.skill_key, box: b.box, due_on: b.due_on }));
  if (!isSupabaseConfigured()) {
    const srs = readDemo(DEMO_SRS).filter((r) => !payload.some((p) => p.k === r.skill_key));
    writeDemo(DEMO_SRS, [...srs, ...boxes.map((b) => ({ skill_key: b.skill_key, box: b.box, due_on: b.due_on, reviews: b.reviews }))]);
    return { boxes: payload.length, xp: 0 };
  }
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The database is not connected.');
  const { data, error } = await supabase.rpc('skill_drill_finish', {
    p_boxes: payload, p_correct: correct, p_total: total, p_seconds: seconds,
  });
  if (error) throw new Error(error.message || 'Could not save the drill.');
  return data || { boxes: 0, xp: 0 };
}
