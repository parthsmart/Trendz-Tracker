/**
 * Trendz Tracker — Teacher Overview Controller (js/teacherOverview.js)
 *
 * Scoped strictly to assigned students for the logged-in teacher (or all for admin preview).
 * Fetches and displays:
 * 1. Assigned students who have not practiced today
 * 2. Students needing attention (flagged results / attention messages)
 * 3. Scores pending review (unverified entries from last 7 days)
 * 4. Upcoming weekly tests
 */

import { renderStaffHome } from './staffHome.js';
import { requireAuth } from './guard.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { DemoDB } from './demoDb.js';
import { formatTimeIST } from './liveClasses.js';
import { loadInactivityOverview } from './inactivity.js';
import { demoOverview, slippingAway, slippingAwayHtml } from './slippingAway.js';

let currentProfile = null;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Returns current date formatted in IST (YYYY-MM-DD).
 */
export function getTodayIst() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Loads teacher overview data from RPC or database queries.
 */
export async function loadTeacherOverviewData(supabase, profile) {
  const todayIst = getTodayIst();

  if (!isSupabaseConfigured()) {
    // Demo Mode simulation
    const students = DemoDB.getStudents ? DemoDB.getStudents() : [];
    const activeStudents = students.filter((s) => s.active !== false);
    return {
      assigned_count: activeStudents.length,
      not_practiced_today: activeStudents.slice(0, 5).map((s) => ({
        id: s.id,
        student_code: s.student_code,
        full_name: s.full_name,
        level: s.level,
      })),
      needs_attention: [
        {
          entry_date: todayIst,
          student_name: 'Diya Patel',
          student_code: 'STU102',
          flag_note: 'Unusually high speed flagged for review',
        },
      ],
      pending_review: [
        {
          entry_date: todayIst,
          student_name: 'Aarav Sharma',
          student_code: 'STU101',
          correct: 19,
          total: 20,
        },
        {
          entry_date: todayIst,
          student_name: 'Kabir Verma',
          student_code: 'STU103',
          correct: 18,
          total: 20,
        },
      ],
      upcoming_tests: [
        {
          id: 'demo-test-1',
          title: 'Week 1 — Speed Drill Challenge',
          test_date: todayIst,
          test_type: 'online',
        },
      ],
    };
  }

  // 1. Try teacher_get_overview RPC
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('teacher_get_overview');
    if (!rpcErr && rpcData) {
      return rpcData;
    }
  } catch (err) {
    console.warn('teacher_get_overview RPC call skipped or failed, using query fallback:', err);
  }

  // 2. Query fallback
  let assignedIds = [];

  if (profile.role === 'admin') {
    const { data: allStudents } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'student')
      .eq('active', true);
    assignedIds = (allStudents || []).map((s) => s.id);
  } else {
    const { data: assignments } = await supabase
      .from('teacher_student_assignments')
      .select('student_id')
      .eq('teacher_id', profile.id);
    assignedIds = (assignments || []).map((a) => a.student_id);
  }

  if (assignedIds.length === 0) {
    return {
      assigned_count: 0,
      not_practiced_today: [],
      needs_attention: [],
      pending_review: [],
      upcoming_tests: [],
    };
  }

  const [studentsRes, todayResultsRes, flaggedRes, pendingRes, testsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, student_code, full_name, level')
      .in('id', assignedIds)
      .eq('active', true)
      .order('full_name', { ascending: true }),

    supabase
      .from('results')
      .select('student_id')
      .in('student_id', assignedIds)
      .eq('entry_date', todayIst),

    supabase
      .from('results')
      .select('id, student_id, flag_note, entry_date, profiles!results_student_id_fkey!inner(full_name, student_code)')
      .in('student_id', assignedIds)
      .eq('flagged', true)
      .order('entry_date', { ascending: false })
      .limit(20),

    supabase
      .from('results')
      .select('id, student_id, correct, total, entry_date, profiles!results_student_id_fkey!inner(full_name, student_code)')
      .in('student_id', assignedIds)
      .eq('verified', false)
      .gte('entry_date', new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10))
      .order('entry_date', { ascending: false })
      .limit(25),

    supabase
      .from('weekly_tests')
      .select('id, title, test_date, opens_at, closes_at, test_type')
      .gte('test_date', todayIst)
      .order('test_date', { ascending: true })
      .limit(10),
  ]);

  const practicedStudentIdSet = new Set((todayResultsRes.data || []).map((r) => r.student_id));
  const notPracticed = (studentsRes.data || []).filter((s) => !practicedStudentIdSet.has(s.id));

  const needsAttention = (flaggedRes.data || []).map((r) => ({
    result_id: r.id,
    student_id: r.student_id,
    student_name: r.profiles?.full_name || 'Student',
    student_code: r.profiles?.student_code || '',
    flag_note: r.flag_note,
    entry_date: r.entry_date,
  }));

  const pendingReview = (pendingRes.data || []).map((r) => ({
    result_id: r.id,
    student_id: r.student_id,
    student_name: r.profiles?.full_name || 'Student',
    student_code: r.profiles?.student_code || '',
    correct: r.correct,
    total: r.total,
    entry_date: r.entry_date,
  }));

  return {
    assigned_count: assignedIds.length,
    not_practiced_today: notPracticed,
    needs_attention: needsAttention,
    pending_review: pendingReview,
    upcoming_tests: testsRes.data || [],
  };
}

/**
 * Initializes and renders the Teacher Overview page.
 */
export async function initTeacherOverview() {
  currentProfile = await requireAuth(['teacher', 'admin']);
  if (!currentProfile) return;
  renderStaffHome(currentProfile);

  const todayIst = getTodayIst();
  const dateEl = document.getElementById('overview-today-ist');
  if (dateEl) {
    dateEl.textContent = todayIst;
  }

  const supabase = await getSupabase();
  const data = await loadTeacherOverviewData(supabase, currentProfile);

  renderOverview(data);
  renderSlipping(supabase, currentProfile).catch(() => {});
  await loadTeacherLiveClasses(supabase, currentProfile);
}

/**
 * "Slipping away": students with no practice for 3-6 days, with a WhatsApp message
 * for the parent. Hidden when nobody is slipping or the data is unavailable.
 */
async function renderSlipping(supabase, profile) {
  const section = document.getElementById('teacher-slipping');
  const box = document.getElementById('container-slipping');
  if (!section || !box) return;
  let students = [];
  let overview = null;
  if (!isSupabaseConfigured() || !supabase) {
    students = DemoDB.getStudents ? DemoDB.getStudents() : [];
    overview = demoOverview(students, getTodayIst());
  } else {
    overview = await loadInactivityOverview();
    const ids = (overview?.students || []).map((s) => s.id);
    if (!ids.length) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, student_code, active')
      .in('id', ids);
    if (error) return;
    students = data || [];
  }
  const list = slippingAway(overview, students);
  const html = slippingAwayHtml(list, profile?.full_name);
  section.hidden = !html;
  box.innerHTML = html;
  setText('badge-slipping-count', String(list.length));
}

/**
 * Loads and renders live classes assigned to the teacher.
 */
export async function loadTeacherLiveClasses(supabase, profile) {
  const section = document.getElementById('section-teacher-live-classes');
  const container = document.getElementById('container-teacher-live-classes');
  const livePulse = document.getElementById('badge-teacher-live-pulse');
  if (!section || !container) return;

  try {
    let classes = [];
    if (!isSupabaseConfigured()) {
      classes = [];
    } else {
      let query = supabase
        .from('live_classes')
        .select(`
          id,
          title,
          scheduled_start_time,
          duration_minutes,
          status,
          provider_status,
          target_level,
          target_student_ids,
          teacher_id,
          invited_teacher_ids
        `)
        .in('status', ['scheduled', 'waiting', 'live'])
        .order('scheduled_start_time', { ascending: true });

      if (profile.role === 'teacher') {
        query = query.or(`teacher_id.eq.${profile.id},invited_teacher_ids.cs.["${profile.id}"]`);
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        classes = data;
      }
    }

    if (classes.length === 0) {
      section.style.display = 'none';
      return;
    }

    section.style.display = 'block';
    const hasLive = classes.some((c) => c.status === 'live');
    if (livePulse) {
      livePulse.style.display = hasLive ? 'inline-block' : 'none';
    }

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: var(--space-3);">
        ${classes
          .map((cls) => {
            const audience = cls.target_student_ids?.length
              ? `${cls.target_student_ids.length} students`
              : cls.target_level || 'All Levels';
            const isInvited = Array.isArray(cls.invited_teacher_ids) && cls.invited_teacher_ids.includes(profile.id);
            const isLive = cls.status === 'live';
            const badgeClass = isLive ? 'badge-success' : cls.status === 'waiting' ? 'badge-warning' : 'badge-info';
            const statusLabel = isLive ? '● Live Now' : cls.status === 'waiting' ? 'Waiting for Teacher' : 'Scheduled';

            return `
              <div class="card" style="padding: var(--space-3) var(--space-4); background: ${isLive ? '#f0fdf4' : 'var(--bg-surface-elevated, #f9fafb)'}; border: 1px solid ${isLive ? '#86efac' : 'var(--border-hairline)'}; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: var(--space-3);">
                <div>
                  <div style="display: flex; align-items: center; gap: var(--space-2); margin-bottom: 2px;">
                    <strong style="color: var(--text-main); font-size: var(--text-base);">${escapeHtml(cls.title)}</strong>
                    <span class="badge ${badgeClass}" style="font-size: var(--text-xs);">${statusLabel}</span>
                    ${isInvited ? '<span class="badge badge-info" style="font-size: 11px;">Invited Participant</span>' : ''}
                  </div>
                  <div style="font-size: var(--text-xs); color: var(--text-muted); display: flex; gap: var(--space-2); align-items: center;">
                    <span>Start: <strong class="num" style="color: var(--text-main);">${formatTimeIST(cls.scheduled_start_time)}</strong></span>
                    <span aria-hidden="true">&middot;</span>
                    <span>Audience: <strong>${escapeHtml(audience)}</strong></span>
                    <span aria-hidden="true">&middot;</span>
                    <span>Duration: ${cls.duration_minutes || 60}m</span>
                  </div>
                </div>
                <div style="display: flex; gap: var(--space-2); align-items: center;">
                  ${
                    isInvited
                      ? `<a href="/pages/live-room.html?classId=${cls.id}" class="btn btn-primary btn-sm" style="text-decoration: none; font-weight: 600;">
                          Join as participant &rarr;
                        </a>`
                      : profile.role === 'teacher' && cls.teacher_id === profile.id
                        ? `<a href="/pages/live-room.html?classId=${encodeURIComponent(cls.id)}&amp;start=1" class="btn btn-primary btn-sm">
                          Start class &rarr;
                        </a>`
                        : ''
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  } catch (err) {
    console.error('Error loading teacher live classes:', err);
  }
}

function initialOf(name) {
  return (String(name || '').replace(/\(.*?\)/g, '').trim().match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase();
}

function whoHtml(name, sub) {
  return `<div class="pn-who"><span class="pn-av" aria-hidden="true">${escapeHtml(initialOf(name))}</span>
    <span style="min-width: 0;"><b>${escapeHtml(name || 'Student')}</b><small class="num">${escapeHtml(sub || '')}</small></span></div>`;
}

function shortDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

export function renderOverview(data) {
  const assignedCount = data.assigned_count || 0;
  const notPracticed = data.not_practiced_today || [];
  const needsAttention = data.needs_attention || [];
  const pendingReview = data.pending_review || [];
  const upcomingTests = data.upcoming_tests || [];

  setText('stat-assigned-students', String(assignedCount));
  setText('stat-not-practiced', String(notPracticed.length));
  setText('stat-pending-review', String(pendingReview.length));
  setText('stat-needs-attention', String(needsAttention.length));
  setText('stat-upcoming-tests', String(upcomingTests.length));
  setText('badge-not-practiced-count', String(notPracticed.length));
  setText('badge-attention-count', String(needsAttention.length));
  setText('badge-pending-count', String(needsAttention.length + pendingReview.length));
  setText('sub-not-practiced', notPracticed.length ? 'Tap to see who' : 'Everyone has practised 🎉');
  setText('sub-upcoming-tests', upcomingTests[0] ? `Next: ${shortDate(upcomingTests[0].test_date)}` : 'Nothing scheduled');

  // Colour the "today" tiles: amber when something waits, green when clear.
  const tone = (key, n) => {
    const el = document.querySelector(`[data-todo="${key}"]`);
    if (!el) return;
    el.classList.toggle('is-warn', n > 0);
    el.classList.toggle('is-good', n === 0);
  };
  tone('practice', notPracticed.length);
  tone('review', pendingReview.length);
  const flags = document.querySelector('[data-todo="flags"]');
  if (flags) flags.classList.toggle('is-bad', needsAttention.length > 0);

  // 1. Not practised today: one row per student, the whole row opens the profile.
  const containerNotPracticed = document.getElementById('container-not-practiced');
  if (containerNotPracticed) {
    if (!assignedCount) {
      containerNotPracticed.innerHTML = '<div class="pn-empty">No students are assigned to you yet. Ask your centre head to give you your students.</div>';
    } else if (notPracticed.length === 0) {
      containerNotPracticed.innerHTML = '<div class="pn-empty is-good">🎉 All your students have practised today!</div>';
    } else {
      containerNotPracticed.innerHTML = `<ul class="pn-rows">${notPracticed
        .map((s) => `<li><a class="pn-rowlink" href="/pages/student-detail.html?id=${encodeURIComponent(s.id)}">
            ${whoHtml(s.full_name, [s.student_code, s.level].filter(Boolean).join(' · '))}
            <span class="pn-go" aria-hidden="true">›</span><span class="sr-only">Open profile</span></a></li>`)
        .join('')}</ul>`;
    }
  }

  // 2. Needs a look: flagged first, then unverified scores.
  const containerAttention = document.getElementById('container-needs-attention');
  if (containerAttention) {
    containerAttention.innerHTML = needsAttention.length
      ? `<ul class="pn-rows">${needsAttention
        .map((item) => `<li>${whoHtml(item.student_name, `${item.student_code || ''} · ${shortDate(item.entry_date)}`)}
            <span class="pn-dot is-warn" title="${escapeHtml(item.flag_note || '')}">🚩 ${escapeHtml(item.flag_note || 'Flagged')}</span></li>`)
        .join('')}</ul>`
      : '';
  }
  const containerPending = document.getElementById('container-pending-review');
  if (containerPending) {
    if (pendingReview.length === 0) {
      containerPending.innerHTML = needsAttention.length ? '' : '<div class="pn-empty is-good">Nothing to check. All scores are verified.</div>';
    } else {
      const max = 6;
      containerPending.innerHTML = `<ul class="pn-rows"${needsAttention.length ? ' style="border-top: 1px solid var(--border-hairline);"' : ''}>${pendingReview
        .slice(0, max)
        .map((item) => {
          const pct = item.total ? Math.round((100 * (item.correct || 0)) / item.total) : null;
          return `<li>${whoHtml(item.student_name, `${item.student_code || ''} · ${shortDate(item.entry_date)}`)}
            <span class="pn-score num">${escapeHtml(item.correct ?? '—')}/${escapeHtml(item.total ?? '—')}${pct === null ? '' : ` <small>${pct}%</small>`}</span></li>`;
        })
        .join('')}${pendingReview.length > max ? `<li class="pn-more"><a href="/pages/review.html">and ${pendingReview.length - max} more in Review</a></li>` : ''}</ul>`;
    }
  }

  // 3. Upcoming weekly tests
  const containerTests = document.getElementById('container-upcoming-tests');
  if (containerTests) {
    containerTests.innerHTML = upcomingTests.length
      ? `<ul class="pn-rows">${upcomingTests
        .map((t) => `<li><div class="pn-who"><span class="pn-av" aria-hidden="true">📝</span><span><b>${escapeHtml(t.title || 'Weekly test')}</b><small>${escapeHtml(t.test_type || 'standard')}</small></span></div>
            <span class="pn-dot">${escapeHtml(shortDate(t.test_date))}</span></li>`)
        .join('')}</ul>`
      : '<div class="pn-empty">No weekly tests scheduled.</div>';
  }
}

if (typeof window !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    initTeacherOverview();
  });
}
