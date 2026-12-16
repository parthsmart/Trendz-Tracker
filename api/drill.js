/**
 * Trendz Tracker — Elements Drill Serverless API (api/drill.js)
 *
 * Endpoints (POST /api/drill):
 * - { action: 'start', drill }
 *   Verifies active student caller, enforces 60 sets/hour rate limit on
 *   drill_sessions (activity_type = 'element'), generates questions & canonical
 *   expected answers on the server, stores them in drill_sessions using the
 *   service role, and returns ONLY { session_id, drill, title, questions, time_limit_seconds, hint }.
 *
 * - { action: 'start', kind: 'basics', duel_id }
 *   Plays the caller's side of a duel: the duel's category, time and seeded questions.
 *
 * - { action: 'duel_create', opponent_id, category_id } / { action: 'duel_cancel', duel_id }
 *   Sends a duel to a classmate at the same level, or cancels/declines one nobody has played.
 *
 * - { action: 'live_queue' | 'live_ghost' | 'live_invite' | 'live_rematch' | 'ghost_options' }
 *   Live duels (api/_liveDuels.js): matchmaking, ghost races, live challenges and
 *   rematches. Answers are graded by the live_duel_answer RPC, never here.
 *
 * - { action: 'royale_join' }
 *   Battle royale (api/_royale.js): joins the waiting game at the student's level.
 *   Rounds, answers and eliminations run in the royale_* RPCs.
 *
 * - { action: 'tournament_check_in', match_id }
 *   Tournaments (api/_tournaments.js): checks the student in to their match and,
 *   once both players are in, starts its live duel. Brackets run in the tournament_* RPCs.
 * - { action: 'rush_start' | 'rush_submit' }
 *   Rush mode (api/_rush.js): 1–3 minute sprints, regraded and timed on the server.
 *
 * - { action: 'submit', session_id, answers }
 * - { action: 'journey_start' | 'journey_submit' } (boss rounds and oral sets, see _journey.js)
 *   Verifies active student caller, loads the student's open session, checks
 *   expiry (started_at + time_limit_seconds + 30s) and minimum plausible completion
 *   time (attempted * 0.25s), atomically claims the session (status 'open' -> 'submitted'),
 *   inserts the result into activity_results with the service role (reopening the
 *   session if insert fails), and returns { correct, attempted, questions_total, accuracy, seconds, detail }.
 *
 * SECURITY INVARIANTS:
 * - Never logs or returns expected answers on 'start'.
 * - Never logs answers, tokens, or keys.
 */

import { getDrillServerClient, verifyStudentCaller } from './_supabaseAdmin.js';
import { isPractisingStaff } from '../js/roles.js';
import { refuseIfFeatureOff } from './_featureFlags.js';
import { resolveAndValidateDailyTask } from './_dailyTasks.js';
import { resolveAndValidateHomework } from './_homework.js';
import {
  isBasicsCategoryAllowed,
  isElementDrillAllowed,
  fetchStudentEffectiveAccess,
} from '../js/studentAccess.js';
import {
  DRILLS,
  buildDrillStartResponse,
  gradeDrillSubmission,
  parseBasicsCategoryName,
  generateBasicsSet,
  stripBasicsExpected,
  resolveBasicsModeSpec,
  computeBasicsPoolForDuration,
  checkTimedBasicsSubmission,
  checkSubmission,
  createSeededRng,
} from './_drills.js';
import {
  CHALLENGE_SECONDS,
  challengeSeed,
  handleChallengeInfo,
  recordChallengeResult,
  resolveTodaysChallenge,
} from './_dailyChallenge.js';
import { claimDuelStart, handleDuelCancel, handleDuelCreate, recordDuelResult } from './_duels.js';
import { assessFairPlay, loadFairPlayThresholds, reviewAfterSave } from './_fairPlay.js';
import { handleJourneyStart, handleJourneySubmit } from './_journey.js';
import { handleGhostOptions, handleLiveGhost, handleLiveInvite, handleLiveQueue, handleLiveRematch } from './_liveDuels.js';
import { handleRoyaleJoin } from './_royale.js';
import { handleTournamentCheckIn } from './_tournaments.js';
import { handleRushStart, handleRushSubmit } from './_rush.js';

export const RATE_LIMIT_SETS_PER_HOUR = 60;
export const EXPIRY_GRACE_SECONDS = 30;
export const MIN_SECONDS_PER_ATTEMPT = 0.25;

/** Extra response fields when a saved result went to the teacher review queue. */
export function fairPlayResponse(fairPlay) {
  return fairPlay?.under_review ? { under_review: true, review_message: fairPlay.message } : {};
}
export const MAX_ANSWER_LENGTH = 40;

/**
 * Pure validation helper for the `answers` payload on Elements submit.
 *
 * @param {unknown} answers
 * @param {number} expectedCount
 * @returns {{ ok: boolean, error?: string }}
 */
export function validateSubmittedAnswersArray(answers, expectedCount) {
  if (!Array.isArray(answers)) {
    return { ok: false, error: 'Answers must be provided as a list.' };
  }
  if (answers.length !== expectedCount) {
    return {
      ok: false,
      error: `Expected ${expectedCount} answers, but received ${answers.length}.`,
    };
  }
  for (let i = 0; i < answers.length; i++) {
    const item = answers[i];
    if (item === null) continue;
    if (typeof item !== 'string') {
      return {
        ok: false,
        error: `Answer for question ${i + 1} must be text or blank.`,
      };
    }
    if (item.length > MAX_ANSWER_LENGTH) {
      return {
        ok: false,
        error: `Answer for question ${i + 1} is too long (maximum ${MAX_ANSWER_LENGTH} characters).`,
      };
    }
  }
  return { ok: true };
}

/**
 * Today's date in India (YYYY-MM-DD), same as the database's today_ist().
 * Worked out here so each drill doesn't add a logged today_ist() request.
 */
function fallbackTodayIst() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** /api/drill actions a teacher, centre head or vice head may use for their own practice. */
export const STAFF_PRACTICE_ACTIONS = Object.freeze(['start', 'submit', 'rush_start', 'rush_submit']);

/**
 * Null when the caller may run this action, else the message to refuse with.
 * Students and owners/directors (role 'admin') are never refused here.
 */
export function staffPracticeRefusal(caller, action, body = {}) {
  if (!isPractisingStaff(caller)) return null;
  if (!STAFF_PRACTICE_ACTIONS.includes(action)) return 'Staff can use practice rounds only.';
  const has = (v) => v !== undefined && v !== null && v !== '' && v !== false;
  if (action === 'start' && (has(body.challenge) || has(body.duel_id) || has(body.homework_id) || has(body.todo_task_id))) {
    return 'Staff can use practice rounds only.';
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  let student;
  try {
    student = req._testStudent || (await verifyStudentCaller(req, { allowStaff: true }));
  } catch (authErr) {
    const code = authErr.statusCode || 401;
    return res.status(code).json({
      error: authErr.message || 'Please sign in as an active student to continue.',
    });
  }

  let adminSupabase;
  try {
    adminSupabase = req._testAdminSupabase || getDrillServerClient(student);
  } catch {
    return res.status(500).json({
      error: 'Server database configuration is missing. Please contact your teacher.',
    });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = String(body.action || '').trim();

  // Staff practising for themselves: their own practice rounds only (no duels, daily
  // challenge, journey or homework). See staffPracticeRefusal.
  const staffRefusal = staffPracticeRefusal(student, action, body);
  if (staffRefusal) return res.status(403).json({ error: staffRefusal, code: 'staff_practice_only' });

  // Owner feature switches: refuse duel actions for features that are off.
  if (await refuseIfFeatureOff({ action, db: adminSupabase, userId: student.id, res })) return;

  if (action === 'start') {
    if (String(body.kind || '').trim() === 'basics') {
      return handleStartBasicsDrill({ body, student, adminSupabase, res });
    }
    return handleStartDrill({ body, student, adminSupabase, res });
  }

  if (action === 'submit') {
    return handleSubmitDrill({ body, student, adminSupabase, res });
  }

  if (action === 'rush_start') {
    return handleRushStart({ body, student, adminSupabase, res });
  }

  if (action === 'rush_submit') {
    return handleRushSubmit({ body, student, adminSupabase, res });
  }

  if (action === 'task_leaderboard') {
    return handleTaskLeaderboard({ body, student, adminSupabase, res });
  }

  if (action === 'duel_create') {
    return handleDuelCreate({ body, student, adminSupabase, res });
  }

  if (action === 'duel_cancel') {
    return handleDuelCancel({ body, student, adminSupabase, res });
  }

  if (action === 'live_queue') {
    return handleLiveQueue({ student, adminSupabase, res });
  }

  if (action === 'live_ghost') {
    return handleLiveGhost({ body, student, adminSupabase, res });
  }

  if (action === 'ghost_options') {
    return handleGhostOptions({ student, adminSupabase, res });
  }

  if (action === 'royale_join') {
    return handleRoyaleJoin({ student, adminSupabase, res });
  }

  if (action === 'tournament_check_in') {
    return handleTournamentCheckIn({ body, student, adminSupabase, res });
  }

  if (action === 'live_invite') {
    return handleLiveInvite({ body, student, adminSupabase, res });
  }

  if (action === 'live_rematch') {
    return handleLiveRematch({ body, student, adminSupabase, res });
  }

  if (action === 'journey_start') {
    return handleJourneyStart({ body, student, adminSupabase, res });
  }

  if (action === 'journey_submit') {
    return handleJourneySubmit({ body, student, adminSupabase, res });
  }

  if (action === 'challenge_info') {
    return handleChallengeInfo({ student, adminSupabase, res, fallbackToday: fallbackTodayIst });
  }

  return res.status(400).json({ error: 'Invalid action. Use "start" or "submit".' });
}

async function handleStartBasicsDrill({ body, student, adminSupabase, res }) {
  // Daily challenge: the server picks today's category for the student's level.
  // Duel: the duel row fixes the category, time and questions for both players.
  const isDuel = !body.challenge && body.duel_id !== undefined && body.duel_id !== null && body.duel_id !== '';
  let duelClaim = null;
  if (isDuel) {
    duelClaim = await claimDuelStart(adminSupabase, student, body.duel_id);
    if (!duelClaim.ok) {
      return res.status(duelClaim.statusCode || 400).json({ error: duelClaim.error, code: duelClaim.code });
    }
  }
  // Undo the duel claim when the round could not be started.
  const failStart = async (status, payload) => {
    if (duelClaim?.ok) await duelClaim.release();
    return res.status(status).json(payload);
  };

  const isChallenge = body.challenge === true;
  let challenge = null;
  if (isChallenge) {
    try {
      challenge = await resolveTodaysChallenge(adminSupabase, student, fallbackTodayIst);
    } catch (err) {
      return res.status(err.statusCode || 500).json({ error: err.message });
    }
    if (!challenge.category) {
      return res.status(404).json({ error: 'There is no daily challenge for your level today.' });
    }
  }
  const categoryId = isChallenge
    ? challenge.category.id
    : isDuel
      ? String(duelClaim.duel.category_id)
      : String(body.category_id || '').trim();
  if (!categoryId) {
    return failStart(400, { error: 'Please select a basics category.' });
  }

  // Validate category: section === 'basics', active === true, supported name
  const { data: category, error: catErr } = await adminSupabase
    .from('categories')
    .select('id, name, section, active')
    .eq('id', categoryId)
    .single();

  if (catErr || !category) {
    return failStart(404, { error: 'Basics category not found.' });
  }

  if (category.section !== 'basics' || category.active === false) {
    return failStart(400, {
      error: 'This category is not available for online practice.',
    });
  }

  const spec = parseBasicsCategoryName(category.name);
  if (!spec) {
    return failStart(400, {
      error: 'This category is not available online and uses typed entry only.',
    });
  }

  // Validate daily task assignment if provided (before timing/mode determination)
  const isSpecialRound = isChallenge || isDuel;
  const todoTaskId = isSpecialRound ? null : body.todo_task_id;
  const taskRes = await resolveAndValidateDailyTask(
    adminSupabase,
    todoTaskId,
    student,
    'basics',
    categoryId
  );
  if (!taskRes.ok) {
    return res.status(taskRes.statusCode || 400).json({ error: taskRes.error });
  }
  const validatedTask = taskRes.task;

  // Validate homework assignment if provided
  const homeworkId = isSpecialRound ? null : body.homework_id;
  const hwRes = await resolveAndValidateHomework(
    adminSupabase,
    homeworkId,
    student,
    'basics',
    categoryId
  );
  if (!hwRes.ok) {
    return res.status(hwRes.statusCode || 400).json({ error: hwRes.error });
  }
  const validatedHomework = hwRes.homework;

  // Validate student practice access for free practice (the daily challenge is open to all)
  if (!validatedTask && !validatedHomework && !isSpecialRound) {
    const accessRes = await fetchStudentEffectiveAccess(student.id, { supabase: adminSupabase });
    if (!accessRes || accessRes.ok === false) {
      return res.status(503).json({
        error: accessRes?.error || 'Failed to verify practice access. Please try again.',
        code: 'PRACTICE_ACCESS_LOOKUP_FAILED',
      });
    }
    if (accessRes?.settings?.basics) {
      if (!isBasicsCategoryAllowed(category, accessRes.settings.basics)) {
        return res.status(403).json({
          error: 'This category is not currently permitted for your practice access.',
          code: 'PRACTICE_ACCESS_RESTRICTED',
        });
      }
    }
  }

  // Rate limit: 60 starts per hour per student (activity_type = 'basics')
  const oneHourAgoIso = new Date(Date.now() - 3600 * 1000).toISOString();
  const { count: recentCount, error: countErr } = await adminSupabase
    .from('drill_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('student_id', student.id)
    .eq('activity_type', 'basics')
    .gte('started_at', oneHourAgoIso);

  if (countErr) {
    return failStart(500, {
      error: 'Could not check your recent practice sessions. Please try again.',
    });
  }

  if ((recentCount || 0) >= RATE_LIMIT_SETS_PER_HOUR) {
    return failStart(429, {
      error: 'You have started 60 sets in the past hour. Please take a short break and try again soon.',
    });
  }

  // Authoritatively derive mode, duration, pool, and expiry:
  // If an assigned task or homework specifies a duration, it strictly overrides any client-supplied mode/seconds.
  let finalMode;
  let finalSeconds;
  let poolSize;
  let finalExpiry;

  if (isChallenge || isDuel) {
    finalMode = 'timed';
    finalSeconds = isDuel ? Number(duelClaim.duel.seconds) || 60 : CHALLENGE_SECONDS;
    poolSize = computeBasicsPoolForDuration(finalSeconds);
    finalExpiry = 3 + finalSeconds + 15;
  } else if (
    validatedTask &&
    validatedTask.duration_seconds !== null &&
    validatedTask.duration_seconds !== undefined
  ) {
    const taskSec = Number(validatedTask.duration_seconds);
    if (!Number.isInteger(taskSec) || taskSec < 5 || taskSec > 3600) {
      return res.status(400).json({
        error: 'Assigned task has an invalid duration (must be between 5 and 3600 seconds).',
      });
    }
    finalMode = 'timed';
    finalSeconds = taskSec;
    poolSize = computeBasicsPoolForDuration(finalSeconds);
    // Exclude 3s prep from solver timer, include in server deadline + 15s transit
    finalExpiry = 3 + finalSeconds + 15;
  } else if (
    validatedHomework &&
    validatedHomework.duration_seconds !== null &&
    validatedHomework.duration_seconds !== undefined
  ) {
    const hwSec = Number(validatedHomework.duration_seconds);
    if (!Number.isInteger(hwSec) || hwSec < 5 || hwSec > 3600) {
      return res.status(400).json({
        error: 'Assigned homework has an invalid duration (must be between 5 and 3600 seconds).',
      });
    }
    finalMode = 'timed';
    finalSeconds = hwSec;
    poolSize = computeBasicsPoolForDuration(finalSeconds);
    finalExpiry = 3 + finalSeconds + 15;
  } else {
    const modeSpec = resolveBasicsModeSpec(body.mode, body.seconds);
    if (!modeSpec.ok) {
      return res.status(400).json({ error: modeSpec.error });
    }
    finalMode = modeSpec.mode;
    finalSeconds = modeSpec.seconds;
    poolSize = modeSpec.pool;
    finalExpiry = modeSpec.expirySeconds;
  }

  // Generate the entire question pool and expected answers on the server
  // The daily challenge uses the same seeded questions for everyone at the level.
  const generated = isChallenge
    ? generateBasicsSet(
        category.name,
        poolSize,
        createSeededRng(challengeSeed(challenge.day, challenge.level, category.id))
      )
    : isDuel
      ? generateBasicsSet(category.name, poolSize, createSeededRng(Number(duelClaim.duel.seed) >>> 0))
      : generateBasicsSet(category.name, poolSize);
  const displayQuestions = stripBasicsExpected(generated);
  const expectedAnswers = generated.map((q) => q.expected);

  const nowMs = Date.now();
  const startedAtIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + finalExpiry * 1000).toISOString();

  const sessionSettings = {
    kind: 'basics',
    category_id: category.id,
    mode: finalMode,
    seconds: finalSeconds,
    duration_seconds: finalSeconds,
    time_limit_seconds: finalSeconds,
    prep_seconds: 3,
    pool: poolSize,
    is_todo: Boolean(validatedTask),
    todo_task_id: validatedTask ? validatedTask.id : null,
    todo_section: validatedTask ? 'basics' : null,
    todo_category_id: validatedTask ? category.id : null,
    homework_id: validatedHomework ? validatedHomework.id : null,
    is_challenge: isChallenge,
    challenge_day: isChallenge ? challenge.day : null,
    is_duel: isDuel,
    duel_id: isDuel ? duelClaim.duel.id : null,
    duel_side: isDuel ? duelClaim.side : null,
  };

  // One attempt per day: claim the attempt row before creating the session.
  let challengeAttemptId = null;
  if (isChallenge) {
    const { data: attemptRow, error: attemptErr } = await adminSupabase
      .from('daily_challenge_attempts')
      .insert({
        day: challenge.day,
        level: challenge.level,
        student_id: student.id,
        category_id: category.id,
        category_name: category.name,
        seconds: finalSeconds,
        started_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (attemptErr || !attemptRow) {
      if (attemptErr && String(attemptErr.code) === '23505') {
        return res.status(409).json({
          error: 'You have already played today’s challenge. Come back tomorrow!',
          code: 'CHALLENGE_ALREADY_PLAYED',
        });
      }
      return res.status(500).json({ error: 'Could not start the daily challenge. Please try again.' });
    }
    challengeAttemptId = attemptRow.id;
  }

  const { data: sessionRow, error: insertErr } = await adminSupabase
    .from('drill_sessions')
    .insert({
      student_id: student.id,
      activity_type: 'basics',
      activity_name: category.name,
      settings: sessionSettings,
      questions: displayQuestions,
      expected: expectedAnswers,
      min_seconds: 1,
      started_at: startedAtIso,
      expires_at: expiresAtIso,
      status: 'open',
    })
    .select('id')
    .single();

  if (insertErr || !sessionRow) {
    if (challengeAttemptId) {
      await adminSupabase.from('daily_challenge_attempts').delete().eq('id', challengeAttemptId);
    }
    return failStart(500, {
      error: 'Could not start the basics practice session. Please try again.',
    });
  }

  if (duelClaim?.ok) {
    await duelClaim.bindSession(sessionRow.id);
  }

  if (challengeAttemptId) {
    await adminSupabase
      .from('daily_challenge_attempts')
      .update({ session_id: sessionRow.id })
      .eq('id', challengeAttemptId);
  }

  if (validatedHomework) {
    const { error: bindErr } = await adminSupabase.rpc('bind_homework_session', {
      p_assignment_id: validatedHomework.id,
      p_session_id: sessionRow.id,
    });
    if (bindErr) {
      await adminSupabase.from('drill_sessions').delete().eq('id', sessionRow.id);
      return res.status(400).json({
        error: `Could not link practice session to homework: ${bindErr.message || 'Linking failed'}`,
        code: 'HOMEWORK_LINK_FAILED',
      });
    }
  }

  // Look up target from basics_thresholds for the student's level (or default)
  let target = null;
  try {
    const { data: thresholds } = await adminSupabase
      .from('basics_thresholds')
      .select('category_id, level, min_accuracy, min_questions_per_minute, active')
      .eq('category_id', category.id)
      .eq('active', true);

    if (Array.isArray(thresholds) && thresholds.length > 0) {
      const studentLevel = String(student.level || '').trim().toLowerCase();
      let matched = null;
      if (studentLevel) {
        matched = thresholds.find(
          (t) => t.level && String(t.level).trim().toLowerCase() === studentLevel
        );
      }
      if (!matched) {
        matched = thresholds.find((t) => !t.level || !String(t.level).trim());
      }
      if (matched) {
        target = {
          min_accuracy:
            matched.min_accuracy !== null && matched.min_accuracy !== undefined
              ? Number(matched.min_accuracy)
              : null,
          min_questions_per_minute:
            matched.min_questions_per_minute !== null &&
            matched.min_questions_per_minute !== undefined
              ? Number(matched.min_questions_per_minute)
              : null,
        };
      }
    }
  } catch {
    // Non-fatal: target stays null
  }

  return res.status(200).json({
    session_id: sessionRow.id,
    title: category.name,
    questions: displayQuestions,
    mode: finalMode,
    seconds: finalSeconds,
    duration_seconds: finalSeconds,
    time_limit_seconds: finalSeconds,
    prep_seconds: 3,
    pool: poolSize,
    target,
    settings: sessionSettings,
  });
}

async function handleStartDrill({ body, student, adminSupabase, res }) {
  const drillKey = String(body.drill || '').trim();
  const drillObj = DRILLS[drillKey];

  if (!drillObj) {
    return res.status(400).json({ error: 'Unknown drill selected.' });
  }

  if (!drillObj.enabled) {
    return res.status(400).json({
      error: 'This drill is coming soon and is not enabled yet.',
    });
  }

  // Rate limit: max 60 started sets per hour per student (activity_type = 'element')
  const oneHourAgoIso = new Date(Date.now() - 3600 * 1000).toISOString();
  const { count: recentCount, error: countErr } = await adminSupabase
    .from('drill_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('student_id', student.id)
    .eq('activity_type', 'element')
    .gte('started_at', oneHourAgoIso);

  if (countErr) {
    return res.status(500).json({
      error: 'Could not check your recent practice sessions. Please try again.',
    });
  }

  if ((recentCount || 0) >= RATE_LIMIT_SETS_PER_HOUR) {
    return res.status(429).json({
      error: 'You have started 60 sets in the past hour. Please take a short break and try again soon.',
    });
  }

  // Generate questions and canonical expected answers on the server
  const generated = drillObj.generate();
  const questionTexts = generated.map((q) => q.text);
  const expectedAnswers = generated.map((q) => q.expected);

  // Validate daily task assignment if provided
  const todoTaskId = body.todo_task_id;
  const taskRes = await resolveAndValidateDailyTask(
    adminSupabase,
    todoTaskId,
    student,
    'elements',
    drillKey
  );
  if (!taskRes.ok) {
    return res.status(taskRes.statusCode || 400).json({ error: taskRes.error });
  }
  const validatedTask = taskRes.task;

  // Validate homework assignment if provided
  const homeworkId = body.homework_id;
  const hwRes = await resolveAndValidateHomework(
    adminSupabase,
    homeworkId,
    student,
    'element',
    drillKey
  );
  if (!hwRes.ok) {
    return res.status(hwRes.statusCode || 400).json({ error: hwRes.error });
  }
  const validatedHomework = hwRes.homework;

  // Validate student practice access for free practice
  if (!validatedTask && !validatedHomework) {
    const accessRes = await fetchStudentEffectiveAccess(student.id, { supabase: adminSupabase });
    if (!accessRes || accessRes.ok === false) {
      return res.status(503).json({
        error: accessRes?.error || 'Failed to verify practice access. Please try again.',
        code: 'PRACTICE_ACCESS_LOOKUP_FAILED',
      });
    }
    if (accessRes?.settings?.elements) {
      if (!isElementDrillAllowed(drillKey, accessRes.settings.elements)) {
        return res.status(403).json({
          error: 'This drill is not currently permitted for your practice access.',
          code: 'PRACTICE_ACCESS_RESTRICTED',
        });
      }
    }
  }

  let finalTimeLimit = drillObj.time_limit_seconds;
  if (validatedTask && validatedTask.duration_seconds > 0) {
    finalTimeLimit = validatedTask.duration_seconds;
  } else if (validatedHomework && validatedHomework.duration_seconds > 0) {
    finalTimeLimit = validatedHomework.duration_seconds;
  }

  const PREP_SECONDS = 3;
  const nowMs = Date.now();
  const startedAtIso = new Date(nowMs).toISOString();
  // Exclude 3s preparation countdown from solver timer and include in server deadline (+ 15s transit)
  const expiresAtIso = new Date(
    nowMs + (PREP_SECONDS + finalTimeLimit + EXPIRY_GRACE_SECONDS) * 1000
  ).toISOString();

  const sessionSettings = {
    drill: drillKey,
    questions: drillObj.questions,
    time_limit_seconds: finalTimeLimit,
    duration_seconds: finalTimeLimit,
    prep_seconds: PREP_SECONDS,
    is_todo: Boolean(validatedTask),
    todo_task_id: validatedTask ? validatedTask.id : null,
    todo_section: validatedTask ? 'elements' : null,
    todo_activity_key: validatedTask ? drillKey : null,
    homework_id: validatedHomework ? validatedHomework.id : null,
  };

  const { data: sessionRow, error: insertErr } = await adminSupabase
    .from('drill_sessions')
    .insert({
      student_id: student.id,
      activity_type: 'element',
      activity_name: drillObj.title,
      settings: sessionSettings,
      questions: questionTexts,
      expected: expectedAnswers,
      min_seconds: 1,
      started_at: startedAtIso,
      expires_at: expiresAtIso,
      status: 'open',
    })
    .select('id')
    .single();

  if (insertErr || !sessionRow) {
    return res.status(500).json({
      error: 'Could not start the drill session. Please try again.',
    });
  }

  if (validatedHomework) {
    const { error: bindErr } = await adminSupabase.rpc('bind_homework_session', {
      p_assignment_id: validatedHomework.id,
      p_session_id: sessionRow.id,
    });
    if (bindErr) {
      await adminSupabase.from('drill_sessions').delete().eq('id', sessionRow.id);
      return res.status(400).json({
        error: `Could not link drill session to homework: ${bindErr.message || 'Linking failed'}`,
        code: 'HOMEWORK_LINK_FAILED',
      });
    }
  }

  const safeResponse = buildDrillStartResponse({
    sessionId: sessionRow.id,
    drillKey,
    drill: drillObj,
    generated,
    timeLimitSeconds: finalTimeLimit,
    settings: sessionSettings,
  });

  return res.status(200).json(safeResponse);
}

async function handleSubmitDrill({ body, student, adminSupabase, res }) {
  const sessionId = String(body.session_id || '').trim();
  const answers = body.answers;

  if (!sessionId) {
    return res.status(400).json({ error: 'Missing drill session ID.' });
  }

  // Load the student's own session (supports both 'element' and 'basics')
  const { data: session, error: sessionErr } = await adminSupabase
    .from('drill_sessions')
    .select(
      'id, student_id, activity_type, activity_name, settings, questions, expected, started_at, expires_at, status'
    )
    .eq('id', sessionId)
    .eq('student_id', student.id)
    .single();

  if (sessionErr || !session) {
    return res.status(404).json({
      error: 'Drill session not found. Please start a new set.',
    });
  }

  if (session.activity_type === 'basics') {
    return handleSubmitBasicsSession({ session, answers, student, adminSupabase, res, body });
  }

  if (session.status !== 'open') {
    return res.status(400).json({
      error: 'already submitted',
    });
  }

  const drillKey = session.settings?.drill;
  const drillObj = DRILLS[drillKey];
  if (!drillObj) {
    return res.status(400).json({
      error: 'This drill session references an unknown drill.',
    });
  }

  const questions = Array.isArray(session.questions) ? session.questions : [];
  const expected = Array.isArray(session.expected) ? session.expected : [];

  const validation = validateSubmittedAnswersArray(answers, questions.length);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }

  const nowMs = Date.now();
  const expiresMs = new Date(session.expires_at).getTime();
  const EXPIRY_TRANSIT_GRACE_MS = 15000;
  if (Number.isFinite(expiresMs) && nowMs > (expiresMs + EXPIRY_TRANSIT_GRACE_MS)) {
    return res.status(400).json({
      error: 'Time is up, please start a new set',
    });
  }

  const isTodoSession = Boolean(session.settings?.is_todo || session.settings?.todo_task_id);
  const startedMs = new Date(session.started_at).getTime();
  const rawPrep = session.settings?.prep_seconds;
  const prepSeconds = Number.isFinite(Number(rawPrep)) ? Number(rawPrep) : 3;

  const rawTimeLimit = session.settings?.time_limit_seconds ?? session.settings?.duration_seconds;
  const timeLimitSeconds =
    Number.isFinite(Number(rawTimeLimit)) && Number(rawTimeLimit) > 0
      ? Number(rawTimeLimit)
      : drillObj.time_limit_seconds;

  // Authoritative server deadline: started + (prep + timeLimit)
  const nominalDeadlineMs = startedMs + (prepSeconds + timeLimitSeconds) * 1000;
  const isPastDeadline = Number.isFinite(startedMs) && nowMs >= nominalDeadlineMs;

  const serverElapsed = Number.isFinite(startedMs)
    ? Math.max(0, (nowMs - startedMs) / 1000)
    : timeLimitSeconds;

  const clientDuration = Number(body.duration_seconds ?? body.client_duration_seconds);
  const attemptedCount = Array.isArray(answers)
    ? answers.filter((a) => a !== null && a !== undefined && String(a).trim() !== '').length
    : 0;
  const isComplete = questions.length > 0 && attemptedCount === questions.length;
  const hasValidEarlyClientDuration =
    Number.isFinite(clientDuration) && clientDuration > 0 && clientDuration < timeLimitSeconds;

  let effectiveElapsed;
  if (hasValidEarlyClientDuration && (isComplete || (!isTodoSession && !isPastDeadline))) {
    // Preserves early finish solving duration even if delivery or retry arrives after deadline
    effectiveElapsed = Math.min(timeLimitSeconds, Math.min(serverElapsed, clientDuration));
  } else if (isPastDeadline) {
    // Round expired at deadline (or incomplete assigned attempt arriving at/after deadline)
    effectiveElapsed = timeLimitSeconds;
  } else if (Number.isFinite(clientDuration) && clientDuration > 0) {
    effectiveElapsed = Math.min(timeLimitSeconds, Math.min(serverElapsed, clientDuration));
  } else {
    effectiveElapsed = Math.min(timeLimitSeconds, Math.max(1, serverElapsed - prepSeconds));
  }

  const graded = gradeDrillSubmission({
    drillKey,
    questions,
    expected,
    answers,
    elapsedSeconds: effectiveElapsed,
    timeLimitSeconds,
  });

  // Reject early manual submission for assigned Daily Tasks when questions remain unanswered
  if (isTodoSession && !isPastDeadline && graded.attempted < questions.length) {
    return res.status(400).json({
      error: 'All questions must be answered to submit an assigned Daily Task before the deadline.',
    });
  }

  // Reject a set where attempted > 0 and elapsed < attempted * 0.25 seconds
  if (graded.attempted > 0 && effectiveElapsed < graded.attempted * MIN_SECONDS_PER_ATTEMPT) {
    return res.status(400).json({
      error: 'finished faster than possible, not saved',
    });
  }

  // Handle 0 attempts
  if (graded.attempted === 0) {
    // For assigned Daily Tasks reaching deadline, persist empty attempt with total = 0 (earns 0 credit)
    if (isTodoSession && isPastDeadline) {
      const nowIso = new Date(nowMs).toISOString();
      const { data: claimedRows, error: claimErr } = await adminSupabase
        .from('drill_sessions')
        .update({
          status: 'submitted',
          submitted_at: nowIso,
        })
        .eq('id', session.id)
        .eq('student_id', student.id)
        .eq('status', 'open')
        .select('id');

      if (claimErr || !claimedRows || claimedRows.length === 0) {
        return res.status(400).json({
          error: 'already submitted',
        });
      }

      const { data: insertedResult, error: insertErr } = await adminSupabase
        .from('activity_results')
        .insert({
          student_id: student.id,
          activity_type: 'element',
          activity_name: drillObj.title,
          correct: 0,
          total: 0,
          time_seconds: timeLimitSeconds,
          settings: {
            drill: drillKey,
            questions: questions.length,
            time_limit_seconds: timeLimitSeconds,
            attempted: 0,
            session_id: session.id,
            is_todo: true,
            todo_task_id: session.settings?.todo_task_id,
            empty_expiry: true,
          },
        })
        .select('id')
        .single();

      if (insertErr || !insertedResult) {
        await adminSupabase
          .from('drill_sessions')
          .update({ status: 'open', submitted_at: null })
          .eq('id', session.id);

        return res.status(500).json({
          error: 'Could not save your drill results. Please try sending again.',
        });
      }

      await adminSupabase
        .from('drill_sessions')
        .update({ result_id: insertedResult.id })
        .eq('id', session.id);

      return res.status(200).json({
        ...graded,
        correct: 0,
        attempted: 0,
        total: 0,
        score: 0,
        empty_expiry: true,
        message: 'Time expired with no questions attempted. Recorded with 0 credit.',
      });
    }

    return res.status(400).json({
      error: 'No questions were attempted, so nothing was saved.',
    });
  }

  // Claim the session atomically (update only where status is 'open')
  const nowIso = new Date(nowMs).toISOString();
  const { data: claimedRows, error: claimErr } = await adminSupabase
    .from('drill_sessions')
    .update({
      status: 'submitted',
      submitted_at: nowIso,
    })
    .eq('id', session.id)
    .eq('student_id', student.id)
    .eq('status', 'open')
    .select('id');

  if (claimErr || !claimedRows || claimedRows.length === 0) {
    return res.status(400).json({
      error: 'already submitted',
    });
  }

  // Insert into activity_results with the service role
  const { data: insertedResult, error: insertErr } = await adminSupabase
    .from('activity_results')
    .insert({
      student_id: student.id,
      activity_type: 'element',
      activity_name: drillObj.title,
      correct: graded.correct,
      total: graded.attempted,
      time_seconds: graded.seconds,
      settings: {
        drill: drillKey,
        questions: questions.length,
        time_limit_seconds: timeLimitSeconds,
        attempted: graded.attempted,
        session_id: session.id,
      },
    })
    .select('id')
    .single();

  if (insertErr || !insertedResult) {
    // Reopen the session if the insert fails
    await adminSupabase
      .from('drill_sessions')
      .update({
        status: 'open',
        submitted_at: null,
      })
      .eq('id', session.id);

    return res.status(500).json({
      error: 'Could not save your drill results. Please try sending again.',
    });
  }

  // Link result_id on drill_sessions (best-effort)
  await adminSupabase
    .from('drill_sessions')
    .update({ result_id: insertedResult.id })
    .eq('id', session.id);

  // Fair play: unusually fast runs are saved and flagged for a teacher, never dropped.
  const fairPlayRows = await loadFairPlayThresholds(adminSupabase);
  const fairPlayAttempt = {
    kind: 'element',
    key: drillKey,
    attempted: graded.attempted,
    correct: graded.correct,
    usedSeconds: effectiveElapsed,
    serverSeconds: Math.min(timeLimitSeconds, Math.max(0, serverElapsed - prepSeconds)),
  };
  const fairPlay = await reviewAfterSave(adminSupabase, {
    studentId: student.id,
    sourceTable: 'activity_results',
    sourceId: insertedResult.id,
    verdict: assessFairPlay(fairPlayAttempt, fairPlayRows),
    attempt: fairPlayAttempt,
    rows: fairPlayRows,
    label: drillObj.title,
  });

  return res.status(200).json({ ...graded, ...fairPlayResponse(fairPlay) });
}

async function handleSubmitBasicsSession({
  session,
  answers,
  student,
  adminSupabase,
  res,
  body,
}) {
  const nowMs = Date.now();
  const startedMs = new Date(session.started_at).getTime();
  const rawPrep = session.settings?.prep_seconds;
  const prepSeconds = Number.isFinite(Number(rawPrep)) ? Number(rawPrep) : 3;

  const practiceMode =
    session.settings?.mode === 'unlimited' || session.mode === 'unlimited'
      ? 'unlimited'
      : 'timed';
  const isTimed = practiceMode === 'timed';

  const rawSeconds = session.settings?.seconds ?? session.settings?.duration_seconds ?? session.seconds;
  const timeLimitSeconds =
    isTimed && Number.isFinite(Number(rawSeconds)) && Number(rawSeconds) > 0
      ? Number(rawSeconds)
      : (isTimed ? 60 : null);

  const nominalDeadlineMs =
    isTimed && Number.isFinite(startedMs)
      ? startedMs + (prepSeconds + timeLimitSeconds) * 1000
      : null;
  const isPastDeadline = isTimed && Number.isFinite(nominalDeadlineMs) && nowMs >= nominalDeadlineMs;
  const isTodoSession = Boolean(session.settings?.is_todo || session.settings?.todo_task_id);

  const attemptedCount = Array.isArray(answers)
    ? answers.filter((a) => a !== null && a !== undefined && String(a).trim() !== '').length
    : 0;

  const categoryId = session.settings?.category_id;
  if (!categoryId) {
    return res.status(400).json({
      error: 'Session is missing a basics category reference.',
    });
  }

  // Handle empty expiry attempt for assigned Daily To-do sessions reaching deadline
  if (attemptedCount === 0 && isTodoSession && isPastDeadline) {
    const nowIso = new Date(nowMs).toISOString();
    const { data: claimedRows, error: claimErr } = await adminSupabase
      .from('drill_sessions')
      .update({
        status: 'submitted',
        submitted_at: nowIso,
      })
      .eq('id', session.id)
      .eq('student_id', student.id)
      .eq('status', 'open')
      .select('id');

    if (claimErr || !claimedRows || claimedRows.length === 0) {
      return res.status(400).json({
        error: 'already submitted',
      });
    }

    let entryDate = fallbackTodayIst();

    const { data: insertedResult, error: insertErr } = await adminSupabase
      .from('results')
      .insert({
        student_id: student.id,
        category_id: categoryId,
        correct: 0,
        total: 0,
        time_seconds: timeLimitSeconds || 60,
        entry_date: entryDate,
        verified: true,
        source: 'site',
        practice_mode: session.settings?.mode || 'timed',
        verified_by: null,
        student_round_id: null,
      })
      .select('id')
      .single();

    if (insertErr || !insertedResult) {
      await adminSupabase
        .from('drill_sessions')
        .update({ status: 'open', submitted_at: null })
        .eq('id', session.id);

      return res.status(500).json({
        error: 'Could not save your practice results. Please try sending again.',
      });
    }

    const updatedSettings = {
      ...(session.settings || {}),
      todo_credit: false,
      empty_expiry: true,
      completed_duration: true,
      early_finish: false,
    };

    const { error: emptyLinkErr } = await adminSupabase
      .from('drill_sessions')
      .update({
        result_id: insertedResult.id,
        result_row_id: insertedResult.id,
        settings: updatedSettings,
      })
      .eq('id', session.id);

    if (emptyLinkErr) {
      await adminSupabase.from('results').delete().eq('id', insertedResult.id);
      await adminSupabase
        .from('drill_sessions')
        .update({ status: 'open', submitted_at: null })
        .eq('id', session.id);

      return res.status(500).json({
        error: 'Could not save your practice results. Please try sending again.',
      });
    }

    return res.status(200).json({
      ok: true,
      total: 0,
      correct: 0,
      attempted: 0,
      accuracy: 0,
      time_seconds: timeLimitSeconds || 60,
      empty_expiry: true,
      message: 'Time expired with no questions attempted. Recorded with 0 credit.',
    });
  }

  // Validate timing without penalizing delayed network delivery or retry
  const serverElapsed = Number.isFinite(startedMs)
    ? Math.max(0, (nowMs - startedMs) / 1000)
    : (timeLimitSeconds || 60);
  const clientDuration = Number(body?.duration_seconds ?? body?.client_duration_seconds);

  let validatedClientDuration = null;
  let isEarlyFinish = false;
  if (isTimed) {
    const hasValidEarlyClientDuration =
      Number.isFinite(clientDuration) && clientDuration > 0 && clientDuration < timeLimitSeconds;
    const clientFinishedEarly =
      body?.finished_reason === 'early' ||
      body?.early_finish === true ||
      body?.finished_by === 'manual';

    if (hasValidEarlyClientDuration || clientFinishedEarly) {
      // Early finish: student ended before assigned duration.
      // Duration is preserved even if network transit or retry crossed the deadline.
      validatedClientDuration = Math.min(
        timeLimitSeconds,
        Math.min(
          serverElapsed,
          hasValidEarlyClientDuration
            ? clientDuration
            : (Number.isFinite(clientDuration) && clientDuration > 0 ? clientDuration : Math.max(1, Math.round(serverElapsed)))
        )
      );
      isEarlyFinish = true;
    } else if (!isPastDeadline) {
      // Arrived before server deadline: physically could not have completed full duration
      validatedClientDuration = Math.min(
        timeLimitSeconds,
        Number.isFinite(clientDuration) && clientDuration > 0 ? Math.min(serverElapsed, clientDuration) : serverElapsed
      );
      isEarlyFinish = true;
    } else {
      // Genuine expiry at deadline: full duration completed
      validatedClientDuration = timeLimitSeconds;
      isEarlyFinish = false;
    }
  } else if (Number.isFinite(clientDuration) && clientDuration > 0) {
    // Unlimited practice: record true duration without clamping to 60s
    validatedClientDuration = Math.min(serverElapsed + 2, clientDuration);
  }

  // Reject forged timing claims where client duration is faster than human speed floor
  if (
    attemptedCount > 0 &&
    validatedClientDuration !== null &&
    validatedClientDuration < attemptedCount * MIN_SECONDS_PER_ATTEMPT
  ) {
    return res.status(400).json({
      error: 'finished faster than possible, not saved',
    });
  }

  const check = checkTimedBasicsSubmission(session, answers, nowMs, validatedClientDuration);

  if (!check.ok) {
    return res.status(check.statusCode || 400).json({
      error: check.error,
    });
  }

  // Claim the session atomically (update only where status is 'open')
  const nowIso = new Date(nowMs).toISOString();
  const { data: claimedRows, error: claimErr } = await adminSupabase
    .from('drill_sessions')
    .update({
      status: 'submitted',
      submitted_at: nowIso,
    })
    .eq('id', session.id)
    .eq('student_id', student.id)
    .eq('status', 'open')
    .select('id');

  if (claimErr || !claimedRows || claimedRows.length === 0) {
    return res.status(400).json({
      error: 'already submitted',
    });
  }

  // Today in India time (same value as today_ist())
  let entryDate = fallbackTodayIst();

  // Insert into results with the service role:
  // student_id, category_id, correct, total = attempted, time_seconds = round(used_seconds),
  // entry_date = today in India time, verified: true, source: 'site', practice_mode: mode
  const { data: insertedResult, error: insertErr } = await adminSupabase
    .from('results')
    .insert({
      student_id: student.id,
      category_id: categoryId,
      correct: check.correct,
      total: check.attempted,
      time_seconds: check.time_seconds,
      entry_date: entryDate,
      verified: true,
      source: 'site',
      practice_mode: practiceMode,
      verified_by: null,
      student_round_id: null,
    })
    .select('id')
    .single();

  if (insertErr || !insertedResult) {
    // Reopen session if insert fails
    await adminSupabase
      .from('drill_sessions')
      .update({
        status: 'open',
        submitted_at: null,
      })
      .eq('id', session.id);

    return res.status(500).json({
      error: 'Could not save your basics practice score. Please try sending again.',
    });
  }

  // Update the session with status, result_row_id, and authoritative todo credit eligibility
  const isCompletedDuration = isTimed && isPastDeadline && !isEarlyFinish;
  const earnsTodoCredit = isTodoSession && (isTimed ? isCompletedDuration : true) && check.attempted > 0;
  const updatedSettings = {
    ...(session.settings || {}),
    todo_credit: earnsTodoCredit,
    early_finish: isEarlyFinish,
    completed_duration: isCompletedDuration,
  };

  const { error: linkErr } = await adminSupabase
    .from('drill_sessions')
    .update({
      status: 'submitted',
      result_row_id: insertedResult.id,
      settings: updatedSettings,
    })
    .eq('id', session.id);

  if (linkErr) {
    // If the linkage update fails, clean up the inserted result row and revert session to open
    // so the student can retry cleanly without losing task credit or leaving orphaned scores.
    await adminSupabase.from('results').delete().eq('id', insertedResult.id);
    await adminSupabase
      .from('drill_sessions')
      .update({
        status: 'open',
        submitted_at: null,
      })
      .eq('id', session.id);

    return res.status(500).json({
      error: 'Could not record task credit linkage. Please try sending again.',
    });
  }

  if (session.settings?.challenge_day) {
    await recordChallengeResult(adminSupabase, session, student, {
      result_id: insertedResult.id,
      correct: check.correct,
      total: check.attempted,
      time_seconds: check.used_seconds ?? check.time_seconds,
    });
  }

  // Fair play: flag (never drop) unusually fast Basics runs and duel rounds.
  const fairPlayRows = await loadFairPlayThresholds(adminSupabase);
  const fairPlayAttempt = {
    kind: session.settings?.duel_id ? 'duel' : 'basics',
    key: session.activity_name || '*',
    attempted: check.attempted,
    correct: check.correct,
    usedSeconds: check.used_seconds ?? check.time_seconds,
    serverSeconds: Math.max(0, (isTimed ? Math.min(timeLimitSeconds + prepSeconds, serverElapsed) : serverElapsed) - prepSeconds),
  };
  const fairPlay = await reviewAfterSave(adminSupabase, {
    studentId: student.id,
    sourceTable: 'results',
    sourceId: insertedResult.id,
    verdict: assessFairPlay(fairPlayAttempt, fairPlayRows),
    attempt: fairPlayAttempt,
    rows: fairPlayRows,
    label: session.activity_name || 'Basics practice',
    detail: session.settings?.duel_id ? { duel_id: session.settings.duel_id } : undefined,
  });

  const duel = session.settings?.duel_id
    ? await recordDuelResult(adminSupabase, session, student, {
        correct: check.correct,
        total: check.attempted,
        time_seconds: check.used_seconds ?? check.time_seconds,
      })
    : null;

  return res.status(200).json({
    challenge: Boolean(session.settings?.challenge_day),
    duel,
    correct: check.correct,
    attempted: check.attempted,
    accuracy: check.accuracy,
    used_seconds: check.used_seconds,
    correct_per_minute: check.correct_per_minute,
    attempted_per_minute: check.attempted_per_minute,
    detail: check.detail,
    result_id: insertedResult.id,
    ...fairPlayResponse(fairPlay),
  });
}

function toIstDateStr(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function addDaysYmd(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function resolveIstPeriodBounds(periodRaw, todayIst) {
  const clean = String(periodRaw || 'week').trim().toLowerCase();
  if (clean === 'all') {
    return { startDate: '2020-01-01', endDate: todayIst };
  }
  if (clean === 'today') {
    return { startDate: todayIst, endDate: todayIst };
  }
  if (clean === 'yesterday') {
    const yest = addDaysYmd(todayIst, -1);
    return { startDate: yest, endDate: yest };
  }
  if (clean === 'week') {
    const [y, m, d] = todayIst.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay(); // 0 = Sun, 1 = Mon ...
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    const mon = addDaysYmd(todayIst, diffToMonday);
    return { startDate: mon, endDate: todayIst };
  }
  if (clean === 'month') {
    return { startDate: `${todayIst.slice(0, 7)}-01`, endDate: todayIst };
  }
  if (clean === 'year') {
    return { startDate: `${todayIst.slice(0, 4)}-01-01`, endDate: todayIst };
  }
  if (clean.startsWith('date:')) {
    const datePart = clean.slice(5).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
      throw new Error('Invalid date format.');
    }
    if (datePart < '2020-01-01') {
      throw new Error('The date cannot be before 2020-01-01.');
    }
    if (datePart > todayIst) {
      throw new Error('The date cannot be in the future.');
    }
    return { startDate: datePart, endDate: datePart };
  }
  return { startDate: '2020-01-01', endDate: todayIst };
}

function formatLeaderboardDisplayName(profile, nameMode) {
  const code = String(profile?.student_code || 'TRAINEE').trim();
  if (nameMode === 'student_code') {
    return code;
  }
  const fullName = String(profile?.full_name || '').trim();
  if (!fullName) return code;
  if (nameMode === 'full_name') {
    return fullName;
  }
  const parts = fullName.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0];
  const first = parts[0];
  const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
  return `${first} ${lastInitial}.`;
}

async function handleTaskLeaderboard({ body, student, adminSupabase, res }) {
  const taskId = String(body.task_id || '').trim();
  if (!taskId) {
    return res.status(400).json({ error: 'Task ID is required.' });
  }

  const period = String(body.period || 'week').trim();
  const scope = String(body.scope || 'level').trim().toLowerCase() === 'global' ? 'global' : 'level';
  const requestedLevel = body.level ? String(body.level).trim() : null;
  const rawLimit = Number(body.limit) || 10;
  const isAdmin = student.role === 'admin';

  // Check global leaderboard switch when a student requests global scope
  if (!isAdmin && scope === 'global') {
    try {
      const { data: globalEnabled } = await adminSupabase.rpc('global_leaderboard_enabled');
      const enabled = Array.isArray(globalEnabled) ? Boolean(globalEnabled[0]) : Boolean(globalEnabled);
      if (!enabled) {
        return res.status(400).json({ error: 'The global leaderboard is switched off.' });
      }
    } catch {
      // Allow if RPC check fails
    }
  }

  let todayIst = fallbackTodayIst();

  let bounds;
  try {
    bounds = resolveIstPeriodBounds(period, todayIst);
  } catch (boundErr) {
    return res.status(400).json({ error: boundErr.message || 'Invalid period.' });
  }

  const { data: task, error: taskErr } = await adminSupabase
    .from('daily_tasks')
    .select('id, title, section, category_id, activity_key, flash_digits, flash_count, flash_speed_ms, flash_mode, level, active')
    .eq('id', taskId)
    .single();

  if (taskErr || !task) {
    return res.status(404).json({ error: 'Daily task not found.' });
  }

  const section = String(task.section || '').trim().toLowerCase();
  if (section !== 'elements' && section !== 'flash') {
    return res.status(400).json({
      error: 'Speed ranking is available for basics, elements, and flash tasks only.',
    });
  }

  // Fetch competition rules for display name mode
  let nameMode = 'first_name_initial';
  try {
    const { data: rulesData } = await adminSupabase.rpc('competition_rules');
    const ruleRow = Array.isArray(rulesData) ? rulesData[0] : rulesData;
    if (ruleRow?.leaderboard_names) {
      nameMode = String(ruleRow.leaderboard_names).trim();
    }
  } catch {
    // Keep default first_name_initial
  }

  // Fetch caller's level when student is in 'level' scope
  let callerLevel = null;
  if (!isAdmin && scope === 'level') {
    const { data: myProf } = await adminSupabase
      .from('profiles')
      .select('level')
      .eq('id', student.id)
      .single();
    callerLevel = myProf?.level ? String(myProf.level).trim() : null;
  }

  // Fetch eligible student profiles (active = true, role = 'student', leaderboard_visible != false)
  const { data: profiles, error: profErr } = await adminSupabase
    .from('profiles')
    .select('id, student_code, full_name, level, active, leaderboard_visible, role')
    .eq('role', 'student')
    .eq('active', true);

  if (profErr || !Array.isArray(profiles)) {
    return res.status(500).json({ error: 'Could not load student profiles for leaderboard.' });
  }

  const eligibleProfiles = new Map();
  for (const p of profiles) {
    if (p.leaderboard_visible === false) continue;
    const pLevel = p.level ? String(p.level).trim() : '';
    if (!isAdmin) {
      if (scope === 'level') {
        if (callerLevel && pLevel.toLowerCase() !== callerLevel.toLowerCase()) continue;
        if (!callerLevel && pLevel) continue;
      }
    } else if (requestedLevel && requestedLevel.toLowerCase() !== 'all') {
      if (pLevel.toLowerCase() !== requestedLevel.toLowerCase()) continue;
    }
    eligibleProfiles.set(p.id, p);
  }

  if (eligibleProfiles.size === 0) {
    return res.status(200).json({ rows: [] });
  }

  const activityType = section === 'elements' ? 'element' : 'flash_anzan';
  const startIso = `${bounds.startDate}T00:00:00+05:30`;

  const { data: actRows, error: actErr } = await adminSupabase
    .from('activity_results')
    .select('id, student_id, activity_type, activity_name, correct, total, time_seconds, settings, created_at')
    .eq('activity_type', activityType)
    .gte('created_at', startIso);

  if (actErr || !Array.isArray(actRows)) {
    return res.status(500).json({ error: 'Could not load activity results for leaderboard.' });
  }

  const targetDrillKey = task.activity_key ? String(task.activity_key).trim() : '';
  const targetDrillTitle = targetDrillKey && DRILLS[targetDrillKey] ? DRILLS[targetDrillKey].title : '';

  // Group matching rows by student_id within [bounds.startDate, bounds.endDate] in IST
  const byStudent = new Map();
  for (const r of actRows) {
    if (!eligibleProfiles.has(r.student_id)) continue;
    const istDate = toIstDateStr(r.created_at);
    if (!istDate || istDate < bounds.startDate || istDate > bounds.endDate) continue;

    const settings = r.settings && typeof r.settings === 'object' ? r.settings : {};

    if (section === 'elements') {
      const rowDrill = settings.drill ? String(settings.drill).trim() : '';
      const rowName = r.activity_name ? String(r.activity_name).trim() : '';
      const matchesDrill =
        (targetDrillKey && rowDrill === targetDrillKey) ||
        (targetDrillTitle && rowName.toLowerCase() === targetDrillTitle.toLowerCase());
      if (!matchesDrill) continue;
    } else if (section === 'flash') {
      if (task.flash_digits !== null && task.flash_digits !== undefined) {
        if (Number(settings.digits) !== Number(task.flash_digits)) continue;
      }
      if (task.flash_count !== null && task.flash_count !== undefined) {
        if (Number(settings.count) !== Number(task.flash_count)) continue;
      }
      if (task.flash_speed_ms !== null && task.flash_speed_ms !== undefined) {
        if (Number(settings.speed_ms) !== Number(task.flash_speed_ms)) continue;
      }
      if (task.flash_mode !== null && task.flash_mode !== undefined && String(task.flash_mode).trim()) {
        if (String(settings.mode || '').trim() !== String(task.flash_mode).trim()) continue;
      }
    }

    if (!byStudent.has(r.student_id)) {
      byStudent.set(r.student_id, []);
    }
    byStudent.get(r.student_id).push(r);
  }

  const summaries = [];
  for (const [stuId, rows] of byStudent.entries()) {
    const prof = eligibleProfiles.get(stuId);
    if (!prof || rows.length === 0) continue;

    if (section === 'elements') {
      let bestRow = null;
      let bestPerMin = -1;
      for (const r of rows) {
        const corr = Math.max(0, Number(r.correct) || 0);
        const tot = Math.max(corr, Number(r.total) || 0);
        const sec = Math.max(1, Number(r.time_seconds) || 1);
        const cpm = Math.round(((corr * 60) / sec) * 10) / 10;
        if (!bestRow) {
          bestRow = { corr, tot, sec };
          bestPerMin = cpm;
        } else {
          const bestWrong = bestRow.tot - bestRow.corr;
          const currWrong = tot - corr;
          if (
            cpm > bestPerMin ||
            (cpm === bestPerMin && corr > bestRow.corr) ||
            (cpm === bestPerMin && corr === bestRow.corr && currWrong < bestWrong) ||
            (cpm === bestPerMin && corr === bestRow.corr && currWrong === bestWrong && sec < bestRow.sec)
          ) {
            bestRow = { corr, tot, sec };
            bestPerMin = cpm;
          }
        }
      }
      if (bestRow) {
        summaries.push({
          student_id: stuId,
          profile: prof,
          best_per_minute: bestPerMin,
          correct: bestRow.corr,
          attempted: bestRow.tot,
          seconds: bestRow.sec,
          attempts: rows.length,
        });
      }
    } else if (section === 'flash') {
      const totalTries = rows.length;
      let totalCorrect = 0;
      let bestCorrectSec = null;
      let bestAnySec = null;
      for (const r of rows) {
        const corr = Math.max(0, Number(r.correct) || 0);
        const sec = Math.max(1, Number(r.time_seconds) || 1);
        totalCorrect += corr;
        if (bestAnySec === null || sec < bestAnySec) {
          bestAnySec = sec;
        }
        if (corr > 0 && (bestCorrectSec === null || sec < bestCorrectSec)) {
          bestCorrectSec = sec;
        }
      }
      const chosenSec = bestCorrectSec !== null ? bestCorrectSec : (bestAnySec || 1);
      const bestPerMin =
        bestCorrectSec !== null
          ? Math.round((60 / bestCorrectSec) * 10) / 10
          : 0;

      summaries.push({
        student_id: stuId,
        profile: prof,
        best_per_minute: bestPerMin,
        correct: totalCorrect,
        attempted: totalTries,
        seconds: chosenSec,
        attempts: totalTries,
      });
    }
  }

  summaries.sort((a, b) => {
    if (b.best_per_minute !== a.best_per_minute) return b.best_per_minute - a.best_per_minute;
    if (b.correct !== a.correct) return b.correct - a.correct;
    const aWrong = a.attempted - a.correct;
    const bWrong = b.attempted - b.correct;
    if (aWrong !== bWrong) return aWrong - bWrong;
    if (a.seconds !== b.seconds) return a.seconds - b.seconds;
    return String(a.profile.student_code || '').localeCompare(String(b.profile.student_code || ''));
  });

  const ranked = summaries.map((item, idx) => ({
    rank: idx + 1,
    student_id: isAdmin ? item.student_id : null,
    display_name: formatLeaderboardDisplayName(item.profile, nameMode),
    level: item.profile.level || null,
    best_per_minute: item.best_per_minute,
    correct: item.correct,
    attempted: item.attempted,
    seconds: item.seconds,
    attempts: item.attempts,
    is_me: !isAdmin && item.student_id === student.id,
  }));

  if (isAdmin) {
    const cap = Math.min(200, Math.max(1, rawLimit));
    return res.status(200).json({ rows: ranked.slice(0, cap) });
  }

  const topLimit = Math.min(10, Math.max(1, rawLimit));
  const topRows = ranked.slice(0, topLimit);
  const ownRow = ranked.find((r) => r.is_me);
  if (ownRow && !topRows.some((r) => r.is_me)) {
    topRows.push(ownRow);
  }

  return res.status(200).json({ rows: topRows });
}

