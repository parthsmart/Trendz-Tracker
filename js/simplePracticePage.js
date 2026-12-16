/**
 * Trendz Tracker — Simple page controller (js/simplePracticePage.js)
 *
 * /pages/simple.html: no-formula sums (1D 4R, 2D 2R, 3D 2R), tables dodging
 * (2 to 9), advanced mixed tables (2–5, 2–9) and division (the same tables
 * turned round, as "18 ÷ 2 = _" or "2 × _ = 18").
 * - Practice online: a timed round like Basics (30 s, 1, 2 or 5 minutes, or an
 *   unlimited stopwatch) with as many questions as the student can answer.
 *   Answers are not checked during the round; they are marked at the end and
 *   the score is saved then. When time runs out, the question on screen is not
 *   counted.
 * - Log offline score: correct, questions, optional time and date (last 7 days).
 * The activities shown follow the student's practice access (simple_practice key).
 */

import { requireAuth } from './guard.js';
import { PRACTICE_PAGE_ROLES } from './roles.js';
import { isDemoMode, DemoDB } from './demoDb.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { fetchStudentEffectiveAccess } from './studentAccess.js';
import { formatSecondsToMMSS, parseTimeToSeconds } from './timeUtils.js';
import { showToast } from './toast.js';
import { practiceStarted, practiceEnded } from './feedback.js';
import { logSkillAnswers } from './skillData.js';
import {
  SIMPLE_GROUPS,
  SIMPLE_LIMITS,
  SIMPLE_TIME_MODES,
  SIMPLE_DEFAULT_TIME_KEY,
  DIVISION_FORMATS,
  DIVISION_DEFAULT_FORMAT,
  normalizeDivisionFormat,
  formatSimpleSolution,
  allowedSimpleActivities,
  bestSimpleByActivity,
  checkSimpleAnswer,
  formatSimpleQuestion,
  generateSimplePracticeQuestion,
  getSimpleActivity,
  getSimpleTimeMode,
  markSimpleRound,
  parseSimpleAnswer,
  simpleActivityLabel,
} from './simplePractice.js';
import {
  deleteSimpleResult,
  fetchSimpleToday,
  listSimpleResults,
  saveSimpleResult,
} from './simplePracticeData.js';

const STORAGE_KEY = 'trendz_simple_practice_choice_v1';

const state = {
  profile: null,
  supabase: null,
  isDemo: false,
  rule: null,
  activities: [],
  activityKey: null,
  timeKey: SIMPLE_DEFAULT_TIME_KEY,
  divFormat: DIVISION_DEFAULT_FORMAT,
  today: null,
  rows: [],
  run: null,
  tab: 'online',
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clock(seconds) {
  return formatSecondsToMMSS(Math.max(0, Math.round(seconds))) || '0:00';
}

/* ------------------------------------------------------------- choices */

function loadChoice() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && state.activities.some((a) => a.key === saved.activityKey)) state.activityKey = saved.activityKey;
    if (saved && SIMPLE_TIME_MODES.some((m) => m.key === saved.timeKey)) state.timeKey = saved.timeKey;
    if (saved) state.divFormat = normalizeDivisionFormat(saved.divFormat);
  } catch {
    // ignore
  }
  if (!state.activityKey) state.activityKey = state.activities[0]?.key || null;
}

function saveChoice() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ activityKey: state.activityKey, timeKey: state.timeKey, divFormat: state.divFormat }));
  } catch {
    // ignore
  }
}

function renderActivityGroups() {
  const html = SIMPLE_GROUPS.map((group) => {
    const items = state.activities.filter((a) => a.group === group.key);
    if (items.length === 0) return '';
    const chips = items
      .map(
        (a) => `
          <label class="simple-chip">
            <input type="radio" name="simple-activity" value="${escapeHtml(a.key)}" ${a.key === state.activityKey ? 'checked' : ''} />
            <span>${escapeHtml(a.short && a.group !== 'advanced' ? a.short : a.label)}</span>
          </label>`
      )
      .join('');
    return `
      <div class="simple-group" role="radiogroup" aria-label="${escapeHtml(group.label)}">
        <span class="simple-label">${escapeHtml(group.label)}</span>
        <p class="simple-group-hint">${escapeHtml(group.hint)}</p>
        <div class="simple-chips">${chips}</div>
      </div>`;
  }).join('');
  $('simple-activity-groups').innerHTML = html;
}

function renderDivisionFormats() {
  $('simple-div-format-choices').innerHTML = DIVISION_FORMATS.map(
    (f) => `
      <label class="simple-chip">
        <input type="radio" name="simple-div-format" value="${f.key}" ${f.key === state.divFormat ? 'checked' : ''} />
        <span class="num">${escapeHtml(f.label)}</span>
      </label>`
  ).join('');
  syncDivisionFormatVisibility();
}

/** The format picker shows only when a division practice is chosen. */
function syncDivisionFormatVisibility() {
  const wrap = $('simple-div-format');
  if (wrap) wrap.hidden = getSimpleActivity(state.activityKey)?.kind !== 'division';
}

function renderTimeChoices() {
  $('simple-time-choices').innerHTML = SIMPLE_TIME_MODES.map(
    (m) => `
      <label class="simple-chip">
        <input type="radio" name="simple-time" value="${m.key}" ${m.key === state.timeKey ? 'checked' : ''} />
        <span>${escapeHtml(m.label)}</span>
      </label>`
  ).join('');
}

function setTab(tab) {
  if (state.run && !state.run.done && tab !== 'online') return;
  state.tab = tab;
  $('tab-online').setAttribute('aria-selected', String(tab === 'online'));
  $('tab-offline').setAttribute('aria-selected', String(tab === 'offline'));
  $('panel-online').hidden = tab !== 'online';
  $('panel-offline').hidden = tab !== 'offline';
  $('simple-stage').style.display = tab === 'online' ? '' : 'none';
  if (tab === 'offline') {
    $('offline-date').value = $('offline-date').value || state.today;
    $('offline-correct').focus();
  }
}

/* -------------------------------------------------------------- online */

function showStage(name) {
  $('stage-idle').hidden = name !== 'idle';
  $('stage-play').hidden = name !== 'play';
  $('stage-result').hidden = name !== 'result';
}

function setPickerDisabled(disabled) {
  document
    .querySelectorAll('input[name="simple-activity"], input[name="simple-time"], input[name="simple-div-format"], #btn-simple-start, #tab-offline')
    .forEach((el) => {
      el.disabled = disabled;
    });
}

function renderQuestion() {
  const run = state.run;
  const q = run.question;
  const el = $('play-question');
  if (q.kind === 'sum') {
    el.className = 'simple-question num is-sum';
    el.innerHTML = q.numbers
      .map((n) => `<div class="${n < 0 ? 'is-minus' : ''}">${n < 0 ? '−' : ''}${Math.abs(n)}</div>`)
      .join('');
    el.setAttribute('aria-label', formatSimpleQuestion(q));
  } else if (q.kind === 'division') {
    el.className = 'simple-question num';
    el.textContent = q.format === 'missing' ? `${q.b} × _ = ${q.a}` : `${q.a} ÷ ${q.b} = _`;
    el.setAttribute('aria-label', q.format === 'missing' ? `${q.b} times what equals ${q.a}` : `${q.a} divided by ${q.b}`);
  } else {
    el.className = 'simple-question num';
    el.textContent = `${q.a} × ${q.b}`;
    el.removeAttribute('aria-label');
  }
  $('play-progress').textContent = `Answered ${run.attempts.length}`;
  run.shownAt = performance.now();
  $('play-answer').value = '';
  $('play-answer').focus();
}

function elapsedSeconds(run) {
  return (performance.now() - run.startedAt) / 1000;
}

function tickClock() {
  const run = state.run;
  if (!run || run.done) return;
  const elapsed = elapsedSeconds(run);
  if (run.seconds) {
    const left = run.seconds - elapsed;
    $('play-clock').textContent = clock(Math.ceil(Math.max(0, left)));
    $('play-time-fill').style.width = `${Math.min(100, (elapsed / run.seconds) * 100)}%`;
    if (left <= 0) finishRun();
  } else {
    $('play-clock').textContent = clock(elapsed);
    if (elapsed >= SIMPLE_LIMITS.maxSeconds) finishRun();
  }
}

function startRun() {
  const activity = getSimpleActivity(state.activityKey);
  if (!activity) {
    showToast('error', 'Choose a practice first.');
    return;
  }
  saveChoice();
  const mode = getSimpleTimeMode(state.timeKey);
  const format = activity.kind === 'division' ? normalizeDivisionFormat(state.divFormat) : null;
  state.run = {
    activity,
    mode,
    format,
    seconds: mode.seconds,
    attempts: [],
    question: generateSimplePracticeQuestion(activity, { format }),
    startedAt: performance.now(),
    timer: setInterval(tickClock, 250),
    done: false,
  };
  $('play-title').textContent = `${simpleActivityLabel(activity.key)} · ${mode.label}`;
  $('play-feedback').textContent = '';
  $('play-clock').textContent = mode.seconds ? clock(mode.seconds) : '0:00';
  $('play-time-bar').hidden = !mode.seconds;
  $('play-time-fill').style.width = '0%';
  setPickerDisabled(true);
  showStage('play');
  practiceStarted('practice');
  renderQuestion();
}

/** Records the answer (or a skip) without checking it, then shows the next question. */
function answerCurrent(raw, skipped = false) {
  const run = state.run;
  if (!run || run.done) return;
  if (!skipped && parseSimpleAnswer(raw) === null) {
    $('play-feedback').textContent = 'Type a number, or press Skip.';
    return;
  }
  $('play-feedback').textContent = '';
  run.attempts.push({
    question: run.question,
    given: skipped ? null : String(raw).trim(),
    ms: skipped || !run.shownAt ? null : Math.round(performance.now() - run.shownAt),
  });
  run.question = generateSimplePracticeQuestion(run.activity, { previous: run.question, format: run.format });
  renderQuestion();
}

async function finishRun() {
  const run = state.run;
  if (!run || run.done) return;
  run.done = true;
  clearInterval(run.timer);
  practiceEnded();
  const limit = run.seconds || SIMPLE_LIMITS.maxSeconds;
  const seconds = Math.min(limit, Math.round(elapsedSeconds(run)));
  const marked = markSimpleRound(run.attempts.slice(0, SIMPLE_LIMITS.maxTotal));
  logSkillAnswers('simple', run.attempts.slice(0, SIMPLE_LIMITS.maxTotal).map((a) => ({
    question: a.question,
    correct: a.given !== null && checkSimpleAnswer(a.question, a.given),
    ms: a.ms,
  })));
  const answered = marked.total;

  setPickerDisabled(false);
  showStage('result');
  $('result-title').textContent = `${simpleActivityLabel(run.activity.key)} · ${run.mode.label}`;
  $('result-correct').textContent = String(marked.correct);
  $('result-total').textContent = String(answered);
  $('result-accuracy').textContent = answered ? `${Math.round((marked.correct / answered) * 100)}%` : '–';
  $('result-time').textContent = clock(seconds);

  const wrong = marked.wrong.slice(0, 100);
  $('result-review-wrap').hidden = wrong.length === 0;
  $('result-review').innerHTML = wrong
    .map(
      (w) =>
        `<li><span class="num">${escapeHtml(formatSimpleSolution(w.question))}</span> <span style="color: var(--text-muted);">(you: ${escapeHtml(w.given)})</span></li>`
    )
    .join('');

  if (answered === 0) {
    $('result-saved').textContent = 'No questions answered, so nothing was saved.';
    return;
  }
  $('result-saved').textContent = 'Saving your score...';
  try {
    await saveSimpleResult(
      state.profile.id,
      {
        activity_key: run.activity.key,
        source: 'online',
        correct: marked.correct,
        total: answered,
        time_seconds: seconds,
        practiced_on: state.today,
      },
      { supabase: state.supabase, isDemo: state.isDemo, todayIST: state.today, rule: state.rule }
    );
    $('result-saved').textContent = 'This score was saved to My Simple scores.';
    await refreshHistory();
  } catch (err) {
    $('result-saved').textContent = `Could not save this score: ${err.message}`;
  }
}

/* ------------------------------------------------------------- offline */

async function saveOffline(event) {
  event.preventDefault();
  const errorEl = $('offline-error');
  errorEl.style.display = 'none';
  const timeRaw = $('offline-time').value.trim();
  let time = null;
  if (timeRaw) {
    time = parseTimeToSeconds(timeRaw);
    if (time === null) {
      errorEl.textContent = 'Write the time as mm:ss, for example 2:30.';
      errorEl.style.display = 'block';
      return;
    }
  }
  const btn = $('btn-offline-save');
  btn.disabled = true;
  try {
    await saveSimpleResult(
      state.profile.id,
      {
        activity_key: state.activityKey,
        source: 'offline',
        correct: $('offline-correct').value === '' ? NaN : Number($('offline-correct').value),
        total: $('offline-total').value === '' ? NaN : Number($('offline-total').value),
        time_seconds: time,
        practiced_on: $('offline-date').value || state.today,
      },
      { supabase: state.supabase, isDemo: state.isDemo, todayIST: state.today, rule: state.rule }
    );
    showToast('success', `${simpleActivityLabel(state.activityKey)} score saved.`);
    $('offline-correct').value = '';
    $('offline-total').value = '';
    $('offline-time').value = '';
    saveChoice();
    await refreshHistory();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.style.display = 'block';
  } finally {
    btn.disabled = false;
  }
}

/* ------------------------------------------------------------- history */

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function minBackdate() {
  const d = new Date(`${state.today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - SIMPLE_LIMITS.backdateDays);
  return d.toISOString().slice(0, 10);
}

function renderHistory() {
  const rows = state.rows;
  const best = bestSimpleByActivity(rows);
  const bestHtml = state.activities
    .filter((a) => best.has(a.key))
    .map((a) => {
      const r = best.get(a.key);
      const pct = Math.round((Number(r.correct) / Number(r.total)) * 100);
      return `<div><strong>${escapeHtml(simpleActivityLabel(a.key))}</strong><span class="num">${r.correct}/${r.total} · ${pct}%${r.time_seconds !== null && r.time_seconds !== undefined ? ` · ${clock(r.time_seconds)}` : ''}</span></div>`;
    })
    .join('');
  $('simple-best').innerHTML = bestHtml
    ? `<div style="grid-column: 1 / -1; border: 0; padding: 0;"><span class="simple-label">Best scores</span></div>${bestHtml}`
    : '';

  if (rows.length === 0) {
    $('simple-history').innerHTML =
      '<p style="color: var(--text-muted); margin: 0;">No Simple scores yet. Practise online or log a paper score to see it here.</p>';
    return;
  }
  const oldest = minBackdate();
  const body = rows
    .slice(0, 50)
    .map((r) => {
      const pct = Math.round((Number(r.correct) / Number(r.total)) * 100);
      const canDelete = r.source === 'offline' && String(r.practiced_on || '') >= oldest;
      return `
        <tr>
          <td>${escapeHtml(formatDate(r.practiced_on || r.created_at))}</td>
          <td>${escapeHtml(simpleActivityLabel(r.activity_key))}</td>
          <td><span class="badge ${r.source === 'online' ? 'badge-role' : 'badge-neutral'}">${r.source === 'online' ? 'Online' : 'Logged offline'}</span></td>
          <td class="num">${r.correct}/${r.total} · ${pct}%</td>
          <td class="num">${r.time_seconds !== null && r.time_seconds !== undefined ? clock(r.time_seconds) : '–'}</td>
          <td>${canDelete ? `<button type="button" class="btn btn-ghost btn-xs" data-delete-id="${escapeHtml(r.id)}" aria-label="Delete this offline score">Delete</button>` : ''}</td>
        </tr>`;
    })
    .join('');
  $('simple-history').innerHTML = `
    <div style="overflow-x: auto;">
      <table class="simple-history-table">
        <thead><tr><th>Date</th><th>Practice</th><th>Type</th><th>Score</th><th>Time</th><th></th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

async function refreshHistory() {
  try {
    state.rows = await listSimpleResults(state.profile.id, { supabase: state.supabase, isDemo: state.isDemo });
  } catch (err) {
    $('simple-history').innerHTML = `<p class="banner banner-error" role="alert">${escapeHtml(err.message)}</p>`;
    return;
  }
  renderHistory();
}

/* ---------------------------------------------------------------- init */

function wireEvents() {
  $('simple-activity-groups').addEventListener('change', (e) => {
    if (e.target.name === 'simple-activity') {
      state.activityKey = e.target.value;
      saveChoice();
      syncDivisionFormatVisibility();
    }
  });
  $('simple-div-format-choices').addEventListener('change', (e) => {
    if (e.target.name === 'simple-div-format') {
      state.divFormat = normalizeDivisionFormat(e.target.value);
      saveChoice();
    }
  });
  $('simple-time-choices').addEventListener('change', (e) => {
    if (e.target.name === 'simple-time') {
      state.timeKey = e.target.value;
      saveChoice();
    }
  });
  $('tab-online').addEventListener('click', () => setTab('online'));
  $('tab-offline').addEventListener('click', () => setTab('offline'));
  $('btn-simple-start').addEventListener('click', startRun);
  $('play-form').addEventListener('submit', (e) => {
    e.preventDefault();
    answerCurrent($('play-answer').value);
  });
  $('btn-play-skip').addEventListener('click', () => answerCurrent('', true));
  $('btn-play-finish').addEventListener('click', () => {
    if (window.confirm('Finish now? The questions you answered will be marked and saved.')) finishRun();
  });
  $('btn-result-again').addEventListener('click', startRun);
  $('btn-result-change').addEventListener('click', () => {
    showStage('idle');
    document.querySelector('input[name="simple-activity"]:checked')?.focus();
  });
  $('panel-offline').addEventListener('submit', saveOffline);
  $('simple-history').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delete-id]');
    if (!btn) return;
    if (!window.confirm('Delete this offline score?')) return;
    try {
      await deleteSimpleResult(state.profile.id, btn.dataset.deleteId, { supabase: state.supabase, isDemo: state.isDemo });
      await refreshHistory();
    } catch (err) {
      showToast('error', err.message);
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (state.run && !state.run.done) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function renderHeaderUser(profile) {
  const container = $('user-pill-container');
  if (container) container.style.display = 'flex';
  if ($('header-user-name')) $('header-user-name').textContent = profile.full_name || 'Student';
  if ($('header-user-code')) $('header-user-code').textContent = profile.student_code || 'STU';
  $('btn-header-logout')?.addEventListener('click', async () => {
    const { logoutUser } = await import('./auth.js');
    await logoutUser();
  });
}

function showUnavailable(text) {
  $('simple-loading').style.display = 'none';
  $('simple-main').style.display = 'none';
  $('simple-unavailable').style.display = 'block';
  if (text) $('simple-unavailable-text').textContent = text;
}

async function loadRule(profile) {
  // Staff can open the page to try every activity.
  if (profile.role !== 'student') return null;
  const res = await fetchStudentEffectiveAccess(profile.id, { supabase: state.supabase, isDemo: state.isDemo, DemoDB });
  if (!res?.ok) throw new Error(res?.error || 'Could not load your practice access.');
  return res.settings?.simple_practice ?? null;
}

async function initSimplePractice() {
  const profile = await requireAuth([...PRACTICE_PAGE_ROLES]);
  if (!profile) return;
  state.profile = profile;
  state.isDemo = isDemoMode();
  state.supabase = !state.isDemo && isSupabaseConfigured() ? await getSupabase() : null;
  renderHeaderUser(profile);

  try {
    state.rule = await loadRule(profile);
  } catch (err) {
    showUnavailable(`${err.message} Please refresh the page.`);
    return;
  }
  state.activities = allowedSimpleActivities(state.rule);
  if (state.activities.length === 0) {
    showUnavailable();
    return;
  }

  state.today = await fetchSimpleToday({ supabase: state.supabase, isDemo: state.isDemo });
  $('offline-date').max = state.today;
  $('offline-date').min = minBackdate();
  $('offline-date').value = state.today;

  loadChoice();
  renderActivityGroups();
  renderDivisionFormats();
  renderTimeChoices();
  wireEvents();
  showStage('idle');

  $('simple-loading').style.display = 'none';
  $('simple-main').style.display = '';
  await refreshHistory();
}

if (typeof document !== 'undefined' && document.getElementById('simple-main')) {
  initSimplePractice();
}
