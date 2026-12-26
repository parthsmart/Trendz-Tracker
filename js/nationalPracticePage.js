/**
 * Trendz Tracker - National Competition practice page (js/nationalPracticePage.js, pages/national.html)
 *
 * Choose a paper and a set, then answer on a full-screen page that looks like the printed
 * paper: every question on one long page, 4 minutes on the clock.
 * Nothing is checked while the clock runs. At the end the answered questions are marked in
 * the browser, blanks are left out, and the score is saved (js/nationalPracticeData.js).
 */
import { requireAuth } from './guard.js';
import { PRACTICE_PAGE_ROLES } from './roles.js';
import { isDemoMode } from './demoDb.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { formatSecondsToMMSS } from './timeUtils.js';
import { showToast } from './toast.js';
import { practiceEnded, practiceStarted } from './feedback.js';
import {
  NATIONAL_LEVELS,
  NATIONAL_SECONDS,
  NATIONAL_SET_COUNT,
  buildNationalPaper,
  countAnswered,
  getNationalLevel,
  getNationalPaper,
  markNationalPaper,
  nationalKey,
  nationalLevelFor,
  parseNationalKey,
} from './nationalPractice.js';
import { LIST_ROWS, paperHtml, sectionStarts, sheetLayout } from './nationalSheet.js';
import { bestNationalBySet, listNationalResults, saveNationalResult } from './nationalPracticeData.js';

const $ = (id) => document.getElementById(id);
/** Levels whose printed sheets have grey number cells; the others are orange. */
const GREY_LEVELS = ['ka1', 'bud', 'l1'];

const state = { profile: null, supabase: null, choice: { code: 'l1', no: 1, set: 1 }, rows: [], run: null };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

function clock(seconds) {
  return formatSecondsToMMSS(Math.max(0, Math.round(seconds))) || '0:00';
}

/* ------------------------------------------------------------- choosing */

function pressed(items, current, attr) {
  return items
    .map(([value, html, label]) => `<button type="button" data-${attr}="${value}" aria-pressed="${value === current}"${label ? ` aria-label="${esc(label)}"` : ''}>${html}</button>`)
    .join('');
}

function renderSetup() {
  const c = state.choice;
  const lvl = getNationalLevel(c.code);
  const own = nationalLevelFor(state.profile.level);
  const locked = state.profile.role === 'student' && Boolean(own);
  $('nat-level-field').hidden = locked;
  if (!locked) $('nat-levels').innerHTML = pressed(NATIONAL_LEVELS.map((l) => [l.code, esc(l.label)]), c.code, 'code');
  $('nat-lede').textContent = locked && lvl.label !== state.profile.level
    ? `${state.profile.level} uses the ${lvl.label} papers: ${lvl.total} questions in 3 papers.`
    : `${lvl.label}: ${lvl.total} questions in 3 papers, like the real competition.`;

  $('nat-papers').innerHTML = pressed(
    lvl.papers.map((p) => [
      p.no,
      `<b>Paper ${p.no}: ${esc(p.title)}</b><span>${p.total} questions</span><small>${p.sections.map((s) => `${esc(s.label)}: ${s.count}`).join(', ')}</small>`,
    ]),
    c.no,
    'paper'
  );

  const best = bestNationalBySet(state.rows);
  const total = getNationalPaper(c.code, c.no).total;
  $('nat-sets').innerHTML = pressed(
    Array.from({ length: NATIONAL_SET_COUNT }, (_, i) => {
      const b = best.get(`${nationalKey(c.code, c.no)}|${i + 1}`);
      return [i + 1, `<b>${i + 1}</b><small>${b ? `${b.correct}/${total}` : 'New'}</small>`, `Set ${i + 1}, ${b ? `best ${b.correct} of ${total}` : 'not done yet'}`];
    }),
    c.set,
    'set'
  );
  renderHistory();
}

function renderHistory() {
  const rows = state.rows.slice(0, 20);
  $('nat-history').innerHTML = rows.length
    ? `<table class="data-table"><thead><tr><th>Date</th><th>Paper</th><th>Marks</th><th>Wrong</th><th>Blank</th><th>Time</th></tr></thead><tbody>${rows
        .map((r) => {
          const k = parseNationalKey(r.activity_key);
          const p = getNationalPaper(k.code, k.no);
          const date = new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
          return `<tr><td>${date}</td><td>${esc(getNationalLevel(k.code).label)}, Paper ${k.no}, Set ${r.set_no}</td><td class="num">${r.correct}/${p.total}</td><td class="num">${r.total - r.correct}</td><td class="num">${r.skipped}</td><td class="num">${clock(r.time_seconds)}</td></tr>`;
        })
        .join('')}</tbody></table>`
    : '<p class="nat-dim">Your finished sheets will show here.</p>';
}

/* -------------------------------------------------------------- the round */

function openRun({ code, no, set }) {
  const paper = getNationalPaper(code, no);
  state.run = { code, no, set, paper, questions: buildNationalPaper(code, no, set), answers: {}, layout: sheetLayout(window.innerWidth), startedAt: performance.now(), done: false, result: null };
  state.run.timer = setInterval(tick, 250);
  $('np-name').textContent = `${getNationalLevel(code).label}, Paper ${no}, Set ${set}`;
  $('np-save').hidden = true;
  const starts = sectionStarts(paper);
  $('np-jump').hidden = starts.length < 2;
  $('np-jump').innerHTML = starts.map((s) => `<button type="button" data-no="${s.no}">${esc(s.label)}</button>`).join('');
  $('np').hidden = false;
  document.body.classList.add('np-open');
  practiceStarted('national');
  renderPaper();
  tick();
  $('np-scroll').scrollTo(0, 0);
  cellFor(1).focus({ preventScroll: true });
}

function askClose() {
  const run = state.run;
  if (run.done || !countAnswered(run.answers)) closeRun();
  else $('np-leave').showModal();
}

function closeRun() {
  const run = state.run;
  if (!run) return;
  if (!run.done) practiceEnded({ cue: false });
  clearInterval(run.timer);
  state.run = null;
  if ($('np-leave').open) $('np-leave').close();
  $('np').hidden = true;
  document.body.classList.remove('np-open');
  renderSetup();
  $('nat-start').focus();
}

function tick() {
  const run = state.run;
  if (!run || run.done) return;
  const left = NATIONAL_SECONDS - (performance.now() - run.startedAt) / 1000;
  $('np-clock').textContent = clock(Math.ceil(left));
  $('np-clock').classList.toggle('is-low', left <= 30);
  if (left <= 0) finishRun({ timeUp: true });
}

function renderStatus() {
  const run = state.run;
  $('np-count').textContent = run.done ? `${run.result.correct}/${run.result.total}` : `${countAnswered(run.answers)}/${run.paper.total} done`;
}

function renderPaper() {
  const run = state.run;
  $('np-page').innerHTML = paperHtml(run.paper, run.questions, {
    answers: run.answers,
    layout: run.layout,
    heading: { level: getNationalLevel(run.code).label, set: run.set },
    grey: GREY_LEVELS.includes(run.code),
    marks: run.result?.marks,
    result: run.result,
    time: run.done ? clock(run.seconds) : '',
  });
  $('np-finish').hidden = run.done;
  renderStatus();
}

/** Turning a tablet can change the number of columns: draw again and keep the place. */
function onResize() {
  const run = state.run;
  if (!run) return;
  const layout = sheetLayout(window.innerWidth);
  if (layout.perLine === run.layout.perLine && layout.groups === run.layout.groups) return;
  const at = document.activeElement?.dataset;
  run.layout = layout;
  renderPaper();
  if (at?.no && at.part) focusQuestion(Number(at.no), at.part);
}

function cellFor(no, part = 'a') {
  return $('np-page').querySelector(`input[data-no="${no}"][data-part="${part}"]`);
}

function focusQuestion(no, part = 'a') {
  const el = cellFor(no, part) || cellFor(no);
  el?.focus();
  el?.select();
}

function jumpTo(no) {
  const el = cellFor(no);
  el.focus({ preventScroll: true });
  el.closest('table').scrollIntoView({ block: 'start' });
}

function onCellInput(input) {
  const run = state.run;
  const clean = input.value.replace(/[^\d.]/g, '');
  if (clean !== input.value) input.value = clean;
  const no = input.dataset.no;
  const next = { ...run.answers[no], [input.dataset.part]: clean };
  if (next.a || next.r) run.answers[no] = next;
  else delete run.answers[no];
  renderStatus();
}

/** Enter: next answer. Arrows: the neighbouring answer on the paper. */
function onCellKey(e) {
  const input = e.target.closest('input[data-no]');
  if (!input) return;
  const run = state.run;
  const no = Number(input.dataset.no);
  const part = input.dataset.part;
  const q = run.questions[no - 1];
  const hasRem = q.kind === 'div' && !q.exact;
  const isSum = q.kind === 'sum';
  const across = isSum ? 1 : LIST_ROWS;
  const down = isSum ? run.layout.perLine : 1;
  let to = null;
  if (e.key === 'Enter' && !e.shiftKey) to = hasRem && part === 'a' ? [no, 'r'] : [no + 1, 'a'];
  else if (e.key === 'Enter') to = part === 'r' ? [no, 'a'] : [no - 1, 'r'];
  else if (e.key === 'ArrowDown') to = [no + down, part];
  else if (e.key === 'ArrowUp') to = [no - down, part];
  else if (e.key === 'ArrowRight') to = hasRem && part === 'a' ? [no, 'r'] : [no + across, 'a'];
  else if (e.key === 'ArrowLeft') to = part === 'r' ? [no, 'a'] : [no - across, 'r'];
  if (!to) return;
  e.preventDefault();
  focusQuestion(...to);
}

async function finishRun({ timeUp = false } = {}) {
  const run = state.run;
  if (!run || run.done) return;
  if (!timeUp && !countAnswered(run.answers)) {
    showToast('info', 'Type at least one answer first.');
    return;
  }
  run.seconds = Math.min(NATIONAL_SECONDS, Math.round((performance.now() - run.startedAt) / 1000));
  run.done = true;
  clearInterval(run.timer);
  for (const id of ['np-ask', 'np-leave']) if ($(id).open) $(id).close();
  run.result = markNationalPaper(run.questions, run.answers);
  practiceEnded();
  $('np-clock').textContent = timeUp ? 'Time up' : clock(run.seconds);
  $('np-clock').classList.remove('is-low');
  renderPaper();
  $('np-scroll').scrollTo(0, 0);
  if (run.result.answered) await saveScore(run);
}

function askFinish() {
  const run = state.run;
  const answered = countAnswered(run.answers);
  if (!answered || answered === run.paper.total) {
    finishRun();
    return;
  }
  $('np-ask-text').textContent = `You answered ${answered} of ${run.paper.total}. Blank ones are not counted as wrong.`;
  $('np-ask').showModal();
}

async function saveScore(run) {
  const box = $('np-save');
  box.hidden = false;
  box.textContent = 'Saving your score...';
  try {
    const row = await saveNationalResult(
      state.profile.id,
      { key: nationalKey(run.code, run.no), setNo: run.set, correct: run.result.correct, answered: run.result.answered, skipped: run.result.blank, seconds: run.seconds },
      { supabase: state.supabase }
    );
    state.rows.unshift(row);
    if (state.run === run) box.textContent = 'Score saved.';
    else renderSetup();
  } catch (err) {
    if (state.run !== run) {
      showToast('error', `Your score was not saved: ${err.message}`);
      return;
    }
    box.innerHTML = `Not saved: ${esc(err.message)} <button type="button" id="np-retry">Try again</button>`;
    $('np-retry').onclick = () => saveScore(run);
  }
}

/* ---------------------------------------------------------------- wiring */

function onPick(container, attr, apply) {
  $(container).addEventListener('click', (e) => {
    const btn = e.target.closest(`button[data-${attr}]`);
    if (!btn) return;
    const value = btn.dataset[attr];
    apply(value);
    renderSetup();
    $(container).querySelector(`button[data-${attr}="${value}"]`)?.focus();
  });
}

function wireEvents() {
  onPick('nat-levels', 'code', (v) => (state.choice.code = v));
  onPick('nat-papers', 'paper', (v) => (state.choice.no = Number(v)));
  onPick('nat-sets', 'set', (v) => (state.choice.set = Number(v)));
  $('nat-start').addEventListener('click', () => openRun(state.choice));

  const page = $('np-page');
  page.addEventListener('input', (e) => e.target.matches('input[data-no]') && onCellInput(e.target));
  page.addEventListener('keydown', onCellKey);
  $('np-jump').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-no]');
    if (btn) jumpTo(Number(btn.dataset.no));
  });
  $('np-finish').addEventListener('click', askFinish);
  $('np-ask-yes').addEventListener('click', () => finishRun());
  $('np-ask-no').addEventListener('click', () => $('np-ask').close());
  $('np-close').addEventListener('click', askClose);
  $('np-leave-yes').addEventListener('click', closeRun);
  $('np-leave-no').addEventListener('click', () => $('np-leave').close());
  window.addEventListener('resize', onResize);
}

async function init() {
  const profile = await requireAuth([...PRACTICE_PAGE_ROLES]);
  if (!profile) return;
  state.profile = profile;
  state.supabase = !isDemoMode() && isSupabaseConfigured() ? await getSupabase() : null;
  $('btn-header-logout')?.addEventListener('click', async () => {
    const { logoutUser } = await import('./auth.js');
    await logoutUser();
  });

  state.choice.code = nationalLevelFor(profile.level)?.code || 'l1';
  wireEvents();
  try {
    state.rows = await listNationalResults(profile.id, { supabase: state.supabase });
  } catch (err) {
    showToast('error', err.message);
  }
  renderSetup();
  $('nat-loading').hidden = true;
  $('nat-main').hidden = false;
}

init();
