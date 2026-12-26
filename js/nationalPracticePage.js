/**
 * Trendz Tracker - National Competition practice page (js/nationalPracticePage.js, pages/national.html)
 *
 * Choose a paper and a set, then work in a full-screen sheet that looks like Excel.
 * Nothing is checked while the round runs. On Finish the answered questions are marked
 * in the browser, blanks are left out, and the score is saved (js/nationalPracticeData.js).
 * An unfinished sheet is kept on the device and can be continued.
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
  NATIONAL_PAGE_SIZE,
  NATIONAL_SET_COUNT,
  buildNationalPaper,
  countAnswered,
  formatNationalAnswer,
  formatNationalQuestion,
  getNationalLevel,
  getNationalPaper,
  markNationalPaper,
  nationalKey,
  nationalLevelFor,
  parseNationalKey,
} from './nationalPractice.js';
import { pageCount, pageQuestions, resultSheetHtml, sheetPageHtml } from './nationalSheet.js';
import { bestNationalBySet, clearDraft, listNationalResults, readDraft, saveNationalResult, writeDraft } from './nationalPracticeData.js';

const $ = (id) => document.getElementById(id);
const TIME_LIMITS = [0, 5, 10, 15, 20, 30]; // minutes; 0 = stopwatch
const MAX_SECONDS = 14400;
const ZOOMS = [70, 80, 90, 100, 115, 130, 150];
/** Levels whose printed sheets have grey number cells; the others are orange. */
const GREY_LEVELS = ['ka1', 'bud', 'l1'];

const state = { profile: null, supabase: null, choice: { code: 'l1', no: 1, set: 1, limit: 0 }, rows: [], run: null, zoom: 100 };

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
  $('nat-limits').innerHTML = pressed(TIME_LIMITS.map((m) => [m, m ? `${m} min` : 'No limit']), c.limit, 'limit');

  const d = readDraft(state.profile.id);
  $('nat-resume').hidden = !d;
  if (d) {
    const p = getNationalPaper(d.code, d.no);
    $('nat-resume-text').textContent = `Unfinished sheet: ${getNationalLevel(d.code).label}, Paper ${d.no}, Set ${d.set}. ${countAnswered(d.answers)} of ${p.total} answered.`;
  }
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

function elapsed(run) {
  return run.done ? run.seconds : run.before + (performance.now() - run.startedAt) / 1000;
}

function saveDraft() {
  const run = state.run;
  if (!run || run.done) return;
  writeDraft(state.profile.id, { code: run.code, no: run.no, set: run.set, limit: run.limit, page: run.page, elapsed: Math.floor(elapsed(run)), answers: run.answers });
}

function openRun({ code, no, set, limit, answers = {}, elapsed: before = 0, page = 1 }) {
  const paper = getNationalPaper(code, no);
  const questions = buildNationalPaper(code, no, set);
  const pages = pageCount(questions);
  state.run = { code, no, set, limit, answers, paper, questions, pages, page: Math.min(Math.max(1, page), pages), before, startedAt: performance.now(), done: false, result: null, last: null };
  state.run.timer = setInterval(tick, 500);
  $('xl-name').textContent = `${getNationalLevel(code).label}, Paper ${no}, Set ${set} - National Competition`;
  $('xl').hidden = false;
  document.body.classList.add('xl-open');
  practiceStarted('national');
  renderSheet();
  tick();
  focusQuestion(firstBlank(state.run.page) || pageQuestions(questions, state.run.page)[0].no);
}

function closeRun() {
  const run = state.run;
  if (!run) return;
  if (!run.done) {
    saveDraft();
    practiceEnded({ cue: false });
  }
  clearInterval(run.timer);
  state.run = null;
  $('xl').hidden = true;
  document.body.classList.remove('xl-open');
  renderSetup();
  $('nat-start').focus();
}

function tick() {
  const run = state.run;
  if (!run || run.done) return;
  const s = elapsed(run);
  const limit = run.limit ? run.limit * 60 : 0;
  $('xl-clock').textContent = clock(limit ? Math.ceil(limit - s) : Math.floor(s));
  $('xl-clock').classList.toggle('is-low', Boolean(limit) && limit - s <= 60);
  if (limit ? s >= limit : s >= MAX_SECONDS) finishRun({ timeUp: true });
}

function renderTabs() {
  const run = state.run;
  const tabs = run.done ? [[0, 'Result']] : [];
  for (let p = 1; p <= run.pages; p += 1) tabs.push([p, `Page ${p}`]);
  $('xl-tabs').innerHTML = tabs
    .map(([p, label]) => `<button type="button" role="tab" data-page="${p}" aria-selected="${p === run.page}">${label}</button>`)
    .join('');
  $('xl-tabs').querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderStatus() {
  const run = state.run;
  const n = run.done ? run.result.answered : countAnswered(run.answers);
  $('xl-count').textContent = run.done
    ? `Marks ${run.result.correct} / ${run.result.total}. Wrong ${run.result.wrong}. Blank ${run.result.blank}`
    : `Answered ${n} of ${run.paper.total}`;
}

function renderSheet() {
  const run = state.run;
  const lvl = getNationalLevel(run.code);
  $('xl-grid').innerHTML =
    run.page === 0
      ? resultSheetHtml(run.paper, run.result, { level: lvl.label, set: run.set, time: clock(run.seconds) })
      : sheetPageHtml(run.questions, run.page, {
          answers: run.answers,
          marks: run.result?.marks || null,
          heading: { paper: `Paper-${run.no}`, title: run.paper.title, level: lvl.label, set: run.set },
          grey: GREY_LEVELS.includes(run.code),
        });
  $('xl-scroll').scrollTo(0, 0);
  $('xl-ref').textContent = 'A1';
  $('xl-formula').textContent = '';
  $('xl-finish').hidden = run.done;
  $('xl-mode').textContent = run.done ? 'Marked' : 'Ready';
  renderTabs();
  renderStatus();
}

function goToPage(page) {
  const run = state.run;
  if (page === run.page || page > run.pages || page < (run.done ? 0 : 1)) return;
  run.page = page;
  renderSheet();
  saveDraft();
}

function firstBlank(page) {
  const run = state.run;
  return pageQuestions(run.questions, page).find((q) => !run.answers[q.no]?.a)?.no || null;
}

function cellFor(no, part = 'a') {
  return $('xl-grid').querySelector(`input[data-no="${no}"][data-part="${part}"]`);
}

function focusQuestion(no, part = 'a') {
  const run = state.run;
  if (no < 1 || no > run.questions.length) return;
  const page = Math.ceil(no / NATIONAL_PAGE_SIZE);
  if (page !== run.page) goToPage(page);
  const el = cellFor(no, part) || cellFor(no);
  el?.focus();
  el?.select();
}

/** Active cell: name box, formula bar and highlighted row and column headings, as in Excel. */
function onCellFocus(input) {
  const run = state.run;
  const q = run.questions[Number(input.dataset.no) - 1];
  $('xl-ref').textContent = input.dataset.ref;
  let text = `=${formatNationalQuestion(q)}`;
  if (run.done) {
    const given = run.answers[q.no] || {};
    const mark = run.result.marks[q.no];
    text += `   Answer: ${formatNationalAnswer(q)}`;
    if (mark === 'wrong') text += `   You wrote: ${given.a || '-'}${given.r ? ` R ${given.r}` : ''}`;
    if (mark === 'blank') text += '   Left blank';
  }
  $('xl-formula').textContent = text;
  $('xl-grid').querySelectorAll('.is-active').forEach((el) => el.classList.remove('is-active'));
  const m = /^([A-Z])(\d+)$/.exec(input.dataset.ref);
  $('xl-grid').querySelectorAll('.xl-colhead')[m[1].charCodeAt(0) - 65]?.classList.add('is-active');
  input.closest('tr').querySelector('.xl-rowhead')?.classList.add('is-active');
}

function onCellInput(input) {
  const run = state.run;
  const clean = input.value.replace(/[^\d.]/g, '');
  if (clean !== input.value) input.value = clean;
  const no = input.dataset.no;
  const next = { ...run.answers[no], [input.dataset.part]: clean };
  if (next.a || next.r) run.answers[no] = next;
  else delete run.answers[no];
  $('xl-mode').textContent = 'Enter';
  renderStatus();
  saveDraft();
}

/** Enter: next answer cell. Arrows: the neighbouring answer cell, as in Excel. */
function onCellKey(e) {
  const input = e.target.closest('input[data-no]');
  if (!input) return;
  const no = Number(input.dataset.no);
  const part = input.dataset.part;
  const q = state.run.questions[no - 1];
  const hasRem = q.kind === 'div' && !q.exact;
  const isSum = q.kind === 'sum';
  let to = null;
  if (e.key === 'Enter' && !e.shiftKey) to = hasRem && part === 'a' ? [no, 'r'] : [no + 1, 'a'];
  else if (e.key === 'Enter') to = part === 'r' ? [no, 'a'] : [no - 1, 'a'];
  else if (e.key === 'ArrowDown') to = [no + (isSum ? 10 : 1), part];
  else if (e.key === 'ArrowUp') to = [no - (isSum ? 10 : 1), part];
  else if (e.key === 'ArrowRight') to = hasRem && part === 'a' ? [no, 'r'] : [no + (isSum ? 1 : 10), 'a'];
  else if (e.key === 'ArrowLeft') to = part === 'r' ? [no, 'a'] : [no - (isSum ? 1 : 10), 'r'];
  if (!to) return;
  e.preventDefault();
  focusQuestion(...to);
}

function askFinish() {
  const run = state.run;
  const answered = countAnswered(run.answers);
  if (!answered) {
    showToast('info', 'Type at least one answer first.');
    return;
  }
  const blank = run.paper.total - answered;
  $('xl-ask-text').textContent = blank
    ? `You answered ${answered} of ${run.paper.total}. The ${blank} blank ${blank === 1 ? 'one is' : 'ones are'} not counted as wrong.`
    : `You answered all ${run.paper.total} questions.`;
  $('xl-ask').showModal();
}

async function finishRun({ timeUp = false } = {}) {
  const run = state.run;
  if (!run || run.done) return;
  run.seconds = Math.min(MAX_SECONDS, Math.round(elapsed(run)));
  if (run.limit) run.seconds = Math.min(run.seconds, run.limit * 60);
  run.done = true;
  clearInterval(run.timer);
  if ($('xl-ask').open) $('xl-ask').close();
  run.result = markNationalPaper(run.questions, run.answers);
  run.page = 0;
  practiceEnded();
  $('xl-clock').textContent = clock(run.seconds);
  $('xl-clock').classList.remove('is-low');
  renderSheet();
  if (timeUp) showToast('info', 'Time is up. Your sheet has been marked.');
  if (!run.result.answered) {
    clearDraft(state.profile.id);
    return;
  }
  await saveScore(run);
}

async function saveScore(run) {
  const box = $('xl-save');
  box.hidden = false;
  box.textContent = 'Saving your score...';
  try {
    const row = await saveNationalResult(
      state.profile.id,
      { key: nationalKey(run.code, run.no), setNo: run.set, correct: run.result.correct, answered: run.result.answered, skipped: run.result.blank, seconds: run.seconds },
      { supabase: state.supabase }
    );
    state.rows.unshift(row);
    clearDraft(state.profile.id);
    if (state.run === run) box.textContent = 'Score saved.';
  } catch (err) {
    // The draft is kept, so a refresh does not lose the sheet either.
    if (state.run !== run) {
      showToast('error', `Your score was not saved: ${err.message}`);
      return;
    }
    box.innerHTML = `Not saved: ${esc(err.message)} <button type="button" id="xl-retry">Try again</button>`;
    $('xl-retry').onclick = () => saveScore(run);
  }
}

function setZoom(step) {
  const i = Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(state.zoom) + step));
  state.zoom = ZOOMS[i];
  $('xl-grid').style.setProperty('--xl-zoom', state.zoom / 100);
  $('xl-zoom').textContent = `${state.zoom}%`;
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

function start() {
  $('xl-save').hidden = true;
  openRun(state.choice);
}

function wireEvents() {
  onPick('nat-levels', 'code', (v) => (state.choice.code = v));
  onPick('nat-papers', 'paper', (v) => (state.choice.no = Number(v)));
  onPick('nat-sets', 'set', (v) => (state.choice.set = Number(v)));
  onPick('nat-limits', 'limit', (v) => (state.choice.limit = Number(v)));

  $('nat-start').addEventListener('click', () => {
    if (readDraft(state.profile.id)) $('nat-replace').showModal();
    else start();
  });
  $('nat-replace-yes').addEventListener('click', () => {
    $('nat-replace').close();
    clearDraft(state.profile.id);
    start();
  });
  $('nat-replace-no').addEventListener('click', () => $('nat-replace').close());
  $('nat-continue').addEventListener('click', () => {
    const d = readDraft(state.profile.id);
    if (!d) return renderSetup();
    $('xl-save').hidden = true;
    openRun(d);
  });

  const grid = $('xl-grid');
  grid.addEventListener('focusin', (e) => e.target.matches('input[data-no]') && onCellFocus(e.target));
  grid.addEventListener('input', (e) => e.target.matches('input[data-no]') && onCellInput(e.target));
  grid.addEventListener('keydown', onCellKey);
  $('xl-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (btn) goToPage(Number(btn.dataset.page));
  });
  $('xl-prev').addEventListener('click', () => goToPage(state.run.page - 1));
  $('xl-next').addEventListener('click', () => goToPage(state.run.page + 1));
  $('xl-finish').addEventListener('click', askFinish);
  $('xl-ask-yes').addEventListener('click', () => finishRun());
  $('xl-ask-no').addEventListener('click', () => $('xl-ask').close());
  $('xl-close').addEventListener('click', closeRun);
  $('xl-zoom-out').addEventListener('click', () => setZoom(-1));
  $('xl-zoom-in').addEventListener('click', () => setZoom(1));
  window.addEventListener('pagehide', saveDraft);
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
