/**
 * Trendz Tracker - tick levels or students (js/audiencePicker.js)
 *
 * The "Who gets this task?" menu on the Daily To-Do page. The state is
 *   { levels: string[], studentIds: string[] }
 *
 * Owners and directors tick a whole level: it is saved as a level, so students who join
 * or move up to it later get the task too. Unticking one student of a ticked level turns
 * the level into its other students, by name. Teachers can only name students, so for
 * them a level's tickbox is a shortcut that ticks their students of that level.
 *
 * The first half is pure (tests/audiencePicker.test.js); createAudiencePicker draws it.
 */

import { STUDENT_LEVELS, sortLevels } from '../shared/levels.js';

export const NO_LEVEL = 'No level';

const levelOf = (s) => (STUDENT_LEVELS.includes(s?.level) ? s.level : NO_LEVEL);
const uniq = (list) => [...new Set(list)];

/** Groups in level order. `allLevels` also lists levels that have no students yet. */
export function groupByLevel(students = [], { allLevels = false } = {}) {
  const groups = new Map((allLevels ? STUDENT_LEVELS : []).map((l) => [l, []]));
  for (const s of students) {
    const key = levelOf(s);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return sortLevels([...groups.keys()]).map((level) => ({ level, students: groups.get(level) }));
}

/** Ticks or unticks a level's own box. */
export function tickLevel(state, level, on, students, { wholeLevels = true } = {}) {
  const ids = students.filter((s) => levelOf(s) === level).map((s) => s.id);
  const levels = state.levels.filter((l) => l !== level);
  const others = state.studentIds.filter((id) => !ids.includes(id));
  if (!on) return { levels, studentIds: others };
  if (wholeLevels && level !== NO_LEVEL) return { levels: sortLevels([...levels, level]), studentIds: others };
  return { levels, studentIds: uniq([...others, ...ids]) };
}

/** Ticks or unticks one student. */
export function tickStudent(state, id, on, students) {
  const student = students.find((s) => s.id === id);
  const level = student ? levelOf(student) : null;
  if (state.levels.includes(level)) {
    if (on) return state;
    const rest = students.filter((s) => levelOf(s) === level && s.id !== id).map((s) => s.id);
    return { levels: state.levels.filter((l) => l !== level), studentIds: uniq([...state.studentIds, ...rest]) };
  }
  const without = state.studentIds.filter((x) => x !== id);
  return { levels: state.levels, studentIds: on ? [...without, id] : without };
}

export function isEmptyAudience(state) {
  return state.levels.length === 0 && state.studentIds.length === 0;
}

/** "Level 3, Master and 2 students" */
export function audienceText({ levels = [], studentIds = [] } = {}) {
  const parts = sortLevels(levels);
  if (studentIds.length) parts.push(`${studentIds.length} ${studentIds.length === 1 ? 'student' : 'students'}`);
  if (parts.length < 2) return parts[0] || '';
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** What a daily_tasks row says about who gets it (with its embedded recipients). */
export function audienceOfTask(task = {}) {
  const studentIds = (task.daily_task_recipients || []).map((r) => r.student_id);
  if (task.target_scope === 'targeted') return { all: false, levels: task.levels || [], studentIds };
  return { all: !task.level, levels: task.level ? [task.level] : [], studentIds: [] };
}

/* ------------------------------------------------------------------ drawing */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * @param {HTMLElement} container
 * @param {{ wholeLevels?: boolean, onChange?: (state) => void }} options
 */
export function createAudiencePicker(container, { wholeLevels = true, onChange = () => {} } = {}) {
  let state = { levels: [], studentIds: [] };
  let students = [];
  const open = new Set();

  const search = el('input', {
    type: 'search', className: 'form-input ap-search', placeholder: 'Find a student by name or ID', autocomplete: 'off',
  });
  search.setAttribute('aria-label', 'Find a student by name or ID');
  const list = el('div', { className: 'ap-list' });
  const count = el('div', { className: 'ap-count' });
  count.setAttribute('aria-live', 'polite');
  container.classList.add('ap');
  container.replaceChildren(search, list, count);

  const change = (next) => {
    state = next;
    draw();
    onChange(state);
  };

  function studentRow(s, checked) {
    const box = el('input', { type: 'checkbox', className: 'custom-checkbox', checked });
    box.dataset.key = `s:${s.id}`;
    box.addEventListener('change', () => change(tickStudent(state, s.id, box.checked, students)));
    const paused = s.active === false ? ' (not active)' : '';
    return el('label', { className: 'ap-row ap-student' }, box,
      el('span', { textContent: `${s.full_name || 'Student'}${paused}` }),
      el('span', { className: 'ap-code num', textContent: s.student_code || '' }));
  }

  function draw() {
    const focusKey = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const term = search.value.trim().toLowerCase();
    const hit = (s) => `${s.full_name || ''} ${s.student_code || ''}`.toLowerCase().includes(term);
    const groups = groupByLevel(students, { allLevels: wholeLevels })
      .map((g) => ({ ...g, shown: term ? g.students.filter(hit) : g.students }))
      .filter((g) => !term || g.shown.length > 0);

    list.replaceChildren(...groups.map((g) => {
      const whole = state.levels.includes(g.level);
      const picked = g.students.filter((s) => whole || state.studentIds.includes(s.id)).length;
      const isOpen = Boolean(term) || open.has(g.level);
      const full = whole || (picked > 0 && picked === g.students.length && (!wholeLevels || g.level === NO_LEVEL));

      const box = el('input', { type: 'checkbox', className: 'custom-checkbox', checked: full });
      box.indeterminate = !full && picked > 0;
      box.dataset.key = `l:${g.level}`;
      box.addEventListener('change', () => change(tickLevel(state, g.level, box.checked, students, { wholeLevels })));

      const info = whole ? 'Whole level' : picked ? `${picked} of ${g.students.length}` : `${g.students.length}`;
      const head = el('div', { className: 'ap-row ap-level' },
        el('label', {}, box, el('span', { textContent: g.level })),
        el('span', { className: 'ap-info num', textContent: info }));
      if (g.students.length && !term) {
        const toggle = el('button', { type: 'button', className: 'ap-toggle', textContent: isOpen ? 'Hide' : 'Students' });
        toggle.dataset.key = `t:${g.level}`;
        toggle.setAttribute('aria-expanded', String(isOpen));
        toggle.setAttribute('aria-label', `${isOpen ? 'Hide' : 'Show'} students of ${g.level}`);
        toggle.addEventListener('click', () => {
          if (isOpen) open.delete(g.level);
          else open.add(g.level);
          draw();
        });
        head.append(toggle);
      }
      return el('div', {}, head,
        ...(isOpen ? g.shown.map((s) => studentRow(s, whole || state.studentIds.includes(s.id))) : []));
    }));
    if (groups.length === 0) {
      list.append(el('div', { className: 'form-hint ap-empty', textContent: term ? 'No student found.' : 'No students yet.' }));
    }
    count.textContent = isEmptyAudience(state) ? 'Nobody ticked yet.' : `Goes to: ${audienceText(state)}`;
    if (focusKey) [...list.querySelectorAll('[data-key]')].find((n) => n.dataset.key === focusKey)?.focus();
  }

  search.addEventListener('input', draw);
  // Enter in the search box must not save the form.
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

  return {
    /** Inactive students are listed only while they are already ticked. */
    set({ levels = [], studentIds = [] }, allStudents) {
      state = { levels: sortLevels(levels), studentIds: [...studentIds] };
      students = allStudents.filter((s) => s.active !== false || studentIds.includes(s.id));
      search.value = '';
      open.clear();
      for (const s of students) if (studentIds.includes(s.id)) open.add(levelOf(s));
      draw();
    },
    get: () => state,
  };
}
