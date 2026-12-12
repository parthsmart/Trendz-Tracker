/**
 * Trendz Tracker — move a student to another teacher or centre (js/moveStudent.js)
 *
 * One small dialog used by the centre panel, the network panel and the
 * student page. It calls move_student() (migration 59), which is the real
 * gate: centre heads and vice heads change teachers inside their own centre,
 * owners and directors may also change the centre. The login ID, XP, results,
 * attendance and fees stay with the student.
 *
 * The pure helpers (teachersFor, planMove) have no DOM and are tested in
 * tests/moveStudent.test.js.
 */

import { openModal, closeModal } from './modal.js';
import { showToast } from './toast.js';

const MODAL_ID = 'move-student-modal';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const nameOf = (p) => p?.full_name || p?.student_code || 'Unnamed';

/** Active, not deleted teachers of one centre, sorted by name. */
export function teachersFor(teachers, centreId) {
  return (teachers || [])
    .filter((t) => t && t.role === 'teacher' && t.active !== false && !t.deleted_at && t.centre_id === centreId)
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}

/**
 * Checks a move before sending it and says what will happen.
 * Returns { error } or { changed, movedCentre, teacherChanged, summary }.
 */
export function planMove({ student, fromCentre, toCentre, currentTeacherIds = [], teacherId, teachers = [], centres = [], canChangeCentre = false }) {
  if (!student) return { error: 'Student not found.' };
  const to = toCentre || fromCentre;
  if (!to) return { error: 'Choose a centre.' };
  const movedCentre = to !== fromCentre;
  if (movedCentre && !canChangeCentre) {
    return { error: 'Only the owner or a director can move a student to another centre.' };
  }
  const teacher = teacherId ? teachers.find((t) => t.id === teacherId) : null;
  if (teacherId && !teacher) return { error: 'Choose an active teacher.' };
  if (teacher && teacher.centre_id !== to) return { error: 'That teacher is not in the centre the student is moving to.' };

  const current = [...new Set(currentTeacherIds.filter(Boolean))];
  const teacherChanged = teacherId ? !(current.length === 1 && current[0] === teacherId) : current.length > 0;
  const changed = movedCentre || teacherChanged;
  const centreName = centres.find((c) => c.id === to)?.name || 'the new centre';
  const parts = [];
  if (movedCentre) parts.push(`moves to ${centreName}`);
  if (teacherChanged || movedCentre) parts.push(teacher ? `teacher: ${nameOf(teacher)}` : 'no teacher yet');
  return {
    changed,
    movedCentre,
    teacherChanged,
    summary: changed ? `${nameOf(student)} ${parts.join(', ')}.` : 'Nothing to change.',
  };
}

function ensureModal() {
  let modal = document.getElementById(MODAL_ID);
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'modal-backdrop';
  modal.setAttribute('aria-hidden', 'true');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'move-student-title');
  modal.innerHTML = `
    <div class="modal-dialog" style="max-width: 460px;">
      <header class="modal-header">
        <div>
          <h2 id="move-student-title" class="modal-title">Move student</h2>
          <p class="modal-subtitle" id="move-student-subtitle"></p>
        </div>
        <button type="button" class="modal-close" data-move-close aria-label="Close">&times;</button>
      </header>
      <form id="move-student-form" novalidate>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: var(--space-4);">
          <div id="move-student-error" class="banner banner-error" style="display: none;" role="alert"></div>
          <div class="form-group" id="move-student-centre-group">
            <label for="move-student-centre" class="form-label">Centre</label>
            <select id="move-student-centre" class="form-input"></select>
          </div>
          <div class="form-group">
            <label for="move-student-teacher" class="form-label">Teacher</label>
            <select id="move-student-teacher" class="form-input"></select>
            <span class="form-hint" id="move-student-now"></span>
          </div>
          <p class="form-hint" style="margin: 0;">The login ID, XP, results, attendance and fees stay with the student.</p>
        </div>
        <footer class="modal-footer">
          <button type="button" class="btn btn-ghost" data-move-close>Cancel</button>
          <button type="submit" class="btn btn-primary" id="move-student-submit">Move</button>
        </footer>
      </form>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || e.target.closest('[data-move-close]')) {
      e.preventDefault();
      closeModal(MODAL_ID);
    }
  });
  return modal;
}

/**
 * Opens the dialog.
 * @param {object} o
 * @param {object} o.student          profile row (id, full_name, student_code, centre_id)
 * @param {Array}  o.centres          [{ id, name, status }]; only active ones are offered
 * @param {Array}  o.teachers         teacher profiles (id, full_name, centre_id, role, active, deleted_at)
 * @param {Array}  [o.currentTeacherIds] the student's teachers now; loaded when omitted
 * @param {boolean} o.canChangeCentre owners and directors
 * @param {Function} [o.rpc]          (fn, args) => Promise; null in demo mode
 * @param {Function} [o.loadTeacherIds] (studentId) => Promise<string[]>
 * @param {Function} [o.onDone]       called after a successful move with the plan
 */
export async function openMoveStudentDialog(o) {
  const { student, canChangeCentre = false } = o;
  if (!student) return;
  ensureModal();
  const $ = (id) => document.getElementById(id);
  const fromCentre = student.centre_id || null;
  const teachers = o.teachers || [];
  const centres = (o.centres || []).filter((c) => c.id === fromCentre || !c.status || c.status === 'active');
  let currentTeacherIds = o.currentTeacherIds;
  if (!currentTeacherIds && o.loadTeacherIds) {
    try { currentTeacherIds = await o.loadTeacherIds(student.id); } catch { currentTeacherIds = []; }
  }
  currentTeacherIds = currentTeacherIds || [];

  $('move-student-subtitle').textContent = `${nameOf(student)}${student.student_code ? ` (${student.student_code})` : ''}`;
  $('move-student-error').style.display = 'none';
  $('move-student-centre-group').style.display = canChangeCentre && centres.length > 1 ? '' : 'none';
  $('move-student-centre').innerHTML = centres
    .map((c) => `<option value="${esc(c.id)}"${c.id === fromCentre ? ' selected' : ''}>${esc(c.name)}${c.id === fromCentre ? ' (now)' : ''}</option>`)
    .join('');
  const nowNames = currentTeacherIds.map((id) => nameOf(teachers.find((t) => t.id === id) || { full_name: 'a teacher' }));
  $('move-student-now').textContent = nowNames.length ? `Now: ${nowNames.join(', ')}` : 'Now: no teacher';

  const fillTeachers = () => {
    const centreId = $('move-student-centre').value || fromCentre;
    const list = teachersFor(teachers, centreId);
    const keep = centreId === fromCentre && currentTeacherIds.length === 1 ? currentTeacherIds[0] : '';
    $('move-student-teacher').innerHTML = ['<option value="">No teacher</option>']
      .concat(list.map((t) => `<option value="${esc(t.id)}"${t.id === keep ? ' selected' : ''}>${esc(nameOf(t))}</option>`))
      .join('');
  };
  $('move-student-centre').onchange = fillTeachers;
  fillTeachers();

  $('move-student-form').onsubmit = async (e) => {
    e.preventDefault();
    const toCentre = $('move-student-centre').value || fromCentre;
    const teacherId = $('move-student-teacher').value || null;
    const plan = planMove({ student, fromCentre, toCentre, currentTeacherIds, teacherId, teachers, centres, canChangeCentre });
    const err = $('move-student-error');
    if (plan.error) {
      err.textContent = plan.error;
      err.style.display = '';
      return;
    }
    if (!plan.changed) {
      closeModal(MODAL_ID);
      return;
    }
    if (plan.movedCentre && !window.confirm(`${plan.summary} Their old centre's teachers will no longer see them. Continue?`)) return;
    const btn = $('move-student-submit');
    btn.disabled = true;
    try {
      if (o.rpc) {
        await o.rpc('move_student', { p_student: student.id, p_teacher: teacherId, p_centre: plan.movedCentre ? toCentre : null });
      }
      closeModal(MODAL_ID);
      showToast('success', plan.summary);
      if (o.onDone) await o.onDone({ ...plan, centreId: toCentre, teacherId });
    } catch (ex) {
      err.textContent = ex?.message || 'Could not move the student.';
      err.style.display = '';
    } finally {
      btn.disabled = false;
    }
  };

  openModal(MODAL_ID);
}
