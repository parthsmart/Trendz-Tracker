/**
 * Trendz Tracker - Virtual abacus page (js/abacus.js, pages/abacus.html)
 *
 * A soroban with 5–13 rods (1 upper bead, 4 lower). Beads can be tapped or slid with a
 * finger or mouse; each rod is also a keyboard spin button (arrows, 0–9, Backspace).
 * Modes: free play, "set this number", "solve on the abacus" (KA sums) and Anzan, where the
 * abacus fades over a set number of questions until the student works it in their head.
 * Practice only: nothing is saved to the server. Bead clicks use the student's sound and
 * vibration settings through js/feedback.js.
 */

import { requireAuth } from './guard.js';
import { PRACTICE_PAGE_ROLES } from './roles.js';
import { cue } from './feedback.js';
import { loadStoreExtras } from './avatarStore.js';
import { abacusSkinCss } from '../shared/storeArt.js';
import {
  ABACUS_DEFAULT_RODS,
  abacusValue,
  anzanOpacity,
  clampRods,
  dragBead,
  emptyRods,
  formatAbacusValue,
  formatSumRows,
  generateAbacusSum,
  generateTargetNumber,
  placeName,
  resizeRods,
  rodDigit,
  setRodDigit,
  stepRod,
  tapBead,
} from '../shared/abacus.js';

const $ = (id) => document.getElementById(id);
const PREFS_KEY = 'tt_abacus_prefs_v1';
const MODES = [
  ['free', 'Free play'],
  ['set', 'Set the number'],
  ['solve', 'Solve on the abacus'],
  ['anzan', 'Anzan'],
];
const DRAG_PX = 10;

const state = {
  level: 'KA-1',
  mode: 'free',
  rodCount: ABACUS_DEFAULT_RODS,
  rods: emptyRods(ABACUS_DEFAULT_RODS),
  showHint: true,
  fadeOver: 6,
  activeRod: ABACUS_DEFAULT_RODS - 1,
  task: null,
  anzanIndex: 0,
  solved: 0,
};

function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (!p || typeof p !== 'object') return;
    state.rodCount = clampRods(p.rodCount ?? ABACUS_DEFAULT_RODS);
    state.showHint = p.showHint !== false;
    const f = Number(p.fadeOver);
    if (Number.isInteger(f) && f >= 2 && f <= 20) state.fadeOver = f;
  } catch {
    // ignore
  }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ rodCount: state.rodCount, showHint: state.showHint, fadeOver: state.fadeOver }));
  } catch {
    // ignore
  }
}

function kaLevel() {
  return /^KA-[123]$/.test(state.level || '') ? state.level : 'KA-1';
}

/* ------------------------------------------------------------------ render */

function beadLabel(rodIndex, bead, on) {
  const place = placeName(rodIndex, state.rodCount);
  const which = bead === 'upper' ? 'five bead' : `one bead ${bead}`;
  return `${place} rod, ${which}, ${on ? 'counting' : 'not counting'}`;
}

function renderFrame() {
  const frame = $('ab-frame');
  const html = state.rods
    .map((rod, i) => {
      const d = rodDigit(rod);
      const upperOn = rod.upper === 1;
      const upperBead = `<button type="button" class="ab-bead${upperOn ? ' is-on' : ''}" tabindex="-1" data-rod="${i}" data-bead="upper" aria-label="${beadLabel(i, 'upper', upperOn)}"></button>`;
      const upper = upperOn ? `<span class="ab-gap"></span>${upperBead}` : `${upperBead}<span class="ab-gap"></span>`;
      let lower = '';
      for (let k = 1; k <= 4; k += 1) {
        if (k === rod.lower + 1) lower += '<span class="ab-gap"></span>';
        const on = rod.lower >= k;
        lower += `<button type="button" class="ab-bead${on ? ' is-on' : ''}" tabindex="-1" data-rod="${i}" data-bead="${k}" aria-label="${beadLabel(i, k, on)}"></button>`;
      }
      if (rod.lower === 4) lower += '<span class="ab-gap"></span>';
      const active = i === state.activeRod;
      return `<div class="ab-rod${active ? ' is-active' : ''}" role="spinbutton" tabindex="${active ? 0 : -1}" data-rod="${i}"
        aria-label="${placeName(i, state.rodCount)} rod" aria-valuemin="0" aria-valuemax="9" aria-valuenow="${d}" aria-valuetext="${d}">
        <div class="ab-deck ab-deck-upper">${upper}</div><div class="ab-beam"></div><div class="ab-deck ab-deck-lower">${lower}</div></div>`;
    })
    .join('');
  const hadFocus = frame.contains(document.activeElement);
  frame.innerHTML = html;
  if (hadFocus) frame.querySelector(`.ab-rod[data-rod="${state.activeRod}"]`)?.focus({ preventScroll: true });
  renderValue();
}

function renderValue() {
  const v = abacusValue(state.rods);
  $('ab-value').textContent = formatAbacusValue(v);
  // In Anzan the readout would give the answer away once the abacus is gone.
  const hideReadout = !state.showHint || state.mode === 'anzan';
  $('ab-readout-row').hidden = hideReadout;
}

function setRods(next, { sound = true } = {}) {
  const before = abacusValue(state.rods);
  state.rods = next;
  renderFrame();
  if (sound && abacusValue(next) !== before) cue('tick');
}

function renderTabs() {
  $('ab-tabs').innerHTML = MODES.map(
    ([m, label]) => `<button type="button" role="tab" data-mode="${m}" aria-selected="${String(m === state.mode)}" tabindex="${m === state.mode ? 0 : -1}">${label}</button>`
  ).join('');
}

function renderActions() {
  const parts = ['<button type="button" class="btn btn-outline" data-act="clear">Clear</button>'];
  if (state.mode === 'set' || state.mode === 'solve') {
    parts.unshift('<button type="button" class="btn btn-primary" data-act="check">Check</button>');
    parts.push('<button type="button" class="btn btn-outline" data-act="next">New one</button>');
  }
  if (state.mode === 'anzan') {
    parts.length = 0;
    parts.push(
      '<label class="ab-set"><span class="sr-only">Your answer</span><input id="ab-anzan-answer" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" class="rush-input num" style="max-width:9em" placeholder="Answer" /></label>',
      '<button type="button" class="btn btn-primary" data-act="anzan-check">Check</button>',
      '<button type="button" class="btn btn-outline" data-act="clear">Clear abacus</button>',
      '<button type="button" class="btn btn-outline" data-act="restart">Start again</button>'
    );
  }
  $('ab-actions').innerHTML = parts.join('');
  $('ab-fade-row').hidden = state.mode !== 'anzan';
}

function setFeedback(text, kind = '') {
  const el = $('ab-feedback');
  el.textContent = text;
  el.classList.toggle('is-right', kind === 'right');
  el.classList.toggle('is-wrong', kind === 'wrong');
}

/* ------------------------------------------------------------------ modes */

function newTask() {
  setFeedback('');
  if (state.mode === 'free') {
    state.task = null;
    $('ab-task-title').textContent = 'Free play';
    $('ab-prompt').textContent = 'Move the beads and watch the number.';
  } else if (state.mode === 'set') {
    const digits = Math.min(state.rodCount, kaLevel() === 'KA-3' || !/^KA/.test(state.level || '') ? 4 : 2);
    const target = generateTargetNumber(1 + Math.floor(Math.random() * digits), state.rodCount);
    state.task = { answer: target };
    $('ab-task-title').textContent = 'Set this number';
    $('ab-prompt').textContent = formatAbacusValue(target);
  } else if (state.mode === 'solve') {
    const sum = generateAbacusSum(kaLevel());
    state.task = sum;
    $('ab-task-title').textContent = `Solve on the abacus (${kaLevel()})`;
    $('ab-prompt').textContent = `${formatSumRows(sum.rows)} = ?`;
  } else {
    const sum = generateAbacusSum(kaLevel());
    state.task = sum;
    const opacity = anzanOpacity(state.anzanIndex, state.fadeOver);
    $('ab-task-title').textContent =
      opacity > 0 ? `Anzan: question ${state.anzanIndex + 1} (abacus at ${Math.round(opacity * 100)}%)` : `Anzan: question ${state.anzanIndex + 1}, abacus in your head`;
    $('ab-prompt').textContent = `${formatSumRows(sum.rows)} = ?`;
    const wrap = $('ab-frame-wrap');
    wrap.style.opacity = String(opacity);
    wrap.hidden = opacity === 0;
    wrap.setAttribute('aria-hidden', String(opacity === 0));
    setTimeout(() => $('ab-anzan-answer')?.focus(), 0);
  }
  if (state.mode !== 'anzan') {
    $('ab-frame-wrap').style.opacity = '1';
    $('ab-frame-wrap').hidden = false;
    $('ab-frame-wrap').removeAttribute('aria-hidden');
  }
}

function setMode(mode) {
  state.mode = MODES.some(([m]) => m === mode) ? mode : 'free';
  state.anzanIndex = 0;
  state.rods = emptyRods(state.rodCount);
  renderTabs();
  renderActions();
  renderFrame();
  newTask();
}

function check() {
  if (!state.task) return;
  const v = abacusValue(state.rods);
  if (v === state.task.answer) {
    state.solved += 1;
    setFeedback(`✓ Right! The abacus shows ${formatAbacusValue(v)}.`, 'right');
    cue('correct');
    setTimeout(() => {
      state.rods = emptyRods(state.rodCount);
      renderFrame();
      newTask();
    }, 1200);
  } else {
    setFeedback(`✗ The abacus shows ${state.showHint ? formatAbacusValue(v) : 'a different number'}. Try again.`, 'wrong');
    cue('wrong');
  }
}

function anzanCheck() {
  const input = $('ab-anzan-answer');
  const raw = String(input?.value || '').trim();
  if (!raw || !state.task) return;
  if (Number(raw) === state.task.answer) {
    setFeedback(`✓ Right! ${formatSumRows(state.task.rows)} = ${state.task.answer}`, 'right');
    cue('correct');
    state.anzanIndex += 1;
    setTimeout(() => {
      state.rods = emptyRods(state.rodCount);
      renderFrame();
      renderActions();
      newTask();
    }, 1000);
  } else {
    setFeedback(`✗ Not quite. The answer is ${state.task.answer}. Here is another one.`, 'wrong');
    cue('wrong');
    setTimeout(() => {
      state.rods = emptyRods(state.rodCount);
      renderFrame();
      renderActions();
      newTask();
    }, 1600);
  }
}

/* ------------------------------------------------------------------ input */

/** Colours from an abacus skin bought in the store (the wooden one needs nothing). */
async function applyAbacusSkin() {
  const { extras } = await loadStoreExtras();
  const key = extras?.abacus_skin;
  const css = key ? abacusSkinCss(key) : '';
  if (!css) return;
  const tag = document.createElement('style');
  tag.id = 'ab-skin-style';
  tag.textContent = css;
  document.head.appendChild(tag);
  $('ab-frame')?.setAttribute('data-skin', key);
}

function setupBeadInput() {
  const frame = $('ab-frame');
  let drag = null;

  frame.addEventListener('pointerdown', (e) => {
    const bead = e.target.closest('.ab-bead');
    if (!bead) return;
    e.preventDefault();
    const rod = Number(bead.dataset.rod);
    state.activeRod = rod;
    drag = { rod, bead: bead.dataset.bead === 'upper' ? 'upper' : Number(bead.dataset.bead), y: e.clientY, moved: false, id: e.pointerId };
    try {
      frame.setPointerCapture(e.pointerId);
    } catch {
      // older browsers
    }
  });

  frame.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) < DRAG_PX) return;
    // Upper deck: down = towards the beam. Lower deck: up = towards the beam.
    const toBeam = drag.bead === 'upper' ? dy > 0 : dy < 0;
    drag.moved = true;
    drag.y = e.clientY;
    setRods(dragBead(state.rods, drag.rod, drag.bead, toBeam));
  });

  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && e.type === 'pointerup') setRods(tapBead(state.rods, drag.rod, drag.bead));
    else renderFrame();
    drag = null;
    frame.querySelector(`.ab-rod[data-rod="${state.activeRod}"]`)?.focus({ preventScroll: true });
  };
  frame.addEventListener('pointerup', end);
  frame.addEventListener('pointercancel', end);

  // Keyboard users and screen readers reach the beads through the rod spin buttons, but a
  // bead button that gets a synthetic click (e.g. switch access) still works.
  frame.addEventListener('click', (e) => {
    const bead = e.target.closest('.ab-bead');
    if (!bead || e.detail !== 0) return;
    setRods(tapBead(state.rods, Number(bead.dataset.rod), bead.dataset.bead === 'upper' ? 'upper' : Number(bead.dataset.bead)));
  });

  frame.addEventListener('keydown', (e) => {
    const rodEl = e.target.closest('.ab-rod');
    if (!rodEl) return;
    const i = Number(rodEl.dataset.rod);
    let handled = true;
    if (e.key === 'ArrowLeft') state.activeRod = Math.max(0, i - 1);
    else if (e.key === 'ArrowRight') state.activeRod = Math.min(state.rodCount - 1, i + 1);
    else if (e.key === 'Home') state.activeRod = 0;
    else if (e.key === 'End') state.activeRod = state.rodCount - 1;
    else if (e.key === 'ArrowUp') setRods(stepRod(state.rods, i, 1));
    else if (e.key === 'ArrowDown') setRods(stepRod(state.rods, i, -1));
    else if (/^[0-9]$/.test(e.key)) {
      setRods(setRodDigit(state.rods, i, Number(e.key)));
      state.activeRod = Math.min(state.rodCount - 1, i + 1);
    } else if (e.key === 'Backspace' || e.key === 'Delete') setRods(setRodDigit(state.rods, i, 0));
    else if (e.key === 'Enter' && (state.mode === 'set' || state.mode === 'solve')) check();
    else handled = false;
    if (handled) {
      e.preventDefault();
      renderFrame();
      frame.querySelector(`.ab-rod[data-rod="${state.activeRod}"]`)?.focus();
    }
  });

  frame.addEventListener('focusin', (e) => {
    const rodEl = e.target.closest('.ab-rod');
    if (rodEl && Number(rodEl.dataset.rod) !== state.activeRod) {
      state.activeRod = Number(rodEl.dataset.rod);
      frame.querySelectorAll('.ab-rod').forEach((el) => {
        const on = Number(el.dataset.rod) === state.activeRod;
        el.classList.toggle('is-active', on);
        el.tabIndex = on ? 0 : -1;
      });
    }
  });
}

function setupControls() {
  $('ab-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (btn) setMode(btn.dataset.mode);
  });
  $('ab-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const idx = MODES.findIndex(([m]) => m === state.mode);
    const next = MODES[(idx + (e.key === 'ArrowRight' ? 1 : MODES.length - 1)) % MODES.length][0];
    setMode(next);
    $('ab-tabs').querySelector(`[data-mode="${next}"]`)?.focus();
  });

  $('ab-actions').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'clear') setRods(emptyRods(state.rodCount));
    else if (act === 'check') check();
    else if (act === 'next') {
      setRods(emptyRods(state.rodCount), { sound: false });
      newTask();
    } else if (act === 'anzan-check') anzanCheck();
    else if (act === 'restart') setMode('anzan');
  });
  $('ab-actions').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'ab-anzan-answer') {
      e.preventDefault();
      anzanCheck();
    }
  });

  const rods = $('ab-rods');
  rods.value = String(state.rodCount);
  $('ab-rods-out').textContent = String(state.rodCount);
  rods.addEventListener('input', () => {
    state.rodCount = clampRods(rods.value);
    $('ab-rods-out').textContent = String(state.rodCount);
    state.rods = resizeRods(state.rods, state.rodCount);
    state.activeRod = Math.min(state.activeRod, state.rodCount - 1);
    savePrefs();
    renderFrame();
  });

  const hint = $('ab-hint');
  hint.checked = state.showHint;
  hint.addEventListener('change', () => {
    state.showHint = hint.checked;
    savePrefs();
    renderValue();
  });

  const fade = $('ab-fade');
  fade.value = String(state.fadeOver);
  fade.addEventListener('change', () => {
    const f = Math.max(2, Math.min(20, Math.round(Number(fade.value) || 6)));
    fade.value = String(f);
    state.fadeOver = f;
    savePrefs();
    if (state.mode === 'anzan') setMode('anzan');
  });
}

async function initAbacusPage() {
  const viewer = await requireAuth([...PRACTICE_PAGE_ROLES]);
  if (!viewer) return;
  state.level = viewer.level || 'KA-1';
  readPrefs();
  if (viewer.role === 'student') applyAbacusSkin();
  state.rods = emptyRods(state.rodCount);
  state.activeRod = state.rodCount - 1;
  setupBeadInput();
  setupControls();
  const fromHash = window.location.hash.slice(1);
  setMode(MODES.some(([m]) => m === fromHash) ? fromHash : 'free');
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initAbacusPage);
}
