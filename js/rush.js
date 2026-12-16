/**
 * Trendz Tracker - Rush mode page (js/rush.js, pages/rush.html)
 *
 * Pick 1, 2 or 3 minutes, a set of sums for your level and Classic or 3 strikes, then
 * answer as many as you can. A right answer moves on by itself; Enter sends a wrong one;
 * Esc (or Skip) skips. Online, the run is started, regraded and timed by POST /api/drill
 * (rush_start / rush_submit), XP comes from the usual trigger and the weekly board is
 * rush_leaderboard(). In demo mode the questions, grading and bests stay in the browser.
 */

import { requireAuth } from './guard.js';
import { PRACTICE_PAGE_ROLES } from './roles.js';
import { showToast } from './toast.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { cue, practiceEnded, practiceStarted } from './feedback.js';
import { showRoundRewards, ensureXpStyles, escapeXpHtml as esc } from './xpRewards.js';
import { showFairPlayNotice } from './fairPlayNotice.js';
import {
  RUSH_DURATIONS,
  RUSH_MIXES,
  RUSH_PREP_SECONDS,
  RUSH_STRIKES,
  generateRushSet,
  gradeRushRun,
  isRushAnswerCorrect,
  rushBestsFromRows,
  rushDurationLabel,
  rushMixesForLevel,
  rushModeKey,
  rushPoolSize,
  updateRushBest,
} from '../shared/rush.js';

const $ = (id) => document.getElementById(id);
const PREFS_KEY = 'tt_rush_setup_v1';
const DEMO_BESTS_KEY = 'tt_rush_bests_demo_v1';
const VARIANT_LABELS = { classic: 'Classic', survival: '3 strikes' };

const state = {
  viewer: null,
  online: false,
  setup: { seconds: 60, mix: 'add_sub', variant: 'classic' },
  bests: {},
  run: null,
};

function readJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode: the page still works
  }
}

async function drillApi(body) {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  const resp = await fetch('/api/drill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || 'Something went wrong.');
  return json;
}

async function rpc(name, args = {}) {
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The database is not connected.');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message || 'Something went wrong.');
  return data;
}

/* ------------------------------------------------------------------ setup */

function segButtons(container, items, current, onPick) {
  container.innerHTML = items
    .map(([value, label]) => `<button type="button" data-v="${esc(value)}" aria-pressed="${String(String(value) === String(current))}">${esc(label)}</button>`)
    .join('');
  container.onclick = (e) => {
    const btn = e.target.closest('button[data-v]');
    if (!btn) return;
    onPick(btn.dataset.v);
  };
}

function renderSetup() {
  const mixes = rushMixesForLevel(state.viewer?.level);
  if (!mixes.includes(state.setup.mix)) state.setup.mix = mixes[0];
  segButtons($('rush-durations'), RUSH_DURATIONS.map((s) => [s, rushDurationLabel(s)]), state.setup.seconds, (v) => {
    state.setup.seconds = Number(v);
    afterSetupChange();
  });
  segButtons($('rush-mixes'), mixes.map((m) => [m, `${RUSH_MIXES[m].short}  ${RUSH_MIXES[m].label}`]), state.setup.mix, (v) => {
    state.setup.mix = v;
    afterSetupChange();
  });
  segButtons($('rush-variants'), Object.entries(VARIANT_LABELS), state.setup.variant, (v) => {
    state.setup.variant = v;
    afterSetupChange();
  });
  const best = state.bests[rushModeKey(state.setup)];
  const what = `${VARIANT_LABELS[state.setup.variant]}, ${RUSH_MIXES[state.setup.mix].label.toLowerCase()}, ${rushDurationLabel(state.setup.seconds)}`;
  $('rush-best').textContent = best ? `Your best (${what}): ${best.score}` : `No best yet for ${what}. Set one!`;
}

function afterSetupChange() {
  writeJson(PREFS_KEY, state.setup);
  renderSetup();
  loadBoard();
}

async function loadBests() {
  if (!state.online) {
    state.bests = readJson(DEMO_BESTS_KEY, {});
    return;
  }
  try {
    state.bests = rushBestsFromRows(await rpc('my_rush_bests'));
  } catch {
    state.bests = {};
  }
}

/* ------------------------------------------------------------------ board */

async function loadBoard() {
  const list = $('rush-board-list');
  const { seconds, mix, variant } = state.setup;
  $('rush-board-sub').textContent = `${VARIANT_LABELS[variant]} · ${RUSH_MIXES[mix].label} · ${rushDurationLabel(seconds)} · best run each`;
  if (!state.online) {
    list.innerHTML = '<p class="rush-dim">The weekly board needs the online database.</p>';
    return;
  }
  list.innerHTML = '<p class="rush-dim">Loading…</p>';
  try {
    const rows = await rpc('rush_leaderboard', { p_seconds: seconds, p_variant: variant, p_mix: mix, p_period: 'week' });
    if (!Array.isArray(rows) || rows.length === 0) {
      list.innerHTML = '<p class="rush-dim">No runs yet this week. Be the first!</p>';
      return;
    }
    list.innerHTML = `<ol class="rush-board-list">${rows
      .map(
        (r) => `<li class="${r.is_me ? 'is-me' : ''}"><span class="rk num">${Number(r.rank)}</span><span class="nm">${esc(r.display_name || 'Student')}${r.is_me ? ' (you)' : ''}</span><span class="sc num">${Number(r.best)}</span></li>`
      )
      .join('')}</ol>`;
  } catch (err) {
    list.innerHTML = `<p class="rush-dim">${esc(err.message || 'Could not load the board.')}</p>`;
  }
}

/* ------------------------------------------------------------------ play */

function show(section) {
  for (const id of ['rush-setup', 'rush-play', 'rush-result']) $(id).hidden = id !== section;
  $('rush-board').hidden = section === 'rush-play';
}

function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderStrikes() {
  const run = state.run;
  const el = $('rush-strikes');
  if (!run || run.variant !== 'survival') {
    el.textContent = '';
    el.removeAttribute('aria-label');
    return;
  }
  const left = Math.max(0, RUSH_STRIKES - run.wrong);
  el.textContent = '♥'.repeat(left) + '♡'.repeat(RUSH_STRIKES - left);
  el.setAttribute('aria-label', `${left} of ${RUSH_STRIKES} strikes left`);
}

function showQuestion() {
  const run = state.run;
  const q = run.questions[run.index];
  if (!q) {
    finish('pool');
    return;
  }
  $('rush-q').textContent = `${q.text} =`;
  const input = $('rush-answer');
  input.value = '';
  input.classList.remove('is-right', 'is-wrong');
}

function record(entry) {
  const run = state.run;
  run.answers.push({ i: run.index, ...entry });
  run.index += 1;
}

function onInput() {
  const run = state.run;
  if (!run?.live) return;
  const input = $('rush-answer');
  input.value = input.value.replace(/[^0-9-]/g, '');
  const q = run.questions[run.index];
  if (q && isRushAnswerCorrect(input.value, q.answer)) {
    record({ a: input.value.trim() });
    run.correct += 1;
    $('rush-score').textContent = String(run.correct);
    cue('correct');
    showQuestion();
  }
}

function sendWrong() {
  const run = state.run;
  if (!run?.live) return;
  const input = $('rush-answer');
  const typed = input.value.trim();
  if (!typed) return;
  record({ a: typed });
  run.wrong += 1;
  cue('wrong');
  renderStrikes();
  if (run.variant === 'survival' && run.wrong >= RUSH_STRIKES) {
    finish('strikes');
    return;
  }
  showQuestion();
  input.classList.add('is-wrong');
  setTimeout(() => input.classList.remove('is-wrong'), 300);
}

function skip() {
  const run = state.run;
  if (!run?.live) return;
  record({ skip: true });
  run.skipped += 1;
  showQuestion();
  $('rush-answer').focus();
}

function tick() {
  const run = state.run;
  if (!run?.live) return;
  const left = run.endsAt - performance.now();
  const timer = $('rush-timer');
  timer.textContent = fmtClock(left);
  timer.classList.toggle('is-low', left <= 10000);
  if (left <= 0) finish('time');
}

async function startRun() {
  const { seconds, mix, variant } = state.setup;
  $('rush-start').disabled = true;
  let questions;
  let sessionId = null;
  try {
    if (state.online) {
      const data = await drillApi({ action: 'rush_start', seconds, mix, variant });
      questions = data.questions;
      sessionId = data.session_id;
    } else {
      questions = generateRushSet({ mix, level: state.viewer?.level, count: rushPoolSize(seconds) });
    }
  } catch (err) {
    showToast('error', err.message || 'Could not start the Rush.');
    $('rush-start').disabled = false;
    return;
  } finally {
    $('rush-again').disabled = false;
  }
  $('rush-start').disabled = false;

  state.run = { sessionId, seconds, mix, variant, questions, index: 0, answers: [], correct: 0, wrong: 0, skipped: 0, live: false };
  show('rush-play');
  $('rush-score').textContent = '0';
  $('rush-timer').textContent = fmtClock(seconds * 1000);
  $('rush-timer').classList.remove('is-low');
  $('rush-q').textContent = '';
  renderStrikes();
  const input = $('rush-answer');
  input.value = '';
  input.disabled = true;
  input.focus({ preventScroll: true });

  practiceStarted('practice', { cue: false });
  const prep = $('rush-prep');
  for (let n = RUSH_PREP_SECONDS; n > 0; n -= 1) {
    prep.textContent = String(n);
    cue('tick');
    await new Promise((r) => setTimeout(r, 1000));
    if (state.run?.sessionId !== sessionId) return;
  }
  prep.textContent = '';
  cue('start');
  const run = state.run;
  run.live = true;
  run.startedAt = performance.now();
  run.endsAt = run.startedAt + seconds * 1000;
  input.disabled = false;
  input.focus();
  showQuestion();
  run.timer = setInterval(tick, 200);
}

async function finish(reason) {
  const run = state.run;
  if (!run?.live) return;
  run.live = false;
  clearInterval(run.timer);
  practiceEnded();
  const usedSeconds = Math.min(run.seconds, (performance.now() - run.startedAt) / 1000);
  $('rush-answer').disabled = true;

  show('rush-result');
  $('rush-result-title').textContent = reason === 'strikes' ? 'Three strikes!' : 'Time!';
  $('rush-final').textContent = String(run.correct);
  $('rush-final-detail').textContent = `${run.correct} right · ${run.wrong} wrong · ${run.skipped} skipped`;
  $('rush-pb').hidden = true;
  $('rush-result').focus();

  let result;
  if (state.online) {
    $('rush-again').disabled = true;
    try {
      result = await drillApi({ action: 'rush_submit', session_id: run.sessionId, answers: run.answers, used_seconds: usedSeconds });
    } catch (err) {
      showToast('error', err.message || 'Could not save your Rush.');
      $('rush-final-detail').textContent += ' · not saved';
      $('rush-again').disabled = false;
      return;
    }
    $('rush-again').disabled = false;
    $('rush-final').textContent = String(result.score);
    $('rush-final-detail').textContent = `${result.correct} right · ${result.wrong} wrong · ${result.skipped} skipped`;
    showFairPlayNotice(result);
    showRoundRewards({ sourceId: result.result_id, anchor: $('rush-saved-anchor') });
    if (result.personal_best) {
      const key = rushModeKey(run);
      state.bests[key] = { score: result.score, at: new Date().toISOString() };
      showPb(result.score, result.previous_best);
    }
  } else {
    const graded = gradeRushRun({ expected: run.questions.map((q) => q.answer), answers: run.answers, variant: run.variant });
    const upd = updateRushBest(state.bests, { ...run, score: graded.score });
    state.bests = upd.bests;
    writeJson(DEMO_BESTS_KEY, state.bests);
    if (upd.isNew) showPb(graded.score, upd.previous);
  }
  renderSetup();
  loadBoard();
}

function showPb(score, previous) {
  const el = $('rush-pb');
  el.hidden = false;
  el.textContent = previous ? `🎉 New personal best! ${score} (was ${previous})` : `🎉 First personal best: ${score}`;
  cue('pb');
}

/* ------------------------------------------------------------------ init */

async function initRushPage() {
  const viewer = await requireAuth([...PRACTICE_PAGE_ROLES]);
  if (!viewer) return;
  state.viewer = viewer;
  state.online = isSupabaseConfigured();
  ensureXpStyles(document);
  const saved = readJson(PREFS_KEY, null);
  if (saved) {
    if (RUSH_DURATIONS.includes(Number(saved.seconds))) state.setup.seconds = Number(saved.seconds);
    if (RUSH_MIXES[saved.mix]) state.setup.mix = saved.mix;
    if (VARIANT_LABELS[saved.variant]) state.setup.variant = saved.variant;
  }

  $('rush-start').addEventListener('click', startRun);
  $('rush-again').addEventListener('click', startRun);
  $('rush-change').addEventListener('click', () => {
    show('rush-setup');
    $('rush-start').focus();
  });
  $('rush-skip').addEventListener('click', skip);
  const input = $('rush-answer');
  input.addEventListener('input', onInput);
  $('rush-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sendWrong();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      skip();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (state.run?.live) e.preventDefault();
  });

  renderSetup();
  await loadBests();
  renderSetup();
  loadBoard();
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initRushPage);
}
