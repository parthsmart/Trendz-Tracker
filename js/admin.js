/**
 * Trendz Tracker - Admin Student Management
 * Renders roster, handles student creation, password resets, active status toggling,
 * and deleting / restoring students (soft delete: data stays in the database).
 */

import {
  createStudent,
  deleteStudent,
  listDeletedStudents,
  resetStudentPassword,
  restoreStudent,
  toggleStudentActive,
  toggleStudentLeaderboardVisible,
} from './api.js';
import { isSupabaseConfigured } from './config.js';
import { requireAuth } from './guard.js';
import { closeModal, openModal, setupModalListeners, setupAdminNav } from './modal.js';
import { initProfileEditor, openEditProfileModal, openProfileAuditDrawer } from './profileEditor.js';
import { collectExistingLevels } from './profileForm.js';
import { fillLevelSelect, levelFilterOptionsHtml, matchesLevelFilter } from '../shared/levels.js';
import { DemoDB, getSupabase, clearStaleSupabaseSession } from './supabaseClient.js';
import { showToast } from './toast.js';
import { buildModalLiveSummary, setMoreOptionsOpen } from './formPattern.js';
import { centreCellHtml, loadCentreLabels, showsCentreColumn } from './centreColumn.js';
import { autoPauseButton, inactivityLabel, loadInactivityOverview, overviewSummary, setStudentAutoPause } from './inactivity.js';

let submitAndAddAnotherStudent = false;
let currentLoggedInProfile = null;
// Owners and directors see every centre, so the roster shows each student's centre.
let showCentre = false;
let centreLabels = new Map();

let allStudents = [];
// inactivity_overview() (migration 63): switch state and per-student idle data.
let inactivity = { state: 'off', byId: new Map(), raw: null };
let currentFilter = {
  search: '',
  level: '',
  status: '',
};

/**
 * Random secure alphanumeric password generator
 */
function generateRandomPassword(length = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
  let pwd = '';
  for (let i = 0; i < length; i++) {
    pwd += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pwd;
}

/**
 * Fetch all student profiles from Supabase or DemoDB
 */
async function loadStudents() {
  const tbody = document.getElementById('students-table-body');
  const emptyState = document.getElementById('students-empty-state');

  try {
    if (isSupabaseConfigured()) {
      const supabase = await getSupabase();
      if (!supabase) {
        allStudents = DemoDB.getStudents();
      } else if (currentLoggedInProfile?.role === 'teacher') {
        const { data: assignments, error: assignErr } = await supabase
          .from('teacher_student_assignments')
          .select('student_id')
          .eq('teacher_id', currentLoggedInProfile.id);

        if (assignErr) throw assignErr;
        const assignedIds = (assignments || []).map((a) => a.student_id);

        if (assignedIds.length === 0) {
          allStudents = [];
        } else {
          const { data, error } = await supabase
            .from('profiles')
            .select('id, student_code, full_name, level, role, active, leaderboard_visible, created_at')
            .in('id', assignedIds)
            .eq('role', 'student')
            .order('created_at', { ascending: false });

          if (error) throw error;
          allStudents = data || [];
        }
      } else {
        const [{ data, error }, labels] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, student_code, full_name, level, role, active, leaderboard_visible, created_at, centre_id')
            .eq('role', 'student')
            .order('created_at', { ascending: false }),
          showCentre ? loadCentreLabels(supabase) : Promise.resolve(new Map()),
        ]);
        centreLabels = labels;

        if (error) {
          const msg = error.message || '';
          if (msg.includes('JWT') || msg.includes('token') || msg.includes('Refresh')) {
            clearStaleSupabaseSession();
            window.location.href = '/index.html';
            return;
          }
          throw new Error(msg);
        }
        allStudents = data || [];
      }
    } else {
      allStudents = DemoDB.getStudents();
    }

    await refreshInactivity();
    syncLevelFilterOptions();
    renderTable();
    updateStats();
  } catch (err) {
    console.error('Error loading students:', err);
    showToast('error', 'Failed to load students: ' + (err.message || 'Network error'));
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: var(--space-6);">
            <div style="color: var(--color-danger); margin-bottom: var(--space-3); font-weight: 500;">
              Error loading student roster: ${escapeHtml(err.message)}
            </div>
            <button type="button" id="btn-retry-load-students" class="btn btn-outline btn-sm">
              ↻ Try Again
            </button>
          </td>
        </tr>
      `;
      document.getElementById('btn-retry-load-students')?.addEventListener('click', () => {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" style="text-align: center; padding: var(--space-6); color: var(--text-muted);">
              <span class="spinner" style="margin-right: 8px;"></span> Loading student roster...
            </td>
          </tr>
        `;
        loadStudents();
      });
    }
  }
}

/** Loads who is paused / close to a pause and fills the summary line (if the switch is on). */
async function refreshInactivity() {
  const data = await loadInactivityOverview();
  inactivity = {
    state: data?.state || 'off',
    byId: new Map((data?.students || []).map((s) => [s.id, s])),
    raw: data,
  };
  const box = document.getElementById('inactivity-summary');
  if (!box) return;
  const text = overviewSummary(data);
  box.hidden = !text;
  box.textContent = text ? `⏸ ${text}` : '';
}

function statusCellHtml(student) {
  const label = inactivityLabel(inactivity.byId.get(student.id), inactivity.state);
  const tag = label
    ? ` <span class="badge ${({ danger: 'badge-danger', warning: 'badge-warning' })[label.tone] || 'badge-info'}" style="font-size: 11px;">${escapeHtml(label.text)}</span>`
    : '';
  return `<span class="status-indicator ${student.active ? 'active' : 'inactive'}">
          ${student.active ? 'Active' : 'Inactive'}
        </span>${tag}`;
}

function autoPauseButtonHtml(student) {
  const b = autoPauseButton(inactivity.byId.get(student.id), inactivity.state);
  if (!b) return '';
  return `<button type="button" class="btn btn-outline btn-sm btn-auto-pause" data-id="${student.id}"
              data-on="${b.on}" title="${escapeHtml(b.title)}">${escapeHtml(b.label)}</button>`;
}

function toggleActiveButtonHtml(student) {
  return `${autoPauseButtonHtml(student)}<button
              type="button"
              class="btn ${student.active ? 'btn-outline' : 'btn-secondary'} btn-sm btn-toggle-active"
              data-id="${student.id}"
              data-active="${student.active}"
              title="${student.active ? 'Deactivate student' : 'Activate student'}"
            >
              ${student.active ? 'Deactivate' : 'Activate'}
            </button>`;
}

/**
 * Update the 3 quick metric cards
 */
function updateStats() {
  const totalEl = document.getElementById('stat-total-students');
  const activeEl = document.getElementById('stat-active-students');
  const inactiveEl = document.getElementById('stat-inactive-students');

  const total = allStudents.length;
  const active = allStudents.filter(s => s.active).length;
  const inactive = total - active;

  if (totalEl) totalEl.textContent = total;
  if (activeEl) activeEl.textContent = active;
  if (inactiveEl) inactiveEl.textContent = inactive;
}

/**
 * Fill the #filter-level and #new-level dropdowns from the one standard level list.
 */
function syncLevelFilterOptions() {
  const selectEl = document.getElementById('filter-level');
  if (selectEl) {
    const currentVal = selectEl.value;
    selectEl.innerHTML = levelFilterOptionsHtml({ allLabel: 'All Levels' });
    if (currentVal && [...selectEl.options].some((o) => o.value === currentVal)) {
      selectEl.value = currentVal;
    }
  }
  fillLevelSelect(document.getElementById('new-level'), { blankLabel: 'No level' });
}

/**
 * Filter and render students table rows
 */
function renderTable() {
  const tbody = document.getElementById('students-table-body');
  const emptyState = document.getElementById('students-empty-state');

  const filtered = allStudents.filter(student => {
    const searchMatch = !currentFilter.search ||
      student.student_code.toLowerCase().includes(currentFilter.search) ||
      student.full_name.toLowerCase().includes(currentFilter.search);

    const levelMatch = matchesLevelFilter(student.level, currentFilter.level);

    const statusMatch = !currentFilter.status ||
      (currentFilter.status === 'active' && student.active) ||
      (currentFilter.status === 'inactive' && !student.active);

    return searchMatch && levelMatch && statusMatch;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '';
    emptyState.style.display = 'flex';
    return;
  }

  emptyState.style.display = 'none';
  tbody.innerHTML = filtered.map(student => {
    const isVisible = student.leaderboard_visible !== false;
    return `
    <tr class="${student.active ? '' : 'row-inactive'}">
      <td class="num" style="font-weight: 600; color: var(--color-primary-text);">
        ${escapeHtml(student.student_code)}
      </td>
      <td>
        <a href="/pages/student-detail.html?id=${encodeURIComponent(student.id)}" class="student-name-link" style="color: var(--color-primary); font-weight: 600; text-decoration: none;">
          ${escapeHtml(student.full_name)}
        </a>
      </td>
      <td style="color: var(--text-muted);">
        ${student.level ? escapeHtml(student.level) : '<span style="color: var(--text-dim);">—</span>'}
      </td>
      ${showCentre ? centreCellHtml(centreLabels, student.centre_id, escapeHtml) : ''}
      <td>
        ${statusCellHtml(student)}
      </td>
      <td>
        <label
          style="display: inline-flex; align-items: center; gap: 8px; cursor: ${currentLoggedInProfile?.role === 'teacher' ? 'default' : 'pointer'}; font-size: var(--text-xs); font-weight: 600; color: ${isVisible ? 'var(--color-accent-text)' : 'var(--text-dim)'};"
          title="Hidden students do not appear on any board."
        >
          <input
            type="checkbox"
            class="chk-leaderboard-visible"
            data-id="${student.id}"
            data-visible="${isVisible}"
            ${isVisible ? 'checked' : ''}
            ${currentLoggedInProfile?.role === 'teacher' ? 'disabled' : ''}
            aria-label="Show ${escapeHtml(student.full_name)} on leaderboards. Hidden students do not appear on any board."
            style="width: 16px; height: 16px; accent-color: var(--color-primary); cursor: ${currentLoggedInProfile?.role === 'teacher' ? 'default' : 'pointer'};"
          />
          <span>${isVisible ? 'Shown' : 'Hidden'}</span>
        </label>
      </td>
      <td style="text-align: right;">
        ${
          currentLoggedInProfile?.role === 'teacher'
            ? `<div style="display: inline-flex; gap: var(--space-2); flex-wrap: wrap; justify-content: flex-end;">
            <a href="/pages/student-detail.html?id=${encodeURIComponent(student.id)}" class="btn btn-outline btn-sm">View Profile</a>
            ${toggleActiveButtonHtml(student)}
          </div>`
            : `
          <div style="display: inline-flex; gap: var(--space-2); flex-wrap: wrap; justify-content: flex-end;">
            <button
              type="button"
              class="btn btn-outline btn-sm btn-edit-profile"
              data-id="${student.id}"
              title="Edit student profile"
            >
              Edit
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm btn-profile-history"
              data-id="${student.id}"
              title="View profile change history"
            >
              Change history
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm btn-reset-pwd"
              data-id="${student.id}"
              data-name="${escapeHtml(student.full_name)}"
              data-code="${escapeHtml(student.student_code)}"
              title="Reset student password"
            >
              Reset Pwd
            </button>
            ${toggleActiveButtonHtml(student)}
            <button
              type="button"
              class="btn btn-danger btn-sm btn-delete-student"
              data-id="${student.id}"
              title="Delete student (keeps their data; can be restored)"
            >
              Delete
            </button>
          </div>
          `
        }
      </td>
    </tr>
  `;
  }).join('');

  // Attach action listeners
  attachRowListeners();
}

/**
 * Attach button click handlers for Reset Password and Toggle Active
 */
function attachRowListeners() {
  document.querySelectorAll('.btn-edit-profile').forEach(btn => {
    btn.addEventListener('click', () => {
      const studentId = btn.getAttribute('data-id');
      const student = allStudents.find(s => s.id === studentId);
      if (student) {
        openEditProfileModal(student);
      }
    });
  });

  document.querySelectorAll('.btn-profile-history').forEach(btn => {
    btn.addEventListener('click', () => {
      const studentId = btn.getAttribute('data-id');
      const student = allStudents.find(s => s.id === studentId);
      if (student) {
        openProfileAuditDrawer(student);
      }
    });
  });

  document.querySelectorAll('.btn-reset-pwd').forEach(btn => {
    btn.addEventListener('click', () => {
      const studentId = btn.getAttribute('data-id');
      const studentName = btn.getAttribute('data-name');
      const studentCode = btn.getAttribute('data-code');

      document.getElementById('reset-student-id').value = studentId;
      document.getElementById('reset-student-display-name').textContent = studentName;
      document.getElementById('reset-student-display-code').textContent = studentCode;
      document.getElementById('reset-new-password').value = generateRandomPassword();
      document.getElementById('reset-error').style.display = 'none';

      openModal('reset-password-modal');
    });
  });

  document.querySelectorAll('.btn-toggle-active').forEach(btn => {
    btn.addEventListener('click', async () => {
      const studentId = btn.getAttribute('data-id');
      const currentActive = btn.getAttribute('data-active') === 'true';
      const actionName = currentActive ? 'deactivate' : 'activate';
      const student = allStudents.find((s) => s.id === studentId);
      if (currentActive && !window.confirm(`Deactivate ${student?.full_name || 'this student'}? They will not be able to sign in until switched back on.`)) return;

      btn.disabled = true;
      try {
        await toggleStudentActive(studentId, currentActive);
        showToast('success', `Student has been ${actionName}d.`);
        await loadStudents();
      } catch (err) {
        showToast('error', `Failed to ${actionName} student: ` + err.message);
        btn.disabled = false;
      }
    });
  });

  document.querySelectorAll('.btn-auto-pause').forEach(btn => {
    btn.addEventListener('click', async () => {
      const studentId = btn.getAttribute('data-id');
      const currentlyOn = btn.getAttribute('data-on') === 'true';
      const student = allStudents.find((s) => s.id === studentId);
      if (currentlyOn && !window.confirm(`Turn the auto-pause off for ${student?.full_name || 'this student'}? They will not be paused for missing practice.`)) return;
      btn.disabled = true;
      try {
        await setStudentAutoPause(studentId, !currentlyOn);
        showToast('success', currentlyOn ? 'Auto-pause turned off for this student.' : 'Auto-pause turned on for this student.');
        await loadStudents();
      } catch (err) {
        showToast('error', 'Could not change the auto-pause: ' + err.message);
        btn.disabled = false;
      }
    });
  });

  document.querySelectorAll('.btn-delete-student').forEach(btn => {
    btn.addEventListener('click', () => {
      const student = allStudents.find(s => s.id === btn.getAttribute('data-id'));
      if (!student) return;
      document.getElementById('delete-student-id').value = student.id;
      document.getElementById('delete-student-display-name').textContent = student.full_name || '';
      document.getElementById('delete-student-display-code').textContent = student.student_code || '';
      document.getElementById('delete-student-error').style.display = 'none';
      openModal('delete-student-modal');
    });
  });

  document.querySelectorAll('.chk-leaderboard-visible').forEach(chk => {
    chk.addEventListener('change', async () => {
      const studentId = chk.getAttribute('data-id');
      const currentVisible = chk.getAttribute('data-visible') === 'true';

      chk.disabled = true;
      try {
        await toggleStudentLeaderboardVisible(studentId, currentVisible);
        showToast(
          'success',
          currentVisible
            ? 'Student hidden from leaderboards.'
            : 'Student is now shown on leaderboards.'
        );
        await loadStudents();
      } catch (err) {
        chk.checked = currentVisible;
        chk.disabled = false;
        showToast('error', 'Failed to update leaderboard visibility: ' + (err.message || 'Database error'));
      }
    });
  });
}

/**
 * Fills the Deleted students modal (admin only).
 */
async function renderDeletedStudents() {
  const tbody = document.getElementById('deleted-students-body');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; color: var(--text-muted);"><span class="spinner" style="margin-right: 8px;"></span> Loading...</td></tr>`;
  try {
    const rows = await listDeletedStudents();
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; color: var(--text-muted); padding: var(--space-5);">No deleted students.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(row => `
      <tr>
        <td>
          <strong>${escapeHtml(row.full_name)}</strong>
          <div style="font-size: var(--text-xs); color: var(--text-muted);">
            <span class="num">${escapeHtml(row.student_code)}</span>${row.level ? ` · ${escapeHtml(row.level)}` : ''}
          </div>
        </td>
        <td style="color: var(--text-muted);">${row.deleted_at ? escapeHtml(new Date(row.deleted_at).toLocaleDateString()) : '—'}</td>
        <td style="text-align: right;">
          <button type="button" class="btn btn-outline btn-sm btn-restore-student" data-id="${row.id}">Restore</button>
        </td>
      </tr>
    `).join('');
    tbody.querySelectorAll('.btn-restore-student').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const restored = await restoreStudent(btn.getAttribute('data-id'));
          showToast('success', `${restored?.full_name || 'Student'} has been restored.`);
          await Promise.all([renderDeletedStudents(), loadStudents()]);
        } catch (err) {
          showToast('error', 'Failed to restore student: ' + (err.message || 'Database error'));
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="3" style="color: var(--color-danger);">Could not load deleted students: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function setupDeleteStudentControls() {
  const openBtn = document.getElementById('btn-open-deleted-students');
  if (openBtn) {
    openBtn.style.display = '';
    openBtn.addEventListener('click', () => {
      openModal('deleted-students-modal');
      renderDeletedStudents();
    });
  }

  const confirmBtn = document.getElementById('btn-confirm-delete-student');
  confirmBtn?.addEventListener('click', async () => {
    const studentId = document.getElementById('delete-student-id').value;
    const errorEl = document.getElementById('delete-student-error');
    if (!studentId) return;
    errorEl.style.display = 'none';
    confirmBtn.disabled = true;
    try {
      const deleted = await deleteStudent(studentId);
      closeModal('delete-student-modal');
      showToast('success', `${deleted?.full_name || 'Student'} has been deleted. Restore them any time from Deleted students.`);
      await loadStudents();
    } catch (err) {
      errorEl.textContent = 'Failed to delete student: ' + (err.message || 'Database error');
      errorEl.style.display = 'block';
    } finally {
      confirmBtn.disabled = false;
    }
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>'"]/g, tag => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[tag] || tag));
}

/**
 * Initialize Admin Page
 */
async function initAdmin() {
  const profile = await requireAuth(['teacher', 'admin']);
  if (!profile) return;
  currentLoggedInProfile = profile;
  showCentre = showsCentreColumn(profile);
  const centreHeader = document.getElementById('students-centre-col');
  if (centreHeader) centreHeader.hidden = !showCentre;

  if (profile.role === 'teacher') {
    if (profile.permissions?.can_view_students === false) {
      window.location.href = '/pages/teacher.html';
      return;
    }
    const addBtn = document.getElementById('btn-open-create-student');
    if (addBtn) addBtn.style.display = 'none';
    const importLink = document.querySelector('a[href*="import.html"]');
    if (importLink) importLink.style.display = 'none';
    const heading = document.querySelector('h1');
    if (heading) {
      heading.innerHTML = 'My Students <span class="badge badge-info" style="font-size: var(--text-xs); vertical-align: middle; margin-left: 8px;">Assigned students only</span>';
    }
  }

  const pillContainer = document.getElementById('user-pill-container');
  if (pillContainer) pillContainer.style.display = 'flex';

  setupModalListeners();
  if (profile.role === 'admin') {
    setupAdminNav(profile);
    setupDeleteStudentControls();
  }

  initProfileEditor({
    getExistingLevels: () => collectExistingLevels(allStudents),
    onProfileSaved: async () => {
      await loadStudents();
    }
  });

  function updateCreateStudentSummary() {
    const summaryEl = document.getElementById('create-student-live-summary');
    if (!summaryEl) return;
    summaryEl.textContent = buildModalLiveSummary('studentCreate', {
      full_name: document.getElementById('new-full-name')?.value || '',
      level: document.getElementById('new-level')?.value || '',
    });
  }

  function resetCreateStudentForm() {
    document.getElementById('create-student-form')?.reset();
    const pwdEl = document.getElementById('new-temp-password');
    if (pwdEl) pwdEl.value = generateRandomPassword();
    const errEl = document.getElementById('create-error');
    if (errEl) errEl.style.display = 'none';
    ['error-new-full-name', 'error-new-temp-password'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    setMoreOptionsOpen(document.getElementById('create-student-more-options'), false);
    updateCreateStudentSummary();
  }

  // "Add Student" modal trigger
  document.getElementById('btn-open-create-modal')?.addEventListener('click', () => {
    resetCreateStudentForm();
    openModal('create-student-modal');
  });

  ['new-full-name', 'new-level'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', updateCreateStudentSummary);
  });

  const btnSaveAddAnotherStudent = document.getElementById('btn-save-add-another-student');
  const createStudentForm = document.getElementById('create-student-form');
  if (btnSaveAddAnotherStudent && createStudentForm) {
    btnSaveAddAnotherStudent.addEventListener('click', () => {
      submitAndAddAnotherStudent = true;
      createStudentForm.requestSubmit();
    });
  }

  // Password generator triggers
  document.getElementById('btn-generate-password')?.addEventListener('click', () => {
    document.getElementById('new-temp-password').value = generateRandomPassword();
  });
  document.getElementById('btn-generate-reset-password')?.addEventListener('click', () => {
    document.getElementById('reset-new-password').value = generateRandomPassword();
  });

  // Search & Filter listeners
  document.getElementById('search-students')?.addEventListener('input', (e) => {
    currentFilter.search = e.target.value.trim().toLowerCase();
    renderTable();
  });

  document.getElementById('filter-level')?.addEventListener('change', (e) => {
    currentFilter.level = e.target.value;
    renderTable();
  });

  document.getElementById('filter-status')?.addEventListener('change', (e) => {
    currentFilter.status = e.target.value;
    renderTable();
  });

  // Create Student Form submit
  createStudentForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('create-error');
    const submitBtn = document.getElementById('btn-submit-create');
    const btnText = document.getElementById('btn-create-text');

    errorEl.style.display = 'none';
    ['error-new-full-name', 'error-new-temp-password'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

    const full_name = document.getElementById('new-full-name').value.trim();
    const level = document.getElementById('new-level').value.trim();
    const password = document.getElementById('new-temp-password').value.trim();

    if (!full_name || !password) {
      if (!full_name) {
        const el = document.getElementById('error-new-full-name');
        if (el) { el.textContent = 'Full name is required.'; el.style.display = 'block'; }
      }
      if (!password) {
        const el = document.getElementById('error-new-temp-password');
        if (el) { el.textContent = 'Temporary password is required.'; el.style.display = 'block'; }
      }
      errorEl.textContent = 'Please fill out all required fields.';
      errorEl.style.display = 'block';
      submitAndAddAnotherStudent = false;
      return;
    }

    submitBtn.disabled = true;
    btnText.innerHTML = '<span class="spinner" style="margin-right: 6px;"></span> Saving...';

    try {
      const created = await createStudent({ full_name, level, password });
      const newCode = created?.student_code || '';
      showToast('success', newCode
        ? `${full_name} can now sign in with Student ID ${newCode}.`
        : `Student account for ${full_name} created.`);
      const addAnother = submitAndAddAnotherStudent;
      submitAndAddAnotherStudent = false;
      await loadStudents();
      if (addAnother) {
        resetCreateStudentForm();
      } else {
        closeModal('create-student-modal');
      }
    } catch (err) {
      submitAndAddAnotherStudent = false;
      errorEl.textContent = err.message || 'Failed to create student account.';
      errorEl.style.display = 'block';
    } finally {
      submitBtn.disabled = false;
      btnText.textContent = 'Save';
    }
  });

  // Reset Password Form submit
  document.getElementById('reset-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('reset-error');
    const submitBtn = document.getElementById('btn-submit-reset');
    const btnText = document.getElementById('btn-reset-text');

    errorEl.style.display = 'none';

    const studentId = document.getElementById('reset-student-id').value;
    const newPassword = document.getElementById('reset-new-password').value.trim();

    if (!newPassword || newPassword.length < 6) {
      errorEl.textContent = 'Password must be at least 6 characters.';
      errorEl.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    btnText.innerHTML = '<span class="spinner" style="margin-right: 6px;"></span> Updating...';

    try {
      await resetStudentPassword(studentId, newPassword);
      showToast('success', 'Student password updated successfully.');
      closeModal('reset-password-modal');
    } catch (err) {
      errorEl.textContent = err.message || 'Failed to reset student password.';
      errorEl.style.display = 'block';
    } finally {
      submitBtn.disabled = false;
      btnText.textContent = 'Update Password';
    }
  });

  // Initial student roster load
  await loadStudents();
}

document.addEventListener('DOMContentLoaded', initAdmin);
