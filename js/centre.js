/**
 * Trendz Tracker — centre head panel (js/centre.js, pages/centre.html)
 *
 * For centre heads and vice heads (and owners / directors looking at one
 * centre). Everything is read and changed through the centre_* database
 * functions from migration 36, which check the caller's centre and rank.
 * Accounts are created and passwords reset through the API routes, which
 * re-check the centre (api/_centreScope.js). Vice heads are appointed with
 * set_person_role().
 */

import { requireAuth } from './guard.js';
import { DemoDB, getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { openModal, closeModal, setupModalListeners } from './modal.js';
import { showToast } from './toast.js';
import { createStudent, createTeacher, resetStudentPassword } from './api.js';
import { isNetworkRole } from './roles.js';
import { buildXlsx } from './xlsx.js';
import { openMoveStudentDialog } from './moveStudent.js';
import { describeAudit, readActiveCentre, roleName } from './networkModel.js';
import { formatUserCode, nextFreeUserCode, userCodePrefix } from '../shared/userCodes.js';
import { renderStaffHome } from './staffHome.js';
import { markCentreRailSection } from './appRail.js';
import { setupPanelMenus } from './panelMenu.js';
import { loadPracticePulse, weekPulse, weekPulseHtml } from './practicePulse.js';
import { autoPauseButton, inactivityLabel, loadInactivityOverview, setStudentAutoPause } from './inactivity.js';
import { demoOverview, slippingAway, slippingAwayHtml } from './slippingAway.js';
import {
  PERMISSION_FIELDS,
  SETTINGS_FIELDS,
  STUDENT_LEVELS,
  assignmentMap,
  backupFileName,
  backupSheets,
  canOpenCentrePanel,
  centreHomeSummary,
  filterStudents,
  lastPractisedLabel,
  panelCapabilities,
  splitPeople,
  teacherPermissions,
  validateNewPerson,
  validatePassword,
  validatePersonEdit,
  validateSettings,
  viceCandidates,
} from './centreModel.js';

const state = {
  actor: null,
  demo: false,
  network: false,
  centreId: null,
  centre: null,
  myRole: null,
  caps: panelCapabilities(null, false),
  people: [],
  permissions: [],
  assignments: [],
  audit: [],
  tab: 'home',
  todayData: null,
  query: '',
  status: 'all',
};

const $ = (id) => document.getElementById(id);

function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showError(id, message) {
  const el = $(id);
  if (!el) return;
  el.textContent = message || '';
  el.style.display = message ? 'block' : 'none';
}

function personById(id) {
  return state.people.find((p) => p.id === id) || null;
}

async function rpc(fn, args) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'That did not work. Try again.');
  return data;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

function demoPanel() {
  const me = state.actor;
  const centre = {
    id: 'demo-centre-brn', name: 'Baran Centre', code: 'BRN', kind: 'centre', status: 'active',
    is_default: true, city: 'Baran', settings: { phone: '', address: '', email: '', notes: '' },
  };
  const students = (DemoDB.getStudents?.() || [])
    .filter((s) => s.role === 'student')
    .map((s) => ({
      id: s.id, student_code: s.student_code, full_name: s.full_name, role: 'student',
      level: s.level || null, active: s.active !== false, deleted_at: s.deleted_at || null,
    }));
  const myRole = me.network_role || me.role;
  const people = [
    ...(myRole === 'centre_head' ? [] : [{ id: 'demo-head-brn', student_code: 'BRNHEAD', full_name: 'Meena Joshi', role: 'centre_head', active: true }]),
    ...(['centre_head', 'vice_centre_head'].includes(myRole)
      ? [{ id: me.id, student_code: me.student_code || 'ME', full_name: me.full_name || 'Me', role: myRole, active: true }]
      : []),
    { id: 'demo-teacher-1', student_code: 'TCH01', full_name: 'Anita Sharma', role: 'teacher', level: 'Teacher', active: true },
    { id: 'demo-teacher-2', student_code: 'TCH02', full_name: 'Vikas Rao', role: 'teacher', level: 'Teacher', active: true },
    ...students,
  ];
  const firstStudents = students.slice(0, 3).map((s) => ({ teacher_id: 'demo-teacher-1', student_id: s.id }));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const ago = (n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  state.todayData = {
    today: day,
    students: students.map((s, i) => ({
      id: s.id,
      today_entries: i % 3 === 0 ? 2 : 0,
      last_entry: i % 3 === 0 ? day : (i === 4 ? null : ago(i + 1)),
      pending_review: i % 2,
    })),
  };
  return {
    centre,
    my_role: myRole,
    can_head: myRole !== 'vice_centre_head',
    people,
    permissions: [],
    assignments: firstStudents,
  };
}

async function resolveCentreId() {
  const param = new URLSearchParams(window.location.search).get('centre');
  if (!state.network) return null; // heads always use their own centre
  if (param) return param;
  if (state.demo) return 'demo-centre-brn';
  const supabase = await getSupabase();
  const { data: centres } = await supabase.from('centres').select('id, is_default, status').order('name');
  const saved = readActiveCentre(window.localStorage, centres || []);
  if (saved && saved !== 'network') return saved;
  return (centres || []).find((c) => c.is_default)?.id || null;
}

async function loadData() {
  if (state.demo) {
    if (!state.centre) {
      const d = demoPanel();
      applyPanel(d);
    }
    return;
  }
  const data = await rpc('centre_panel', { p_centre: state.centreId });
  applyPanel(data || {});
  try {
    // Migration 60. Without it the home simply leaves out the practice numbers.
    state.todayData = await rpc('centre_today', { p_centre: state.centre?.id || state.centreId });
  } catch {
    state.todayData = null;
  }
  // Migration 65: this week vs last week (null until it is on the server).
  state.pulse = await loadPracticePulse(await getSupabase(), state.centre?.id || state.centreId);
  // Migration 63: last practice day per student, for the "Slipping away" card.
  state.idle = await loadInactivityOverview(state.network ? (state.centre?.id || state.centreId) : null);
  state.audit = [];
  if (state.caps.audit && state.centre?.id) {
    const supabase = await getSupabase();
    const { data: audit } = await supabase
      .from('role_audit')
      .select('id, at, actor_id, actor_role, target_id, centre_id, action, before, after')
      .eq('centre_id', state.centre.id)
      .order('at', { ascending: false })
      .limit(50);
    state.audit = audit || [];
  }
}

function applyPanel(d) {
  state.centre = d.centre || null;
  state.centreId = state.centre?.id || state.centreId;
  state.myRole = d.my_role || state.actor?.network_role || state.actor?.role;
  state.caps = panelCapabilities(state.myRole, d.can_head);
  state.people = d.people || [];
  state.permissions = d.permissions || [];
  state.assignments = d.assignments || [];
}

async function reload() {
  showError('centre-error', '');
  try {
    await loadData();
  } catch (err) {
    showError('centre-error', err.message || 'Could not load the centre.');
  }
  renderAll();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------


function renderHeader() {
  const c = state.centre;
  $('centre-name').textContent = c ? c.name : 'Centre';
  $('centre-actor-role').textContent = roleName(state.myRole) || 'Staff';
  $('centre-subtitle').textContent = c ? `Code ${c.code}${c.city ? ` · ${c.city}` : ''}` : '';
  $('centre-today').textContent = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
  document.title = c ? `${c.name} — Trendz Tracker` : 'Centre — Trendz Tracker';
  const banner = $('centre-viewing-banner');
  if (state.network && c) {
    banner.textContent = `Viewing ${c.name} as ${roleName(state.myRole)}. Changes are recorded under your name.`;
    banner.style.display = 'block';
    $('centre-back-network').style.display = '';
    $('centre-network-links').style.display = '';
  } else {
    banner.style.display = 'none';
  }
  if (c && c.status !== 'active') {
    showError('centre-error', `This centre is ${c.status}. Ask the owner or a director to reactivate it.`);
  }
}

function initial(name) {
  return (String(name || '').replace(/\(.*?\)/g, '').trim().match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase();
}

function whoCell(p, sub = '') {
  return `<div class="pn-who"><span class="pn-av" aria-hidden="true">${esc(initial(p.full_name))}</span>
    <span style="min-width: 0;"><b>${esc(p.full_name || p.student_code)}</b><small class="num">${esc(sub || p.student_code || '')}</small></span></div>`;
}

function summary() {
  return centreHomeSummary({ people: state.people, assignments: state.assignments, todayData: state.todayData, pulse: state.pulse });
}

/** "Slipping away": active students with no practice for 3 to 6 days. */
function renderSlipping() {
  const section = $('centre-slipping');
  const box = $('centre-slipping-list');
  if (!section || !box) return;
  const students = state.people.filter((p) => p.role === 'student');
  const overview = state.demo
    ? demoOverview(students, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()))
    : state.idle;
  const list = slippingAway(overview, students);
  const html = slippingAwayHtml(list, state.actor?.full_name);
  section.hidden = !html;
  box.innerHTML = html;
  const count = $('centre-slipping-count');
  if (count) count.textContent = String(list.length);
}

function renderHome() {
  const sum = summary();
  const kpi = (label, value, { sub = '', tone = '', bar = null, goto = '', filter = '' } = {}) => {
    const tag = goto ? 'button' : 'div';
    const attrs = goto ? ` type="button" data-goto="${goto}"${filter ? ` data-filter="${filter}"` : ''}` : '';
    const barHtml = bar === null ? '' : `<div class="pn-bar" aria-hidden="true"><span style="width: ${Math.max(0, Math.min(100, bar))}%"></span></div>`;
    return `<${tag} class="pn-kpi${tone ? ` is-${tone}` : ''}"${attrs}><span class="lbl">${label}</span><span class="val num">${value}</span>${barHtml}${sub ? `<span class="sub">${sub}</span>` : ''}</${tag}>`;
  };
  const hasToday = sum.practisedToday !== null;
  const pct = hasToday && sum.activeStudents ? Math.round((100 * sum.practisedToday) / sum.activeStudents) : 0;
  $('centre-stats').innerHTML = [
    kpi('👥 Active students', esc(sum.activeStudents), { sub: `${esc(sum.totalStudents)} in total`, goto: 'students', filter: 'active' }),
    hasToday
      ? kpi('✅ Practised today', `${esc(sum.practisedToday)} <small>of ${esc(sum.activeStudents)}</small>`, { tone: pct >= 70 ? 'good' : '', bar: pct, sub: `${pct}% of active students` })
      : kpi('🧑‍🏫 Teachers', esc(sum.teacherCards.length), { goto: 'teachers' }),
    hasToday
      ? kpi('⏰ Not practised', esc(sum.notPractised.length), { tone: sum.notPractised.length ? 'warn' : 'good', sub: 'Tap to see who', goto: 'students', filter: 'notpractised' })
      : kpi('🧭 No teacher', esc(sum.unassigned.length), { tone: sum.unassigned.length ? 'warn' : '', goto: 'students', filter: 'noteacher' }),
    hasToday
      ? kpi('🔍 Waiting for review', esc(sum.pendingReview), { sub: 'Scores from the last 7 days' })
      : kpi('🎖️ Head', esc(splitPeople(state.people).head?.full_name || 'None')),
  ].join('');

  const wk = weekPulse(state.pulse);
  const pulseEl = $('centre-pulse');
  if (pulseEl) {
    pulseEl.hidden = !wk;
    pulseEl.innerHTML = wk ? weekPulseHtml(wk) : '';
  }

  $('centre-alerts').innerHTML = sum.unassigned.length
    ? `<div class="pn-alert" role="status"><span aria-hidden="true">🧭</span><span><b>${esc(sum.unassigned.length)} active student${sum.unassigned.length === 1 ? ' has' : 's have'} no teacher.</b> Give them a teacher so someone follows their practice.</span>
        <button type="button" class="btn btn-outline btn-sm" data-goto="students" data-filter="noteacher">Show them</button></div>`
    : '';

  renderSlipping();

  const np = $('centre-notpractised');
  if (!hasToday) {
    np.innerHTML = '<div class="pn-empty">Practice numbers will show here once the latest update is on the server.</div>';
  } else if (!sum.notPractised.length) {
    np.innerHTML = '<div class="pn-empty is-good">🎉 Every active student has practised today.</div>';
  } else {
    const max = 8;
    np.innerHTML = `<ul class="pn-rows">${sum.notPractised.slice(0, max).map((s) => {
      const label = lastPractisedLabel(s.last_entry, sum.day);
      const old = !s.last_entry || (s.last_entry && label.includes('days'));
      const teacher = sum.teacherOf.get(s.id)?.join(', ');
      return `<li>${whoCell(s, `${s.student_code}${teacher ? ` · ${teacher}` : ' · no teacher'}`)}<span class="pn-dot${old ? ' is-warn' : ''}">${esc(label)}</span></li>`;
    }).join('')}${sum.notPractised.length > max ? `<li class="pn-more">and ${sum.notPractised.length - max} more</li>` : ''}</ul>`;
  }

  const tc = $('centre-teachercards');
  tc.innerHTML = sum.teacherCards.length
    ? `<div class="pn-tcards">${sum.teacherCards.map((c) => teacherCard(c, hasToday)).join('')}</div>`
    : '<div class="pn-empty">No teachers yet. Add one, then give them their students.</div>';
}

function teacherCard(c, hasToday) {
  const t = c.teacher;
  const pct = hasToday && c.students ? Math.round((100 * c.practisedToday) / c.students) : 0;
  const meta = c.students
    ? `${c.students} student${c.students === 1 ? '' : 's'}${hasToday ? ` · ${c.practisedToday} practised today` : ''}${c.pendingReview ? ` · <span class="pn-warn-text">${c.pendingReview} to review</span>` : ''}`
    : '<span class="pn-warn-text">No students yet</span>';
  return `<div class="pn-tcard${t.active ? '' : ' is-off'}">
      <span class="pn-av" aria-hidden="true">${esc(initial(t.full_name))}</span>
      <div style="min-width: 0;"><b>${esc(t.full_name)}</b> ${t.active ? '' : '<span class="badge badge-warning">Paused</span>'}
        <div class="meta num">${esc(t.student_code)} · ${meta}</div>
        ${hasToday && c.students ? `<div class="pn-bar" aria-hidden="true"><span style="width: ${pct}%"></span></div>` : ''}</div>
      <button type="button" class="btn btn-outline btn-sm" data-action="teacher" data-id="${esc(t.id)}">Students and permissions</button>
    </div>`;
}

function renderTabs() {
  document.querySelectorAll('[data-head-only]').forEach((el) => {
    el.hidden = !state.caps.deleteRestore;
  });
  if (!state.caps.settings && (state.tab === 'settings' || state.tab === 'backup')) state.tab = 'home';
  document.querySelectorAll('#centre-tabs [data-tab]').forEach((b) => {
    const on = b.dataset.tab === state.tab;
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
  });
  markCentreRailSection(state.tab);
  document.querySelectorAll('[data-panel]').forEach((p) => {
    p.hidden = p.dataset.panel !== state.tab;
  });
}

/** inactivity_overview() row for one student (migrations 63 / 78), or null. */
function idleRow(p) {
  return (state.idle?.students || []).find((s) => s.id === p.id) || null;
}

function personActions(p) {
  const caps = state.caps;
  const item = (action, label, icon, danger = false) =>
    `<button type="button" role="menuitem" data-action="${action}" data-id="${esc(p.id)}"${danger ? ' class="is-danger"' : ''}><span aria-hidden="true">${icon}</span>${label}</button>`;
  if (p.deleted_at) {
    return caps.deleteRestore ? `<button type="button" class="btn btn-outline btn-sm" data-action="restore" data-id="${esc(p.id)}">Restore</button>` : '';
  }
  const items = [];
  if (p.role === 'student' && p.active) items.push(item('move', 'Move to another teacher', '🔀'));
  if (p.role === 'teacher') items.push(item('teacher', 'Students and permissions', '🧑‍🏫'));
  items.push(item('edit', p.role === 'teacher' ? 'Edit name' : 'Edit name or level', '✏️'));
  items.push(item('password', 'Reset password', '🔑'));
  items.push('<hr />');
  items.push(p.active ? item('deactivate', 'Pause (can\'t sign in)', '⏸️') : item('activate', 'Activate again', '▶️'));
  const auto = p.role === 'student' ? autoPauseButton(idleRow(p), state.idle?.state) : null;
  if (auto) items.push(item(auto.on ? 'autopause-off' : 'autopause-on', auto.label, auto.on ? '🛡️' : '⏰'));
  if (caps.deleteRestore) items.push(item('delete', 'Delete', '🗑️', true));
  return `<details class="pn-menu"><summary aria-label="Manage ${esc(p.full_name)}">Manage</summary><div class="pn-menu-pop" role="menu">${items.join('')}</div></details>`;
}

function statusBadge(p) {
  if (p.deleted_at) return '<span class="badge badge-neutral">Deleted</span>';
  const base = p.active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-warning">Paused</span>';
  const label = p.role === 'student' ? inactivityLabel(idleRow(p), state.idle?.state) : null;
  if (!label) return base;
  const cls = ({ danger: 'badge-danger', warning: 'badge-warning' })[label.tone] || 'badge-neutral';
  return `${base} <span class="badge ${cls}">${esc(label.text)}</span>`;
}

function openMoveModal(p) {
  openMoveStudentDialog({
    student: { ...p, centre_id: state.centreId },
    centres: state.centre ? [{ id: state.centreId, name: state.centre.name, status: 'active' }] : [],
    teachers: state.people.filter((t) => t.role === 'teacher').map((t) => ({ ...t, centre_id: state.centreId })),
    currentTeacherIds: state.assignments.filter((a) => a.student_id === p.id).map((a) => a.teacher_id),
    canChangeCentre: false,
    rpc: state.demo ? null : rpc,
    onDone: async ({ teacherId }) => {
      if (state.demo) {
        state.assignments = state.assignments.filter((a) => a.student_id !== p.id)
          .concat(teacherId ? [{ teacher_id: teacherId, student_id: p.id }] : []);
        renderAll();
      } else {
        await reload();
      }
    },
  });
}

function renderStudents() {
  const sum = summary();
  const { students, deleted } = splitPeople(state.people);
  if (state.status === 'notpractised' && !sum.today) state.status = 'all';
  const list = filterStudents(students, { query: state.query, status: state.status, teacherOf: sum.teacherOf, today: sum.today });
  $('centre-students-count').textContent = String(students.length);
  document.querySelectorAll('#centre-students-status [data-status]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.status === state.status ? 'true' : 'false');
  });
  document.querySelectorAll('[data-needs-today]').forEach((el) => { el.hidden = !sum.today; });
  const deletedStudents = deleted.filter((p) => p.role === 'student');
  if (!students.length && !deletedStudents.length) {
    $('centre-students-table').innerHTML = '<div class="pn-empty">No students here yet. Add the first one with “+ Add student”.</div>';
    return;
  }
  const practice = (p) => {
    if (!sum.today || !p.active || p.deleted_at) return '';
    const r = sum.today.get(p.id);
    if (r?.today_entries > 0) return '<span class="pn-dot is-good">Today</span>';
    const label = lastPractisedLabel(r?.last_entry, sum.day).replace('Last practised ', '');
    return `<span class="pn-dot is-warn">${esc(label)}</span>`;
  };
  const row = (p) => {
    const teacher = sum.teacherOf.get(p.id)?.join(', ');
    return `<tr class="${p.active && !p.deleted_at ? '' : 'is-off'}">
      <td>${whoCell(p)}</td>
      <td data-label="Level">${esc(p.level || '—')}</td>
      <td data-label="Teacher">${teacher ? esc(teacher) : (p.active && !p.deleted_at ? '<span class="pn-warn-text">None</span>' : '<span class="pn-muted">—</span>')}</td>
      ${sum.today ? `<td data-label="Practice">${practice(p) || '<span class="pn-muted">—</span>'}</td>` : ''}
      <td data-label="Status">${statusBadge(p)}</td>
      <td class="pn-end">${personActions(p)}</td>
    </tr>`;
  };
  const cols = sum.today ? 6 : 5;
  const showDeleted = state.caps.deleteRestore && deletedStudents.length && state.status === 'all' && !state.query;
  const deletedRows = showDeleted
    ? `<tr class="pn-sep"><td colspan="${cols}">Deleted students</td></tr>${deletedStudents.map(row).join('')}`
    : '';
  $('centre-students-table').innerHTML = `<table class="pn-list">
    <thead><tr><th>Student</th><th>Level</th><th>Teacher</th>${sum.today ? '<th>Practice</th>' : ''}<th>Status</th><th class="pn-end"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${list.map(row).join('') || `<tr><td colspan="${cols}" class="pn-empty">No students match.</td></tr>`}${deletedRows}</tbody>
  </table>`;
}

function renderTeachers() {
  const sum = summary();
  const { teachers, deleted } = splitPeople(state.people);
  $('centre-teachers-count').textContent = String(teachers.length);
  const deletedTeachers = deleted.filter((p) => p.role === 'teacher');
  if (!teachers.length && !deletedTeachers.length) {
    $('centre-teachers-table').innerHTML = '<div class="pn-empty">No teachers here yet. Add one with “+ Add teacher”.</div>';
    return;
  }
  const hasToday = sum.practisedToday !== null;
  const cards = sum.teacherCards.map((c) => teacherCard(c, hasToday).replace(
    /<button type="button" class="btn btn-outline btn-sm" data-action="teacher"[^>]*>Students and permissions<\/button>/,
    `<div class="pn-tcard-actions">${c.teacher.active ? `<button type="button" class="btn btn-outline btn-sm" data-action="teacher" data-id="${esc(c.teacher.id)}">Choose students</button>` : ''}${personActions(c.teacher)}</div>`,
  ));
  const deletedHtml = state.caps.deleteRestore && deletedTeachers.length
    ? `<p class="form-hint" style="margin: 0; padding: 0 18px;">Deleted teachers</p><div class="pn-tcards">${deletedTeachers.map((t) => `<div class="pn-tcard is-off"><span class="pn-av" aria-hidden="true">${esc(initial(t.full_name))}</span><div><b>${esc(t.full_name)}</b><div class="meta num">${esc(t.student_code)}</div></div>${personActions(t)}</div>`).join('')}</div>`
    : '';
  $('centre-teachers-table').innerHTML = `<div class="pn-tcards pn-tcards-full">${cards.join('')}</div>${deletedHtml}`;
}

function renderStaff() {
  const { head, vices } = splitPeople(state.people);
  const candidates = viceCandidates(state.people);
  const select = $('centre-vice-candidate');
  select.innerHTML = candidates.length
    ? candidates.map((t) => `<option value="${esc(t.id)}">${esc(t.full_name)} (${esc(t.student_code)})</option>`).join('')
    : '<option value="">No active teachers</option>';
  $('btn-make-vice').disabled = !candidates.length;
  const item = (p, removable) => `<li style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); padding: var(--space-2) 0; border-bottom: 1px solid var(--border-color);">
      <span><b>${esc(p.full_name)}</b> <span class="form-hint num">${esc(p.student_code)}</span> · ${esc(roleName(p.role))} ${p.active ? '' : '<span class="badge badge-warning">Inactive</span>'}</span>
      ${removable ? `<button type="button" class="btn btn-ghost btn-sm" data-action="unvice" data-id="${esc(p.id)}">Make teacher again</button>` : ''}
    </li>`;
  $('centre-staff-list').innerHTML = `<ul style="list-style: none; margin: 0; padding: 0;">
      ${head ? item(head, false) : '<li class="form-hint">No centre head yet. The owner or a director appoints one.</li>'}
      ${vices.map((v) => item(v, state.caps.viceHeads && v.id !== state.actor?.id)).join('') || '<li class="form-hint" style="padding-top: var(--space-2);">No vice heads.</li>'}
    </ul>`;
}

function renderSettings() {
  const c = state.centre;
  if (!c) return;
  $('settings-name').value = c.name || '';
  $('settings-city').value = c.city || '';
  for (const [key] of SETTINGS_FIELDS) {
    const el = $(`settings-${key}`);
    if (el) el.value = c.settings?.[key] || '';
  }
}

function renderAudit() {
  const names = new Map(state.people.map((p) => [p.id, p.full_name || p.student_code]));
  if (state.actor) names.set(state.actor.id, state.actor.full_name || 'You');
  const centres = new Map(state.centre ? [[state.centre.id, state.centre]] : []);
  if (!state.audit.length) {
    $('centre-audit-list').innerHTML = '<div class="empty-state">No changes recorded yet.</div>';
    return;
  }
  $('centre-audit-list').innerHTML = `<ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2);">
    ${state.audit.map((r) => `<li><span class="form-hint num">${esc(new Date(r.at).toLocaleString('en-IN'))}</span> · ${esc(describeAudit(r, names, centres))}</li>`).join('')}
  </ul>`;
}

function renderAll() {
  renderHeader();
  renderHome();
  renderTabs();
  renderStudents();
  renderTeachers();
  renderStaff();
  renderSettings();
  renderAudit();
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function levelOptions(selected) {
  return ['<option value="">No level</option>',
    ...STUDENT_LEVELS.map((l) => `<option value="${esc(l)}"${l === selected ? ' selected' : ''}>${esc(l)}</option>`)].join('');
}

function openAddModal(role) {
  $('add-form').reset();
  $('add-role').value = role;
  $('add-modal-title').textContent = role === 'teacher' ? 'Add teacher' : 'Add student';
  $('add-modal-subtitle').textContent = `They will be added to ${state.centre?.name || 'this centre'}.`;
  $('add-level-group').style.display = role === 'student' ? '' : 'none';
  $('add-level').innerHTML = levelOptions('');
  const prefix = userCodePrefix(role, state.centre?.code);
  $('add-code-hint').textContent = `The next free ID, like ${formatUserCode(prefix, 7)}. Shown after you save.`;
  showError('add-form-error', '');
  openModal('add-modal');
}

async function submitAdd(e) {
  e.preventDefault();
  const role = $('add-role').value;
  const check = validateNewPerson({
    name: $('add-name').value, password: $('add-password').value,
    level: $('add-level').value, role,
  });
  if (check.error) return showError('add-form-error', check.error);
  const v = check.value;
  const btn = $('add-submit');
  btn.disabled = true;
  try {
    let newCode = '';
    if (state.demo) {
      newCode = nextFreeUserCode(userCodePrefix(role, state.centre?.code), state.people.map((p) => p.student_code));
      state.people.push({ id: `demo-${role}-${Date.now()}`, student_code: newCode, full_name: v.name, role, level: role === 'teacher' ? 'Teacher' : v.level, active: true });
    } else if (role === 'teacher') {
      const res = await createTeacher({ full_name: v.name, password: v.password, centre_id: state.centreId });
      newCode = res?.teacher?.student_code || '';
    } else {
      const created = await createStudent({ full_name: v.name, level: v.level, password: v.password, centre_id: state.centreId });
      newCode = created?.student_code || '';
    }
    closeModal('add-modal');
    showToast('success', newCode ? `${v.name} was added. Login ID: ${newCode}` : `${v.name} was added.`);
    await reload();
  } catch (err) {
    showError('add-form-error', err.message || 'Could not add them.');
  } finally {
    btn.disabled = false;
  }
}

function openEditModal(p) {
  $('edit-id').value = p.id;
  $('edit-name').value = p.full_name || '';
  $('edit-modal-title').textContent = p.role === 'teacher' ? 'Edit teacher' : 'Edit student';
  $('edit-modal-subtitle').textContent = p.student_code || '';
  $('edit-level-group').style.display = p.role === 'student' ? '' : 'none';
  $('edit-level').innerHTML = levelOptions(p.level || '');
  showError('edit-form-error', '');
  openModal('edit-modal');
}

async function submitEdit(e) {
  e.preventDefault();
  const p = personById($('edit-id').value);
  if (!p) return;
  const check = validatePersonEdit({ name: $('edit-name').value, level: $('edit-level').value, role: p.role });
  if (check.error) return showError('edit-form-error', check.error);
  try {
    if (state.demo) {
      Object.assign(p, { full_name: check.value.name, level: p.role === 'student' ? check.value.level : p.level });
    } else {
      await rpc('centre_update_person', { p_target: p.id, p_full_name: check.value.name, p_level: check.value.level });
    }
    closeModal('edit-modal');
    showToast('success', 'Saved.');
    await reload();
  } catch (err) {
    showError('edit-form-error', err.message);
  }
}

function openPasswordModal(p) {
  $('password-form').reset();
  $('password-id').value = p.id;
  $('password-modal-subtitle').textContent = `${p.full_name} (${p.student_code})`;
  showError('password-form-error', '');
  openModal('password-modal');
}

async function submitPassword(e) {
  e.preventDefault();
  const p = personById($('password-id').value);
  if (!p) return;
  const check = validatePassword($('password-new').value);
  if (check.error) return showError('password-form-error', check.error);
  try {
    if (!state.demo) await resetStudentPassword(p.id, check.value);
    closeModal('password-modal');
    showToast('success', `Password reset for ${p.full_name}.`);
  } catch (err) {
    showError('password-form-error', err.message);
  }
}

let teacherSelection = new Set();

function renderTeacherStudents() {
  const q = $('teacher-students-search').value.trim().toLowerCase();
  const students = splitPeople(state.people).students.filter((s) => s.active || teacherSelection.has(s.id));
  const shown = students.filter((s) => !q || `${s.full_name} ${s.student_code}`.toLowerCase().includes(q));
  $('teacher-students').innerHTML = shown.length
    ? shown.map((s) => `<label style="display: flex; gap: var(--space-2); align-items: center; padding: 2px 0;">
        <input type="checkbox" data-student="${esc(s.id)}" ${teacherSelection.has(s.id) ? 'checked' : ''} ${s.active ? '' : 'disabled'} />
        <span>${esc(s.full_name)} <span class="form-hint num">${esc(s.student_code)}</span></span></label>`).join('')
    : '<div class="form-hint">No students match.</div>';
}

function openTeacherModal(t) {
  $('teacher-id').value = t.id;
  $('teacher-modal-subtitle').textContent = `${t.full_name} (${t.student_code})`;
  $('teacher-students-search').value = '';
  teacherSelection = new Set(assignmentMap(state.assignments).get(t.id) || []);
  renderTeacherStudents();
  const perms = teacherPermissions(state.permissions, t.id);
  $('teacher-permissions').innerHTML = PERMISSION_FIELDS.map(([key, label]) => `<label style="display: flex; gap: var(--space-2); align-items: center;">
      <input type="checkbox" data-perm="${key}" ${perms[key] ? 'checked' : ''} /> <span>${esc(label)}</span></label>`).join('');
  showError('teacher-form-error', '');
  openModal('teacher-modal');
}

async function submitTeacher(e) {
  e.preventDefault();
  const t = personById($('teacher-id').value);
  if (!t) return;
  const ids = [...teacherSelection];
  const perms = {};
  document.querySelectorAll('#teacher-permissions [data-perm]').forEach((el) => { perms[el.dataset.perm] = el.checked; });
  const btn = $('teacher-submit');
  btn.disabled = true;
  try {
    if (state.demo) {
      state.assignments = state.assignments.filter((a) => a.teacher_id !== t.id).concat(ids.map((s) => ({ teacher_id: t.id, student_id: s })));
      state.permissions = state.permissions.filter((p) => p.teacher_id !== t.id).concat([{ teacher_id: t.id, ...perms }]);
    } else {
      await rpc('centre_set_teacher_assignments', { p_teacher: t.id, p_student_ids: ids });
      await rpc('centre_update_teacher_permissions', { p_teacher: t.id, p_permissions: perms });
    }
    closeModal('teacher-modal');
    showToast('success', `Saved ${t.full_name}: ${ids.length} student(s).`);
    await reload();
  } catch (err) {
    showError('teacher-form-error', err.message);
  } finally {
    btn.disabled = false;
  }
}

async function runAutoPause(p, on) {
  if (!on && !window.confirm(`Turn the auto-pause off for ${p.full_name}? They will not be paused for missing practice.`)) return;
  try {
    if (state.demo) {
      const row = idleRow(p);
      if (row) Object.assign(row, { exempt: !on, exempt_reason: on ? null : 'staff' });
    } else {
      await setStudentAutoPause(p.id, on);
    }
    showToast('success', on ? 'Auto-pause turned on for this student.' : 'Auto-pause turned off for this student.');
    await reload();
  } catch (err) {
    showToast('error', err.message);
  }
}

async function runPersonAction(action, p) {
  if (action === 'autopause-off' || action === 'autopause-on') return runAutoPause(p, action === 'autopause-on');
  const labels = {
    activate: [`Activate ${p.full_name}?`, 'centre_set_active', { p_target: p.id, p_active: true }, 'Activated.'],
    deactivate: [`Deactivate ${p.full_name}? They will not be able to sign in.`, 'centre_set_active', { p_target: p.id, p_active: false }, 'Deactivated.'],
    delete: [`Delete ${p.full_name}? Their records are kept and the head can restore them.`, 'centre_soft_delete', { p_target: p.id }, 'Deleted.'],
    restore: [`Restore ${p.full_name}?`, 'centre_restore', { p_target: p.id }, 'Restored.'],
    unvice: [`Make ${p.full_name} a teacher again?`, 'set_person_role', { p_target: p.id, p_role: 'teacher', p_centre: state.centreId }, 'They are a teacher again.'],
  };
  const spec = labels[action];
  if (!spec) return;
  if (!window.confirm(spec[0])) return;
  try {
    if (state.demo) {
      if (action === 'activate' || action === 'deactivate') p.active = action === 'activate';
      if (action === 'delete') Object.assign(p, { deleted_at: new Date().toISOString(), active: false });
      if (action === 'restore') Object.assign(p, { deleted_at: null, active: true });
      if (action === 'unvice') p.role = 'teacher';
    } else {
      await rpc(spec[1], spec[2]);
    }
    showToast('success', spec[3]);
    await reload();
  } catch (err) {
    showToast('error', err.message);
  }
}

async function makeVice() {
  const p = personById($('centre-vice-candidate').value);
  if (!p) return;
  if (!window.confirm(`Make ${p.full_name} a vice head of ${state.centre?.name || 'this centre'}?`)) return;
  try {
    if (state.demo) p.role = 'vice_centre_head';
    else await rpc('set_person_role', { p_target: p.id, p_role: 'vice_centre_head', p_centre: state.centreId });
    showToast('success', `${p.full_name} is now a vice head.`);
    await reload();
  } catch (err) {
    showToast('error', err.message);
  }
}

async function submitSettings(e) {
  e.preventDefault();
  const settings = {};
  for (const [key] of SETTINGS_FIELDS) settings[key] = $(`settings-${key}`).value;
  const check = validateSettings({ name: $('settings-name').value, city: $('settings-city').value, settings });
  if (check.error) return showError('settings-form-error', check.error);
  showError('settings-form-error', '');
  const btn = $('settings-submit');
  btn.disabled = true;
  try {
    if (state.demo) {
      Object.assign(state.centre, { name: check.value.name, city: check.value.city, settings: check.value.settings });
    } else {
      await rpc('centre_update_settings', {
        p_centre: state.centreId, p_name: check.value.name, p_city: check.value.city, p_settings: check.value.settings,
      });
    }
    showToast('success', 'Centre settings saved.');
    await reload();
  } catch (err) {
    showError('settings-form-error', err.message);
  } finally {
    btn.disabled = false;
  }
}

/**
 * Checks the weekly report address a head types. Empty means "no email".
 * @param {string} raw
 * @returns {{ value: string } | { error: string }}
 */
export function validateReportEmail(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) return { value: '' };
  if (value.length > 120 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
    return { error: 'Please enter a valid email address.' };
  }
  if (value.endsWith('@trendz.local')) {
    return { error: 'Please use a real inbox, not a sign-in address.' };
  }
  return { value };
}

async function loadReportEmail() {
  const form = $('report-email-form');
  if (!form || state.network) return;
  form.hidden = false;
  if (state.demo) return;
  try {
    $('report-email').value = (await rpc('my_report_email')) || '';
  } catch {
    // Leave the field empty; saving still works.
  }
}

async function submitReportEmail(e) {
  e.preventDefault();
  const check = validateReportEmail($('report-email').value);
  if (check.error) return showError('report-email-error', check.error);
  showError('report-email-error', '');
  const btn = $('report-email-submit');
  btn.disabled = true;
  try {
    if (!state.demo) await rpc('set_my_report_email', { p_email: check.value });
    $('report-email').value = check.value;
    showToast('success', check.value ? 'The weekly report will go to this address.' : 'Weekly report email turned off.');
  } catch (err) {
    showError('report-email-error', err.message);
  } finally {
    btn.disabled = false;
  }
}

async function downloadBackup() {
  const btn = $('btn-centre-backup');
  const status = $('centre-backup-status');
  btn.disabled = true;
  status.textContent = 'Preparing…';
  try {
    const backup = state.demo
      ? { centre: state.centre, generated_at: new Date().toISOString(), row_limit: 50000, tables: { profiles: state.people } }
      : await rpc('centre_backup', { p_centre: state.centreId });
    const bytes = await buildXlsx(backupSheets(backup));
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFileName(backup.centre || state.centre);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'Downloaded.';
    if (!state.demo) await reload();
  } catch (err) {
    status.textContent = '';
    showToast('error', err.message || 'Could not make the backup.');
  } finally {
    btn.disabled = false;
  }
}

const TABS = ['home', 'students', 'teachers', 'staff', 'settings', 'backup'];

function tabFromHash() {
  const h = (window.location.hash || '').replace('#', '');
  return TABS.includes(h) ? h : 'home';
}

/** Opens a section and keeps it in the address (so the side menu and Back work). */
function goTo(tab) {
  state.tab = TABS.includes(tab) ? tab : 'home';
  const want = `#${state.tab}`;
  if (window.location.hash !== want) history.replaceState(null, '', `${window.location.pathname}${window.location.search}${want}`);
  renderTabs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setupListeners() {
  $('centre-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) goTo(b.dataset.tab);
  });
  $('centre-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...document.querySelectorAll('#centre-tabs [data-tab]')].filter((t) => !t.hidden);
    const i = tabs.findIndex((t) => t.dataset.tab === state.tab);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    if (next) { goTo(next.dataset.tab); next.focus(); }
  });
  window.addEventListener('hashchange', () => {
    const tab = tabFromHash();
    if (tab !== state.tab) { state.tab = tab; renderTabs(); }
  });
  $('centre-students-search').addEventListener('input', (e) => { state.query = e.target.value; renderStudents(); });
  $('centre-students-status').addEventListener('click', (e) => {
    const b = e.target.closest('[data-status]');
    if (!b) return;
    state.status = b.dataset.status;
    renderStudents();
  });
  document.querySelector('.main-content').addEventListener('click', (e) => {
    const go = e.target.closest('[data-goto]');
    if (go) {
      if (go.dataset.filter) { state.status = go.dataset.filter; state.query = ''; $('centre-students-search').value = ''; renderStudents(); }
      goTo(go.dataset.goto);
      return;
    }
    const add = e.target.closest('[data-add]');
    if (add) openAddModal(add.dataset.add);
  });
  setupPanelMenus();
  $('btn-add-student').addEventListener('click', () => openAddModal('student'));
  $('btn-add-teacher').addEventListener('click', () => openAddModal('teacher'));
  $('btn-make-vice').addEventListener('click', makeVice);
  $('btn-centre-backup').addEventListener('click', downloadBackup);
  $('add-form').addEventListener('submit', submitAdd);
  $('edit-form').addEventListener('submit', submitEdit);
  $('password-form').addEventListener('submit', submitPassword);
  $('teacher-form').addEventListener('submit', submitTeacher);
  $('settings-form').addEventListener('submit', submitSettings);
  $('report-email-form').addEventListener('submit', submitReportEmail);
  $('teacher-students-search').addEventListener('input', renderTeacherStudents);
  $('teacher-students').addEventListener('change', (e) => {
    const id = e.target?.dataset?.student;
    if (!id) return;
    if (e.target.checked) teacherSelection.add(id);
    else teacherSelection.delete(id);
  });
  document.querySelector('.main-content').addEventListener('click', (e) => {
    const b = e.target.closest('[data-action][data-id]');
    if (!b) return;
    const menu = b.closest('.pn-menu');
    if (menu) menu.open = false;
    const p = personById(b.dataset.id);
    if (!p) return;
    const action = b.dataset.action;
    if (action === 'edit') openEditModal(p);
    else if (action === 'password') openPasswordModal(p);
    else if (action === 'teacher') openTeacherModal(p);
    else if (action === 'move') openMoveModal(p);
    else runPersonAction(action, p);
  });
}

export async function initCentrePage() {
  const profile = await requireAuth(['admin', 'centre_head', 'vice_centre_head']);
  if (!profile) return;
  if (!canOpenCentrePanel(profile)) {
    window.location.replace('/index.html');
    return;
  }
  state.actor = profile;
  state.tab = tabFromHash();
  renderStaffHome(profile);
  state.network = isNetworkRole(profile.network_role || profile.role);
  state.demo = !isSupabaseConfigured();
  setupModalListeners();
  setupListeners();
  try {
    state.centreId = await resolveCentreId();
  } catch {
    state.centreId = null;
  }
  await reload();
  await loadReportEmail();
}

if (typeof window !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initCentrePage();
  });
}
