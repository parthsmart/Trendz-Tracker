/**
 * Vercel Serverless Function: POST /api/memoriad
 *
 * Server-authoritative Memoriad competition practice endpoint:
 * - Authenticates active students via `verifyStudentCaller(req)`
 * - Rate-limits `start` to at most 60 sessions per hour per student
 * - `start`: validates module & settings, generates questions & expected answers,
 *   stores session in `public.drill_sessions` (`activity_type = 'memoriad'`),
 *   and returns display questions ONLY (never `expected`).
 * - `submit`: loads student's own open session, checks 3-hour expiry, computes
 *   `used_seconds = max(0, (now - started_at) - concentration_seconds)`, checks
 *   plausibility, atomically claims the session (`status = 'open' -> 'submitted'`),
 *   saves non-zero attempts to `public.activity_results` via the service role,
 *   and returns the evaluation + `used_seconds` rounded to 2 decimal places.
 * - Never logs answers, expected answers, or auth tokens.
 */

import { getDrillServerClient, verifyStudentCaller } from './_supabaseAdmin.js';
import { assessFairPlay, loadFairPlayThresholds, reviewAfterSave } from './_fairPlay.js';
import { resolveAndValidateDailyTask } from './_dailyTasks.js';
import { resolveAndValidateHomework } from './_homework.js';
import {
  isMemoriadAllowed,
  fetchStudentEffectiveAccess,
} from '../js/studentAccess.js';
import {
  MODULES,
  validateMemoriadSettings,
  generateMemoriadSet,
  buildMemoriadStartResponse,
  evaluateMemoriadSubmission,
  computeMemoriadExpiresAtMs,
  computeMemoriadUsedSeconds,
  validateFinishedBy,
  getMemoriadTimeLimit,
  computeOfficialPoints,
} from './_memoriad.js';

const RATE_LIMIT_PER_HOUR = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed. Use POST.' });
  }

  let student;
  try {
    student = req._testStudent || (await verifyStudentCaller(req, { allowStaff: true }));
  } catch (authErr) {
    const code = authErr?.statusCode || 401;
    return res.status(code).json({
      error: authErr?.message || 'Please sign in as an active student to continue.',
    });
  }

  let adminClient;
  try {
    adminClient = req._testAdminSupabase || getDrillServerClient(student);
  } catch {
    return res.status(500).json({
      error: 'Server database configuration is missing. Please contact your teacher.',
    });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';

  try {
    if (action === 'start') {
      return await handleStart(body, student, adminClient, res);
    }
    if (action === 'submit') {
      return await handleSubmit(body, student, adminClient, res);
    }
    return res.status(400).json({
      error: 'Invalid action. Expected "start" or "submit".',
    });
  } catch {
    return res.status(500).json({
      error: 'An unexpected server error occurred. Please try again.',
    });
  }
}

async function handleStart(body, student, adminClient, res) {
  const moduleKey = typeof body.module === 'string' ? body.module.trim().toLowerCase() : '';
  if (!moduleKey || !MODULES[moduleKey] || MODULES[moduleKey].comingSoon) {
    return res.status(400).json({ error: 'This competition module is not available yet.' });
  }

  // Rate limit: at most 60 starts per hour per student
  const oneHourAgoIso = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const { count: recentCount, error: countError } = await adminClient
    .from('drill_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('student_id', student.id)
    .eq('activity_type', 'memoriad')
    .gte('started_at', oneHourAgoIso);

  if (countError) {
    return res.status(500).json({
      error: 'Could not verify practice rate limit. Please try again.',
    });
  }

  if ((recentCount || 0) >= RATE_LIMIT_PER_HOUR) {
    return res.status(429).json({
      error: 'You have started 60 practice sets in the last hour. Please take a short break and try again soon.',
    });
  }

  // Validate daily task assignment if provided (before generating questions)
  const todoTaskId = body.todo_task_id;
  const taskRes = await resolveAndValidateDailyTask(
    adminClient,
    todoTaskId,
    student,
    'memoriad',
    moduleKey
  );
  if (!taskRes.ok) {
    return res.status(taskRes.statusCode || 400).json({ error: taskRes.error });
  }
  const validatedTask = taskRes.task;

  // Validate homework assignment if provided (before generating questions)
  const homeworkId = body.homework_id;
  const hwRes = await resolveAndValidateHomework(
    adminClient,
    homeworkId,
    student,
    'memoriad',
    moduleKey
  );
  if (!hwRes.ok) {
    return res.status(hwRes.statusCode || 400).json({ error: hwRes.error });
  }
  const validatedHomework = hwRes.homework;

  // Authoritatively derive settings: assigned homework and task settings strictly override conflicting client inputs
  const rawClientSettings = body.settings && typeof body.settings === 'object' ? { ...body.settings } : {};
  let authoritativeSettings = { ...rawClientSettings };

  if (validatedTask?.settings && typeof validatedTask.settings === 'object') {
    authoritativeSettings = { ...authoritativeSettings, ...validatedTask.settings };
  }

  if (validatedHomework?.settings && typeof validatedHomework.settings === 'object') {
    authoritativeSettings = { ...authoritativeSettings, ...validatedHomework.settings };
  }

  // Support date_count -> dates mapping for calendar module
  if (authoritativeSettings.date_count !== undefined && authoritativeSettings.dates === undefined) {
    authoritativeSettings.dates = authoritativeSettings.date_count;
  }

  const validation = validateMemoriadSettings(moduleKey, authoritativeSettings);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }

  // Validate student practice access for free practice
  if (!validatedTask && !validatedHomework) {
    const accessRes = await fetchStudentEffectiveAccess(student.id, { supabase: adminClient });
    if (!accessRes || accessRes.ok === false) {
      return res.status(503).json({
        error: accessRes?.error || 'Failed to verify practice access. Please try again.',
        code: 'PRACTICE_ACCESS_LOOKUP_FAILED',
      });
    }
    if (accessRes?.settings?.memoriad) {
      const datesParam = moduleKey === 'calendar' ? (validation.settings?.dates ?? 125) : null;
      if (!isMemoriadAllowed(moduleKey, datesParam, accessRes.settings.memoriad)) {
        return res.status(403).json({
          error: 'This competition module or variant is not permitted for your practice access.',
          code: 'PRACTICE_ACCESS_RESTRICTED',
        });
      }
    }
  }

  let finalTimeLimit = getMemoriadTimeLimit(moduleKey, validation.settings);
  if (validatedTask && validatedTask.duration_seconds > 0) {
    finalTimeLimit = validatedTask.duration_seconds;
  } else if (validatedHomework && validatedHomework.duration_seconds > 0) {
    finalTimeLimit = validatedHomework.duration_seconds;
  }

  const generated = generateMemoriadSet(moduleKey, validation.settings);

  const nowMs = Date.now();
  const startedAtIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(
    nowMs + (generated.settings.concentration_seconds + finalTimeLimit + 30) * 1000
  ).toISOString();

  const sessionSettings = {
    module: generated.module,
    ...generated.settings,
    time_limit_seconds: finalTimeLimit,
    duration_seconds: finalTimeLimit,
    is_todo: Boolean(validatedTask),
    todo_task_id: validatedTask ? validatedTask.id : null,
    todo_section: validatedTask ? 'memoriad' : null,
    todo_activity_key: validatedTask ? moduleKey : null,
    homework_id: validatedHomework ? validatedHomework.id : null,
  };

  const { data: sessionRow, error: insertError } = await adminClient
    .from('drill_sessions')
    .insert({
      student_id: student.id,
      activity_type: 'memoriad',
      activity_name: generated.title,
      settings: sessionSettings,
      questions: generated.questions,
      expected: generated.expected,
      min_seconds: 1,
      started_at: startedAtIso,
      expires_at: expiresAtIso,
      status: 'open',
    })
    .select('id')
    .single();

  if (insertError || !sessionRow) {
    return res.status(500).json({
      error: 'Could not start the competition practice session. Please try again.',
    });
  }

  if (validatedHomework) {
    const { error: bindErr } = await adminClient.rpc('bind_homework_session', {
      p_assignment_id: validatedHomework.id,
      p_session_id: sessionRow.id,
    });
    if (bindErr) {
      await adminClient.from('drill_sessions').delete().eq('id', sessionRow.id);
      return res.status(400).json({
        error: `Could not link competition session to homework: ${bindErr.message || 'Linking failed'}`,
        code: 'HOMEWORK_LINK_FAILED',
      });
    }
  }

  return res.status(200).json(
    buildMemoriadStartResponse({
      session_id: sessionRow.id,
      module: generated.module,
      title: generated.title,
      questions: generated.questions,
      settings: sessionSettings,
      time_limit_seconds: finalTimeLimit,
      duration_seconds: finalTimeLimit,
    })
  );
}

async function handleSubmit(body, student, adminClient, res) {
  const sessionId = typeof body.session_id === 'string' ? body.session_id.trim() : '';
  const rawAnswers = body.answers;

  if (!sessionId) {
    return res.status(400).json({ error: 'Missing session_id.' });
  }
  if (!Array.isArray(rawAnswers)) {
    return res.status(400).json({ error: 'Answers must be provided as an array.' });
  }
  const finishedCheck = validateFinishedBy(body.finished_by);
  if (!finishedCheck.ok) {
    return res.status(400).json({ error: finishedCheck.error });
  }
  const finishedBy = finishedCheck.finishedBy;

  // Load the student's own session
  const { data: session, error: sessionErr } = await adminClient
    .from('drill_sessions')
    .select(
      'id, student_id, activity_type, activity_name, settings, questions, expected, started_at, expires_at, status'
    )
    .eq('id', sessionId)
    .eq('student_id', student.id)
    .eq('activity_type', 'memoriad')
    .maybeSingle();

  if (sessionErr || !session) {
    return res.status(404).json({
      error: 'Practice session not found.',
    });
  }

  if (session.status !== 'open') {
    return res.status(409).json({
      error: 'This practice session has already been submitted.',
    });
  }

  const nowMs = Date.now();
  const expiresAtMs = new Date(session.expires_at).getTime();
  if (Number.isFinite(expiresAtMs) && nowMs > expiresAtMs) {
    await adminClient
      .from('drill_sessions')
      .update({ status: 'expired' })
      .eq('id', session.id)
      .eq('status', 'open');

    return res.status(410).json({
      error: 'Time is up — this practice session has expired. Please start a new try.',
    });
  }

  const moduleKey =
    session.settings?.module ||
    (session.activity_name === MODULES.calendar.title
      ? 'calendar'
      : session.activity_name === MODULES.multiplications.title
        ? 'multiplications'
        : session.activity_name === MODULES.square_roots.title
          ? 'square_roots'
          : session.activity_name === MODULES.division.title
            ? 'division'
            : 'additions');

  const isTodoSession = Boolean(session.settings?.is_todo || session.settings?.todo_task_id);
  const startedAtMs = new Date(session.started_at).getTime();
  const concentrationSeconds = Number(session.settings?.concentration_seconds) || 0;
  const timeLimit =
    Number(session.settings?.time_limit_seconds) ||
    Number(session.settings?.duration_seconds) ||
    getMemoriadTimeLimit(moduleKey, session.settings);

  const nominalDeadlineMs = startedAtMs + (concentrationSeconds + timeLimit) * 1000;
  // Authoritative server deadline check exclusively (client finishedBy is informational only)
  const isPastDeadline = Number.isFinite(startedAtMs) && nowMs >= nominalDeadlineMs;

  // Reject early manual submission for assigned Daily Tasks when questions remain unanswered
  // (Client finished_by: 'time_up' cannot bypass this before the authoritative server deadline)
  const attemptedCount = rawAnswers.filter(
    (a) => a !== null && a !== undefined && String(a).trim() !== ''
  ).length;
  const questionsTotal = Array.isArray(session.questions) ? session.questions.length : 0;
  if (isTodoSession && !isPastDeadline && attemptedCount < questionsTotal) {
    return res.status(400).json({
      error: 'All questions must be answered to submit an assigned Daily Task before the deadline.',
    });
  }

  const serverElapsed = Number.isFinite(startedAtMs)
    ? Math.max(0, (nowMs - startedAtMs) / 1000 - concentrationSeconds)
    : timeLimit;
  const clientDuration = Number(body.duration_seconds ?? body.client_duration_seconds);

  const isComplete = questionsTotal > 0 && attemptedCount === questionsTotal;
  const hasValidEarlyClientDuration =
    Number.isFinite(clientDuration) && clientDuration > 0 && clientDuration < timeLimit;

  let usedSeconds;
  if (hasValidEarlyClientDuration && (isComplete || (!isTodoSession && !isPastDeadline))) {
    // Preserves early finish solving duration even if delivery or retry arrives after deadline
    usedSeconds = Math.min(timeLimit, Math.min(serverElapsed, clientDuration));
  } else if (isPastDeadline) {
    // If deadline was reached without an early complete finish, duration is the nominal round limit
    usedSeconds = timeLimit;
  } else if (Number.isFinite(clientDuration) && clientDuration > 0) {
    // Finished early: client solving time is capped at timeLimit and total serverElapsed
    usedSeconds = Math.min(timeLimit, Math.min(serverElapsed, clientDuration));
  } else {
    usedSeconds = computeMemoriadUsedSeconds(
      startedAtMs,
      nowMs,
      concentrationSeconds,
      moduleKey,
      session.settings
    );
  }

  const evalResult = evaluateMemoriadSubmission(
    {
      module: moduleKey,
      questions: session.questions,
      expected: session.expected,
      settings: session.settings,
    },
    rawAnswers,
    usedSeconds
  );

  if (!evalResult.ok) {
    return res.status(400).json({ error: evalResult.error });
  }

  const { evaluation } = evalResult;
  const submittedAtIso = new Date(nowMs).toISOString();

  // Claim the session atomically (update only where status is 'open')
  const { data: claimedRows, error: claimErr } = await adminClient
    .from('drill_sessions')
    .update({
      status: 'submitted',
      submitted_at: submittedAtIso,
    })
    .eq('id', session.id)
    .eq('student_id', student.id)
    .eq('status', 'open')
    .select('id');

  if (claimErr || !Array.isArray(claimedRows) || claimedRows.length === 0) {
    return res.status(409).json({
      error: 'This practice session has already been submitted.',
    });
  }

  // Handle 0 attempts
  if (evaluation.attempted === 0) {
    if (isTodoSession && isPastDeadline) {
      // Persist empty expiry attempt with total = 0, earning 0 credit
      const emptySettings = {
        session_id: session.id,
        module: moduleKey,
        questions: evaluation.questions_total,
        attempted: 0,
        correct: 0,
        wrong: 0,
        score: 0,
        used_seconds: usedSeconds,
        concentration_seconds: concentrationSeconds,
        finished_by: finishedBy,
        is_todo: true,
        todo_task_id: session.settings?.todo_task_id,
        empty_expiry: true,
      };

      const { data: resultRow } = await adminClient
        .from('activity_results')
        .insert({
          student_id: student.id,
          activity_type: 'memoriad',
          activity_name: session.activity_name,
          correct: 0,
          total: 0,
          time_seconds: usedSeconds,
          settings: emptySettings,
        })
        .select('id')
        .single();

      if (resultRow) {
        await adminClient
          .from('drill_sessions')
          .update({ result_id: resultRow.id })
          .eq('id', session.id);
      }

      return res.status(200).json({
        ...evaluation,
        used_seconds: usedSeconds,
        finished_by: finishedBy,
        saved: true,
        total: 0,
        result_id: resultRow?.id || null,
        empty_expiry: true,
        message: 'Attempt saved. No questions were answered, so this round earned no Daily To-do credit.',
      });
    }

    return res.status(200).json({
      ...evaluation,
      used_seconds: usedSeconds,
      finished_by: finishedBy,
      saved: false,
      result_id: null,
      message: 'No questions were attempted, so no score was saved.',
    });
  }

  const resultSettings = {
    session_id: session.id,
    module: moduleKey,
    questions: evaluation.questions_total,
    attempted: evaluation.attempted,
    correct: evaluation.correct,
    wrong: evaluation.wrong,
    score: evaluation.score,
    used_seconds: usedSeconds,
    concentration_seconds: concentrationSeconds,
    finished_by: finishedBy,
  };
  if (moduleKey === 'calendar') {
    resultSettings.dates = Number(session.settings?.dates) || evaluation.questions_total;
  }
  if (moduleKey === 'square_roots') {
    resultSettings.digits_total = Number(evaluation.digits_total) || 0;
  }
  // Digit level and layout (multiplications / square_roots / division) for history and records.
  for (const levelKey of ['digits', 'dividend_digits', 'divisor_digits', 'layout']) {
    if (session.settings?.[levelKey] !== undefined) resultSettings[levelKey] = session.settings[levelKey];
  }
  // Official Memoriad points: score x T / t, t = T unless every task was done early
  // (all correct for exact-answer modules, all answered for square roots).
  if (moduleKey !== 'calendar') {
    const allDone =
      moduleKey === 'square_roots'
        ? evaluation.attempted === evaluation.questions_total
        : evaluation.correct === evaluation.questions_total;
    resultSettings.time_limit_seconds = timeLimit;
    resultSettings.official_points = computeOfficialPoints(
      evaluation.score,
      timeLimit,
      usedSeconds,
      allDone
    );
  }

  const { data: resultRow, error: resultErr } = await adminClient
    .from('activity_results')
    .insert({
      student_id: student.id,
      activity_type: 'memoriad',
      activity_name: evaluation.title,
      correct: evaluation.correct,
      total: evaluation.attempted,
      time_seconds: Math.round(usedSeconds),
      settings: resultSettings,
    })
    .select('id')
    .single();

  if (resultErr || !resultRow) {
    // Reopen session so a transient DB error lets the student retry
    await adminClient
      .from('drill_sessions')
      .update({ status: 'open', submitted_at: null })
      .eq('id', session.id);

    return res.status(500).json({
      error: 'Could not save your competition practice result. Please try submitting again.',
    });
  }

  await adminClient
    .from('drill_sessions')
    .update({ result_id: resultRow.id })
    .eq('id', session.id);

  // Fair play: a run much faster than the thresholds, or whose browser time is far below the
  // server clock, is saved and sent to a teacher for a quick check (never dropped).
  const fairPlayRows = await loadFairPlayThresholds(adminClient);
  const fairPlayLevel =
    moduleKey === 'division' ? session.settings?.dividend_digits : session.settings?.digits;
  const fairPlayAttempt = {
    kind: 'memoriad',
    key: moduleKey,
    level: fairPlayLevel ?? '*',
    attempted: evaluation.attempted,
    correct: evaluation.correct,
    usedSeconds,
    serverSeconds: Math.min(timeLimit, serverElapsed),
  };
  const fairPlay = await reviewAfterSave(adminClient, {
    studentId: student.id,
    sourceTable: 'activity_results',
    sourceId: resultRow.id,
    verdict: assessFairPlay(fairPlayAttempt, fairPlayRows),
    attempt: fairPlayAttempt,
    rows: fairPlayRows,
    label: evaluation.title,
    detail: { official_points: resultSettings.official_points ?? null },
  });

  return res.status(200).json({
    ...evaluation,
    ...(fairPlay.under_review ? { under_review: true, review_message: fairPlay.message } : {}),
    official_points: resultSettings.official_points ?? null,
    time_limit_seconds: timeLimit,
    total: evaluation.attempted,
    used_seconds: usedSeconds,
    finished_by: finishedBy,
    saved: true,
    result_id: resultRow.id,
    activity_row: {
      id: resultRow.id,
      student_id: student.id,
      activity_type: 'memoriad',
      activity_name: evaluation.title,
      correct: evaluation.correct,
      total: evaluation.attempted,
      time_seconds: Math.round(usedSeconds),
      settings: resultSettings,
      created_at: submittedAtIso,
    },
    message: 'Saved to your scores.',
  });
}
