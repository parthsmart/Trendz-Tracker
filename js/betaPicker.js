/**
 * Trendz Tracker - "Who tries this?" dialog of the Feature switches page (js/betaPicker.js)
 *
 * The owner ticks centres and finds students by name or ID. A pick is
 *   { kind: 'centre' | 'student', id, name, detail }
 * Students are searched in the database, a few at a time, so the dialog stays quick with
 * thousands of students. The dialog itself is #modal-beta in pages/feature-switches.html.
 */

import { isSupabaseConfigured } from './config.js';
import { closeModal, openModal, setupModalListeners } from './modal.js';
import { DemoDB, getSupabase } from './supabaseClient.js';

const MODAL = 'modal-beta';
const MAX_HITS = 8;
const TYPING_PAUSE_MS = 250;

export const samePick = (a, b) => a.kind === b.kind && a.id === b.id;

/** "Baran Centre, Aarav Sharma and 3 more" */
export function picksText(picks = [], show = 3) {
  const names = picks.map((p) => p.name || 'No name');
  if (names.length > show) return `${names.slice(0, show).join(', ')} and ${names.length - show} more`;
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What may go into a database search: letters (any script), digits, spaces, - and '. */
export function cleanTerm(text) {
  return String(text || '').replace(/[^\p{L}\p{M}\p{N} '-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const studentPick = (s) => ({ kind: 'student', id: s.id, name: s.full_name, detail: [s.student_code, s.level].filter(Boolean).join(' · ') });

async function loadCentres() {
  if (!isSupabaseConfigured()) return [{ kind: 'centre', id: 'demo-centre', name: 'Demo Centre', detail: 'DEMO' }];
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('centres').select('id, name, code, status').neq('status', 'archived').order('name');
  if (error) throw new Error('Could not load the centres.');
  return data.map((c) => ({ kind: 'centre', id: c.id, name: c.name, detail: c.code }));
}

async function findStudents(text) {
  const term = cleanTerm(text);
  // An ID such as BAR_01 loses its underscore above; "BAR 01" must still find it.
  const code = term.replace(/ /g, '_');
  if (!isSupabaseConfigured()) {
    const has = (v, t) => String(v || '').toLowerCase().includes(t.toLowerCase());
    return DemoDB.getStudents().filter((s) => s.active !== false && (has(s.full_name, term) || has(s.student_code, code))).slice(0, MAX_HITS).map(studentPick);
  }
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('profiles')
    .select('id, full_name, student_code, level')
    .eq('role', 'student').eq('active', true)
    .or(`full_name.ilike."%${term}%",student_code.ilike."%${code}%"`)
    .order('full_name').limit(MAX_HITS);
  if (error) throw new Error('Could not search. Try again.');
  return data.map(studentPick);
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * Opens the dialog.
 * @param {{ label: string, picks: Array, onSave: (picks: Array) => Promise<void>, onCancel?: () => void }} options
 *   onSave may throw: the dialog stays open and shows the message.
 */
export async function openBetaPicker({ label, picks, onSave, onCancel = () => {} }) {
  const byId = (id) => document.getElementById(id);
  const [search, hits, chosen, centresBox, error, save] = ['beta-search', 'beta-hits', 'beta-chosen', 'beta-centres', 'beta-error', 'beta-save'].map(byId);
  let picked = [...picks];
  let centres = [];
  let found = [];
  let done = false;
  let typing = null;
  let asked = 0;

  const say = (message) => {
    error.textContent = message;
    error.hidden = !message;
  };
  const has = (p) => picked.some((x) => samePick(x, p));
  const toggle = (p, on) => {
    picked = picked.filter((x) => !samePick(x, p));
    if (on) picked.push(p);
    say('');
    draw();
  };

  const row = (p) => {
    const box = el('input', { type: 'checkbox', className: 'custom-checkbox', checked: has(p) });
    box.dataset.pick = `${p.kind}:${p.id}`;
    box.addEventListener('change', () => toggle(p, box.checked));
    return el('label', { className: 'beta-row' }, box, el('span', { textContent: p.name || 'No name' }), el('small', { textContent: p.detail || '' }));
  };

  function draw() {
    const focused = document.activeElement?.dataset?.pick;
    centresBox.replaceChildren(...centres.map(row));
    hits.replaceChildren(...found.map(row));
    const students = picked.filter((p) => p.kind === 'student');
    chosen.replaceChildren(...students.map((p) => {
      const chip = el('button', { type: 'button', className: 'beta-chip', textContent: `${p.name || 'No name'} ×`, title: p.detail || '' });
      chip.setAttribute('aria-label', `Remove ${p.name || 'student'}`);
      chip.addEventListener('click', () => { toggle(p, false); search.focus(); });
      return chip;
    }));
    save.disabled = picked.length === 0;
    if (focused) document.querySelector(`#${MODAL} [data-pick="${CSS.escape(focused)}"]`)?.focus();
  }

  async function runSearch() {
    const mine = ++asked;
    found = [];
    const enough = cleanTerm(search.value).length >= 2;
    hits.dataset.note = '';
    if (enough) {
      try {
        const list = await findStudents(search.value);
        if (mine !== asked) return;
        found = list;
        if (!list.length) hits.dataset.note = 'No student found.';
      } catch (err) {
        if (mine === asked) say(err.message);
      }
    }
    draw();
  }

  byId('beta-title').textContent = `Who tries ${label}?`;
  search.value = '';
  hits.dataset.note = '';
  centresBox.textContent = 'Loading centres…';
  say('');
  search.oninput = () => {
    clearTimeout(typing);
    typing = setTimeout(runSearch, TYPING_PAUSE_MS);
  };
  save.onclick = async () => {
    save.disabled = true;
    try {
      await onSave(picked);
      done = true;
      closeModal(MODAL);
    } catch (err) {
      say(err?.message || 'Could not save the beta.');
      save.disabled = false;
    }
  };

  setupModalListeners();
  const modal = byId(MODAL);
  // Closed by ×, Cancel, Escape or a click outside: the switch goes back to where it was.
  const watch = new MutationObserver(() => {
    if (modal.classList.contains('is-open')) return;
    watch.disconnect();
    clearTimeout(typing);
    asked += 1;
    if (!done) onCancel();
  });
  openModal(MODAL);
  watch.observe(modal, { attributes: true, attributeFilter: ['class'] });

  save.disabled = true;
  try {
    centres = await loadCentres();
  } catch (err) {
    say(err.message);
  }
  // A picked centre that is archived now stays listed, so it can be removed.
  centres.push(...picked.filter((p) => p.kind === 'centre' && !centres.some((c) => samePick(c, p))));
  draw();
}
