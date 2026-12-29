/**
 * Trendz Tracker - own daily tasks for Grandmaster students (js/ownTasks.js)
 *
 * Grandmaster students add their own tasks to My Day, next to what their teacher gives.
 * Migrations 81 and 84: my_own_tasks(), add_own_task(), remove_own_task().
 * The database counts what is done; any matching practice of the day counts.
 *
 * One finished own task makes the day count for the streak (decided by the database). The
 * links carry no task ID, so the practice page applies the student's normal practice access.
 */

import { DRILL_CATALOG } from './drillCatalog.js';
import { MEMORIAD_MODULES, formatTaskTarget, normalizeTaskInput, optionsForSection, requiredCountLabelForSection } from './todoForm.js';
import {
  fetchStudentEffectiveAccess, isBasicsCategoryAllowed, isElementDrillAllowed, isFlashAllowed, isMemoriadAllowed,
} from './studentAccess.js';
import { isFeatureVisible } from './featureFlags.js';
import { openModal, closeModal, setupModalListeners } from './modal.js';
import { showToast } from './toast.js';

export const OWN_TASK_LEVELS = Object.freeze(['Grandmaster']);
export const OWN_TASK_LIMIT = 10;
const DEMO_KEY = 'trendz_demo_own_tasks_v1';
const MODAL_ID = 'modal-own-task';

export function canChooseOwnTasks(profile) {
  return profile?.role === 'student' && OWN_TASK_LEVELS.includes(profile.level) && isFeatureVisible('own_tasks', profile);
}

/** "2d2r", "Any activity in Elements", "2 digits, 10 numbers, 1.0 s" */
export function ownTaskTitle(task, categories = []) {
  return formatTaskTarget(task, categories).text;
}

/** An own task in the shape My Day uses for todo_for() rows. No task_id on purpose (see above). */
export function toMyDayTask(task, categories = []) {
  return {
    task_title: ownTaskTitle(task, categories),
    task_section: task.section,
    task_category_id: task.category_id,
    task_activity_key: task.activity_key,
    flash_digits: task.flash_digits,
    flash_count: task.flash_count,
    flash_speed_ms: task.flash_speed_ms,
    flash_mode: task.flash_mode,
    required_count: task.required_count,
    done_count: task.done_count,
    done: task.done === true,
  };
}

/** The types and activities this student may practise: [{ section, label, options }]. */
export function ownTaskChoices(categories = [], access = null, { memoriad = true } = {}) {
  const rules = access || {};
  const pick = (section, allowed) =>
    optionsForSection(section, categories, DRILL_CATALOG, MEMORIAD_MODULES).filter((o) => allowed(o));
  return [
    { section: 'basics', label: 'Basics', options: pick('basics', (o) => isBasicsCategoryAllowed({ id: o.value, name: o.label }, rules.basics)) },
    { section: 'flash', label: 'Flash Anzan', options: [], open: isFlashAllowed(rules.flash) },
    { section: 'elements', label: 'Elements', options: pick('elements', (o) => isElementDrillAllowed(o.value, rules.elements)) },
    { section: 'memoriad', label: 'Memoriad', options: memoriad ? pick('memoriad', (o) => isMemoriadAllowed(o.value, null, rules.memoriad)) : [] },
    { section: 'round', label: 'Jr.MCWC', options: rules.main_round?.eligible === false ? [] : pick('round', () => true) },
  ].filter((c) => (c.section === 'flash' ? c.open : c.options.length > 0));
}

/* ------------------------------------------------------------------ data */

function demoTasks(studentId) {
  let rows = [];
  try {
    rows = JSON.parse(localStorage.getItem(DEMO_KEY) || '[]');
  } catch {
    rows = [];
  }
  return { rows, mine: rows.filter((r) => r.student_id === studentId) };
}

async function call(supabase, fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Could not reach your tasks. Please try again.');
  return Array.isArray(data) ? data : [];
}

export async function fetchOwnTasks(studentId, supabase) {
  return supabase ? call(supabase, 'my_own_tasks') : demoTasks(studentId).mine;
}

async function addOwnTask(studentId, supabase, task) {
  if (supabase) return call(supabase, 'add_own_task', { p_task: task });
  const row = { ...task, id: `own-${Date.now()}`, student_id: studentId, done_count: 0, done: false };
  localStorage.setItem(DEMO_KEY, JSON.stringify([...demoTasks(studentId).rows, row]));
  return demoTasks(studentId).mine;
}

async function removeOwnTask(studentId, supabase, id) {
  if (supabase) return call(supabase, 'remove_own_task', { p_id: id });
  localStorage.setItem(DEMO_KEY, JSON.stringify(demoTasks(studentId).rows.filter((r) => r.id !== id)));
  return demoTasks(studentId).mine;
}

/* ------------------------------------------------------------------ page */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const optionHtml = (o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`;

const MODAL_HTML = `
  <div class="modal-dialog">
    <div class="modal-header">
      <div>
        <h3 class="modal-title" id="own-task-title">Add my own task</h3>
        <p class="modal-subtitle">It comes back every day until you remove it. Finish any one of your own tasks and the day counts for your streak.</p>
      </div>
      <button type="button" class="modal-close" data-close-modal="${MODAL_ID}" aria-label="Close">&times;</button>
    </div>
    <form id="form-own-task" novalidate>
      <div class="modal-body">
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="own-section">Type</label>
            <select id="own-section" class="form-select"></select>
          </div>
          <div class="form-group">
            <label class="form-label" for="own-count" id="own-count-label">Rounds per day</label>
            <input type="number" id="own-count" class="form-input num" min="1" max="50" step="1" value="1" inputmode="numeric" />
          </div>
        </div>
        <div class="form-group" id="own-target-group">
          <label class="form-label" for="own-target">Activity</label>
          <select id="own-target" class="form-select"></select>
        </div>
        <div id="own-flash-group" hidden>
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="own-digits">Digits</label>
              <select id="own-digits" class="form-select"><option value="">Any</option>${[1, 2, 3, 4, 5].map((d) => `<option>${d}</option>`).join('')}</select>
            </div>
            <div class="form-group">
              <label class="form-label" for="own-numbers">Numbers in the question</label>
              <input type="number" id="own-numbers" class="form-input num" min="2" max="1000" placeholder="Any" inputmode="numeric" />
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="own-speed">Seconds per number</label>
              <input type="number" id="own-speed" class="form-input num" min="0.2" max="5" step="0.1" placeholder="Any" inputmode="decimal" />
            </div>
            <div class="form-group">
              <label class="form-label" for="own-mode">Mode</label>
              <select id="own-mode" class="form-select">
                <option value="">Any</option><option value="add">Add only</option>
                <option value="add_sub">Add and subtract</option><option value="simple">Simple (no formula)</option>
              </select>
            </div>
          </div>
        </div>
        <div id="own-error" class="form-error" role="alert"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-close-modal="${MODAL_ID}">Cancel</button>
        <button type="submit" class="btn btn-primary" id="own-save">Add task</button>
      </div>
    </form>
  </div>`;

/**
 * Loads the student's own tasks and wires "+ Add my own task" (#btn-add-own-task).
 * @param {{ profile: object, supabase: object|null, DemoDB?: object, getCategories: () => object[], onChange: () => void }} options
 * @returns {Promise<{ list: () => object[], remove: (id: string) => Promise<void> }|null>} null when not for this student
 */
export async function setupOwnTasks({ profile, supabase, DemoDB = null, getCategories, onChange }) {
  const button = document.getElementById('btn-add-own-task');
  if (!button || !canChooseOwnTasks(profile)) return null;
  let tasks = await fetchOwnTasks(profile.id, supabase);
  let choices = [];
  const $ = (id) => document.getElementById(id);

  const modal = document.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'modal-backdrop';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-hidden', 'true');
  modal.setAttribute('aria-labelledby', 'own-task-title');
  modal.innerHTML = MODAL_HTML;
  document.body.append(modal);
  setupModalListeners();

  const showSection = () => {
    const section = $('own-section').value;
    const isFlash = section === 'flash';
    $('own-target-group').hidden = isFlash;
    $('own-flash-group').hidden = !isFlash;
    $('own-count-label').textContent = requiredCountLabelForSection(section);
    $('own-target').innerHTML = [
      { value: '', label: 'Any activity' }, ...(choices.find((c) => c.section === section)?.options || []),
    ].map(optionHtml).join('');
  };

  $('own-section').addEventListener('change', showSection);
  button.addEventListener('click', async () => {
    if (tasks.length >= OWN_TASK_LIMIT) {
      showToast('info', `You can have up to ${OWN_TASK_LIMIT} own tasks. Remove one first.`);
      return;
    }
    const res = await fetchStudentEffectiveAccess(profile.id, { supabase, isDemo: !supabase, DemoDB }).catch(() => null);
    choices = ownTaskChoices(getCategories(), res?.ok ? res.settings : null, { memoriad: isFeatureVisible('memoriad', profile) });
    $('form-own-task').reset();
    $('own-error').textContent = '';
    $('own-section').innerHTML = choices.map((c) => optionHtml({ value: c.section, label: c.label })).join('');
    showSection();
    openModal(MODAL_ID);
  });

  $('form-own-task').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { value, errors } = normalizeTaskInput({
      title: 'Own task', // only for the shared check; no title is stored
      section: $('own-section').value,
      target: $('own-target').value,
      required_count: $('own-count').value,
      flash_digits: $('own-digits').value,
      flash_count: $('own-numbers').value,
      flash_speed_ms: $('own-speed').value,
      flash_mode: $('own-mode').value,
    });
    if (errors) {
      $('own-error').textContent = Object.values(errors).join(' ');
      return;
    }
    const { section, category_id, activity_key, flash_digits, flash_count, flash_speed_ms, flash_mode, required_count } = value;
    $('own-save').disabled = true;
    try {
      tasks = await addOwnTask(profile.id, supabase, {
        section, category_id, activity_key, flash_digits, flash_count, flash_speed_ms, flash_mode, required_count,
      });
      closeModal(MODAL_ID);
      showToast('success', 'Added to My Day.');
      onChange();
    } catch (err) {
      $('own-error').textContent = err.message;
    } finally {
      $('own-save').disabled = false;
    }
  });
  button.hidden = false;

  return {
    list: () => tasks,
    remove: async (id) => {
      try {
        tasks = await removeOwnTask(profile.id, supabase, id);
        showToast('info', 'Removed from My Day.');
        onChange();
      } catch (err) {
        showToast('error', err.message);
      }
    },
  };
}
