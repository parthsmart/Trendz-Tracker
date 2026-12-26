/**
 * Trendz Tracker - National Competition practice, saving and history (js/nationalPracticeData.js)
 *
 * Scores live in public.simple_practice_results with their own keys (nat_<level>_<paper>)
 * plus set_no and skipped, and are written only by the national_practice_log RPC
 * (migration 80). `total` is the number of ANSWERED questions, so a blank can never
 * count as wrong. In demo mode the scores live in localStorage.
 *
 * The unfinished sheet (draft) stays on this device only.
 */
import { NATIONAL_KEYS, getNationalPaper, parseNationalKey } from './nationalPractice.js';

export const DEMO_NATIONAL_STORAGE_KEY = 'trendz_demo_national_practice_v1';
const DRAFT_PREFIX = 'trendz_national_draft_v1_';
const HISTORY_LIMIT = 200;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function demoRows() {
  const rows = readJson(DEMO_NATIONAL_STORAGE_KEY);
  return Array.isArray(rows) ? rows : [];
}

/** Newest first. */
export async function listNationalResults(studentId, { supabase = null } = {}) {
  if (!supabase) return demoRows().filter((r) => r.student_id === studentId).slice(0, HISTORY_LIMIT);
  const { data, error } = await supabase
    .from('simple_practice_results')
    .select('id, activity_key, set_no, correct, total, skipped, time_seconds, created_at')
    .eq('student_id', studentId)
    .in('activity_key', NATIONAL_KEYS)
    .order('created_at', { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) throw new Error(error.message || 'Could not load your scores.');
  return data || [];
}

/** @param {{ key: string, setNo: number, correct: number, answered: number, skipped: number, seconds: number }} score */
export async function saveNationalResult(studentId, score, { supabase = null } = {}) {
  if (!supabase) {
    const row = {
      id: `national-${Date.now()}`,
      student_id: studentId,
      activity_key: score.key,
      set_no: score.setNo,
      correct: score.correct,
      total: score.answered,
      skipped: score.skipped,
      time_seconds: score.seconds,
      created_at: new Date().toISOString(),
    };
    localStorage.setItem(DEMO_NATIONAL_STORAGE_KEY, JSON.stringify([row, ...demoRows()]));
    return row;
  }
  const { data, error } = await supabase.rpc('national_practice_log', {
    p_key: score.key,
    p_set: score.setNo,
    p_correct: score.correct,
    p_answered: score.answered,
    p_skipped: score.skipped,
    p_time_seconds: score.seconds,
  });
  if (error) throw new Error(error.message || 'Could not save your score.');
  return data;
}

/** Best score per "key|set": most correct answers, then less time. */
export function bestNationalBySet(rows) {
  const best = new Map();
  for (const r of rows || []) {
    if (!parseNationalKey(r.activity_key)) continue;
    const id = `${r.activity_key}|${r.set_no}`;
    const cur = best.get(id);
    if (!cur || r.correct > cur.correct || (r.correct === cur.correct && (r.time_seconds ?? Infinity) < (cur.time_seconds ?? Infinity))) {
      best.set(id, r);
    }
  }
  return best;
}

/* ------------------------------------------------------------ unfinished sheet */

export function readDraft(studentId) {
  const d = readJson(DRAFT_PREFIX + studentId);
  return d && getNationalPaper(d.code, d.no) && d.answers && typeof d.answers === 'object' ? d : null;
}

export function writeDraft(studentId, draft) {
  try {
    localStorage.setItem(DRAFT_PREFIX + studentId, JSON.stringify(draft));
  } catch {
    // private mode: the round still works, it just cannot be continued later
  }
}

export function clearDraft(studentId) {
  try {
    localStorage.removeItem(DRAFT_PREFIX + studentId);
  } catch {
    // ignore
  }
}
