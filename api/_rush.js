/**
 * Rush mode on the server (POST /api/drill, actions 'rush_start' and 'rush_submit').
 *
 * rush_start  { mix, seconds, variant }
 *   Checks the mix against the student's level, generates the whole pool, stores it in
 *   drill_sessions (activity_type 'rush') and returns { session_id, questions, seconds, ... }.
 *   Unlike the other drills, each question carries its answer: the page advances the moment
 *   the typed number is right. Hiding the answer would protect nothing (anyone can work out
 *   "7 + 8"); what keeps scores honest is that the server regrades the stored questions
 *   and times the run with its own clock.
 *
 * rush_submit { session_id, answers: [{ i, a } | { i, skip: true }], used_seconds }
 *   Claims the session once, regrades it, saves one activity_results row (XP comes from the
 *   existing trigger), runs the fair-play checks (migration 42: impossible = rejected,
 *   unusually fast = saved and sent to a teacher) and returns the score and personal best.
 */

import {
  RUSH_GRACE_SECONDS,
  RUSH_PREP_SECONDS,
  generateRushSet,
  gradeRushRun,
  resolveRushSettings,
  rushActivityName,
  rushPoolSize,
} from '../shared/rush.js';
import { assessFairPlay, loadFairPlayThresholds, reviewAfterSave } from './_fairPlay.js';

function fairPlayFields(fairPlay) {
  return fairPlay?.under_review ? { under_review: true, review_message: fairPlay.message } : {};
}

export async function handleRushStart({ body, student, adminSupabase, res, now = Date.now() }) {
  const spec = resolveRushSettings(body || {}, student.level);
  if (!spec.ok) return res.status(400).json({ error: spec.error });

  const pool = generateRushSet({ mix: spec.mix, level: student.level, count: rushPoolSize(spec.seconds) });
  const startedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + (RUSH_PREP_SECONDS + spec.seconds + RUSH_GRACE_SECONDS) * 1000).toISOString();
  const name = rushActivityName(spec);
  const settings = {
    kind: 'rush',
    mix: spec.mix,
    variant: spec.variant,
    seconds: spec.seconds,
    time_limit_seconds: spec.seconds,
    prep_seconds: RUSH_PREP_SECONDS,
    pool: pool.length,
    level: student.level || null,
  };

  const { data: row, error } = await adminSupabase
    .from('drill_sessions')
    .insert({
      student_id: student.id,
      activity_type: 'rush',
      activity_name: name,
      settings,
      questions: pool.map((q) => q.text),
      expected: pool.map((q) => q.answer),
      min_seconds: 1,
      started_at: startedAt,
      expires_at: expiresAt,
      status: 'open',
    })
    .select('id')
    .single();

  if (error || !row) {
    if (error && (error.hint === 'rate_limited' || /lot of rounds/i.test(error.message || ''))) {
      return res.status(429).json({ error: error.message });
    }
    return res.status(500).json({ error: 'Could not start the Rush. Please try again.' });
  }

  return res.status(200).json({
    session_id: row.id,
    title: name,
    mix: spec.mix,
    variant: spec.variant,
    seconds: spec.seconds,
    prep_seconds: RUSH_PREP_SECONDS,
    questions: pool.map((q) => ({ text: q.text, answer: q.answer })),
  });
}

async function previousRushBest(db, studentId, name, excludeId) {
  try {
    const { data } = await db
      .from('activity_results')
      .select('id, correct, fair_play_status')
      .eq('student_id', studentId)
      .eq('activity_type', 'rush')
      .eq('activity_name', name)
      .order('correct', { ascending: false })
      .limit(20);
    const rows = (data || []).filter((r) => r.id !== excludeId && r.fair_play_status !== 'voided');
    return rows.length ? Number(rows[0].correct) || 0 : null;
  } catch {
    return null;
  }
}

export async function handleRushSubmit({ body, student, adminSupabase, res, now = Date.now() }) {
  const sessionId = String(body?.session_id || '').trim();
  if (!sessionId) return res.status(400).json({ error: 'Missing Rush session.' });

  const { data: session, error: loadErr } = await adminSupabase
    .from('drill_sessions')
    .select('id, student_id, activity_type, activity_name, settings, expected, started_at, expires_at, status')
    .eq('id', sessionId)
    .eq('student_id', student.id)
    .single();
  if (loadErr || !session || session.activity_type !== 'rush') {
    return res.status(404).json({ error: 'Rush not found. Please start a new one.' });
  }
  if (session.status !== 'open') return res.status(400).json({ error: 'already submitted' });

  const s = session.settings || {};
  const seconds = Number(s.seconds) || 60;
  const prep = Number.isFinite(Number(s.prep_seconds)) ? Number(s.prep_seconds) : RUSH_PREP_SECONDS;
  const variant = s.variant === 'survival' ? 'survival' : 'classic';
  const startedMs = new Date(session.started_at).getTime();
  const expiresMs = new Date(session.expires_at).getTime();
  if (Number.isFinite(expiresMs) && now > expiresMs) {
    return res.status(400).json({ error: 'Time is up, please start a new Rush.' });
  }

  const graded = gradeRushRun({ expected: session.expected, answers: body.answers, variant });
  if (!graded.ok) return res.status(400).json({ error: graded.error });

  const serverSeconds = Math.max(0, Math.min(seconds, (now - startedMs) / 1000 - prep));
  const clientUsed = Number(body.used_seconds);
  // Classic always runs the full clock; survival can end early (third strike).
  let usedSeconds = serverSeconds;
  if (variant === 'survival' && Number.isFinite(clientUsed) && clientUsed > 0) {
    usedSeconds = Math.min(serverSeconds, clientUsed);
  }
  usedSeconds = Math.max(0.1, Math.round(usedSeconds * 10) / 10);

  const fairPlayRows = await loadFairPlayThresholds(adminSupabase);
  const attempt = {
    kind: 'rush',
    key: `${variant}:${s.mix}:${seconds}`,
    level: '*',
    attempted: graded.attempted,
    correct: graded.correct,
    usedSeconds,
    serverSeconds,
  };
  const verdict = assessFairPlay(attempt, fairPlayRows);
  if (verdict.verdict === 'reject') {
    await adminSupabase.from('drill_sessions').update({ status: 'submitted', submitted_at: new Date(now).toISOString() }).eq('id', session.id);
    return res.status(400).json({ error: 'That run finished faster than possible, so it was not saved.', code: 'FAIR_PLAY_REJECTED' });
  }

  const { data: claimed, error: claimErr } = await adminSupabase
    .from('drill_sessions')
    .update({ status: 'submitted', submitted_at: new Date(now).toISOString() })
    .eq('id', session.id)
    .eq('status', 'open')
    .select('id');
  if (claimErr || !claimed || claimed.length === 0) return res.status(400).json({ error: 'already submitted' });

  const name = session.activity_name || rushActivityName({ variant, mix: s.mix, seconds });
  const previous = await previousRushBest(adminSupabase, student.id, name, null);

  const { data: saved, error: saveErr } = await adminSupabase
    .from('activity_results')
    .insert({
      student_id: student.id,
      activity_type: 'rush',
      activity_name: name,
      correct: graded.correct,
      total: graded.attempted,
      time_seconds: Math.round(usedSeconds),
      settings: {
        mix: s.mix,
        variant,
        seconds,
        time_limit_seconds: seconds,
        wrong: graded.wrong,
        skipped: graded.skipped,
        seen: graded.seen,
        struck_out: graded.struckOut,
        session_id: session.id,
      },
    })
    .select('id')
    .single();

  if (saveErr || !saved) {
    await adminSupabase.from('drill_sessions').update({ status: 'open', submitted_at: null }).eq('id', session.id);
    return res.status(500).json({ error: 'Could not save your Rush. Please try sending again.' });
  }

  await adminSupabase.from('drill_sessions').update({ result_id: saved.id }).eq('id', session.id);

  const fairPlay = await reviewAfterSave(adminSupabase, {
    studentId: student.id,
    sourceTable: 'activity_results',
    sourceId: saved.id,
    verdict,
    attempt,
    rows: fairPlayRows,
    label: name,
  });

  return res.status(200).json({
    result_id: saved.id,
    title: name,
    variant,
    mix: s.mix,
    seconds,
    used_seconds: usedSeconds,
    correct: graded.correct,
    wrong: graded.wrong,
    skipped: graded.skipped,
    score: graded.score,
    struck_out: graded.struckOut,
    previous_best: previous,
    personal_best: graded.score > 0 && (previous === null || graded.score > previous),
    ...fairPlayFields(fairPlay),
  });
}
