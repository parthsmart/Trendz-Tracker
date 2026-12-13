/**
 * Trendz Tracker - Admin Overview Controller (js/adminOverview.js)
 * 
 * Coordinates:
 * 1. Admin-only Route Guard
 * 2. Single call to database RPC public.admin_overview() (or DemoDB.getAdminOverview in demo mode)
 * 3. Calculation of top summary statistics (Active, Entered Today, Not Entered, Avg 7d Accuracy, Longest Streak)
 * 4. Phase 5b: Streak Milestone Alerts via RPC public.admin_milestones(7) with Copy & WhatsApp share actions
 * 5. "Needs Attention" detection (active students with no entry in >= 3 days)
 * 6. In-browser instant search, level filter, status filter, multi-column sorting
 * 7. 25-row paginated student table with Indian Standard Time dates & Monthly Report links
 * 8. Phase 5b: Weekly Report Email preview modal, manual send, and report_log delivery history
 * 
 * STRICT COMPLIANCE:
 * - Never compute streaks, points, accuracy, or attendance in JavaScript; consume directly from RPCs.
 * - Never use browser clock for "today"; authoritative Indian Standard Time is used.
 */

import { renderStaffHome } from './staffHome.js';
import { cachedTodayIst } from './rpcCache.js';
import { isSupabaseConfigured } from './config.js';
import { isDemoMode } from './demoDb.js';
import { requireAuth } from './guard.js';
import { setupAdminNav, setupModalListeners, openModal, closeModal } from './modal.js';
import {
  fetchAdminMilestones,
  fetchReportLogs,
  requestWeeklyReportPreview,
  requestWeeklyReportSend,
  buildMilestoneMessage,
  formatTimestampIST,
} from './monthlyReportData.js';
import { getISTDateString, formatDisplayDateIST } from './stats.js';
import { getSupabase, DemoDB } from './supabaseClient.js';
import { showToast } from './toast.js';
import { levelFilterOptionsHtml, matchesLevelFilter } from '../shared/levels.js';
import { centreCellHtml, loadCentreLabels, loadStudentCentres, showsCentreColumn } from './centreColumn.js';
import { roleLabel } from './roles.js';
import { loadPracticePulse, weekPulse, weekPulseHtml } from './practicePulse.js';

export function formatTimeIST(dateVal) {
  if (!dateVal) return 'Unavailable';
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return 'Unavailable';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

const PAGE_SIZE = 25;

// State
let allOverviewData = [];
// Owners and directors see every centre, so the overview shows each student's centre.
let showCentre = false;
let centreLabels = new Map();
let todayIST = '';
let currentSearch = '';
let currentLevelFilter = '';
let currentStatusFilter = '';
let currentSortColumn = 'student_code';
let currentSortAsc = true;
let currentPage = 1;

/**
 * Escapes HTML characters for safe DOM insertion
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Calculates calendar day difference between two YYYY-MM-DD IST dates.
 */
function getDaysDifference(dateStrA, dateStrB) {
  if (!dateStrA || !dateStrB) return 999;
  const [y1, m1, d1] = dateStrA.split('-').map(Number);
  const [y2, m2, d2] = dateStrB.split('-').map(Number);
  const utcA = Date.UTC(y1, m1 - 1, d1);
  const utcB = Date.UTC(y2, m2 - 1, d2);
  return Math.round(Math.abs(utcA - utcB) / (24 * 60 * 60 * 1000));
}

/**
 * Initializes the Overview page
 */
async function initAdminOverview() {
  const profile = await requireAuth(['admin']);
  if (!profile) return;

  setupAdminNav(profile);
  renderStaffHome(profile);
  const roleEl = document.getElementById('overview-role-label');
  if (roleEl) roleEl.textContent = roleLabel(profile);
  showCentre = showsCentreColumn(profile);
  const centreHeader = document.getElementById('overview-centre-col');
  if (centreHeader) centreHeader.hidden = !showCentre;
  setupModalListeners();
  renderDemoBanner();

  attachEventListeners();

  await Promise.all([
    loadOverviewData(),
    loadMilestoneAlerts(),
    loadReportLogs(),
    checkBackupStalenessBanner(),
    renderWeekPulse(),
  ]);
}

/** "16 of 28 students practised this week, up from 14" (practice_pulse, migration 65). */
async function renderWeekPulse() {
  const el = document.getElementById('overview-pulse');
  if (!el || !isSupabaseConfigured() || isDemoMode()) return;
  const wk = weekPulse(await loadPracticePulse(await getSupabase()));
  el.hidden = !wk;
  el.innerHTML = wk ? weekPulseHtml(wk) : '';
}

/**
 * Renders the visible persistent demo banner if running in demo mode
 */
function renderDemoBanner() {
  const placeholder = document.getElementById('config-banner-placeholder');
  if (!placeholder) return;

  if (isDemoMode()) {
    placeholder.innerHTML = `
      <div class="banner banner-warning" style="margin-bottom: var(--space-4);" role="alert">
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <span style="font-size: 1.1rem;" aria-hidden="true">⚠️</span>
          <div>
            <strong>DEMO MODE — data is fake:</strong> Running with simulated sample students on development host.
          </div>
        </div>
      </div>
    `;
  }
}

/**
 * Loads Phase 5b Streak Milestones from RPC `admin_milestones(7)`
 */
async function loadMilestoneAlerts() {
  const listEl = document.getElementById('milestone-alerts-list');
  const countEl = document.getElementById('milestone-alerts-count');
  if (!listEl) return;

  try {
    const milestones = await fetchAdminMilestones(7);

    if (countEl) {
      countEl.textContent = `${milestones.length} milestone${milestones.length === 1 ? '' : 's'} (last 7 days)`;
    }

    if (!milestones || milestones.length === 0) {
      listEl.innerHTML = `
        <div style="font-size: var(--text-sm); color: var(--text-muted); padding: var(--space-2) 0;">
          No new 25, 50, 100, or 200-day streak milestones reached in the past 7 days.
        </div>
      `;
      return;
    }

    listEl.innerHTML = `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: var(--space-3);">
        ${milestones
          .map((m, idx) => {
            const msg = buildMilestoneMessage(m);
            const waUrl = `https://wa.me/?text=${encodeURIComponent(msg)}`;
            const milestoneNum = Number(m.milestone || m.current_streak || 25);
            const curStreak = Number(m.current_streak || milestoneNum);
            const icon =
              milestoneNum >= 200
                ? '👑'
                : milestoneNum >= 100
                  ? '💎'
                  : milestoneNum >= 50
                    ? '🥇'
                    : '🥈';

            return `
              <div style="display: flex; flex-direction: column; justify-content: space-between; gap: var(--space-3); padding: var(--space-3) var(--space-4); background: var(--bg-surface-subtle); border: 1px solid var(--border-hairline); border-radius: var(--radius-md);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-2);">
                  <div style="min-width: 0;">
                    <div style="font-weight: 700; font-size: var(--text-sm);">
                      <a href="/pages/student-detail.html?id=${encodeURIComponent(m.student_id)}" style="color: var(--color-primary); text-decoration: none;">
                        ${escapeHtml(m.full_name)}
                      </a>
                    </div>
                    <div style="font-size: var(--text-xs); color: var(--text-muted); display: flex; gap: 4px; align-items: center; margin-top: 2px;">
                      <span class="num">${escapeHtml(m.student_code)}</span>
                      <span aria-hidden="true">·</span>
                      <span>${escapeHtml(m.level || 'Unassigned')}</span>
                    </div>
                  </div>
                  <div style="text-align: right; white-space: nowrap;">
                    <div style="font-weight: 800; font-size: var(--text-sm); color: var(--text-main);">
                      ${icon} ${milestoneNum}-Day Milestone
                    </div>
                    <div style="font-size: 11px; color: #f97316; font-weight: 600;">
                      🔥 ${curStreak}d current streak
                    </div>
                  </div>
                </div>

                <div style="display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2); border-top: 1px solid var(--border-hairline); padding-top: var(--space-2);">
                  <button
                    type="button"
                    class="btn btn-outline btn-sm btn-copy-milestone"
                    data-milestone-idx="${idx}"
                    style="font-size: 11px; padding: 4px 10px;"
                  >
                    Copy Message
                  </button>
                  <a
                    href="${waUrl}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn btn-primary btn-sm"
                    style="font-size: 11px; padding: 4px 10px; text-decoration: none;"
                  >
                    WhatsApp &nearr;
                  </a>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    // Attach copy handlers
    listEl.querySelectorAll('.btn-copy-milestone').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-milestone-idx'));
        const item = milestones[idx];
        if (!item) return;
        const text = buildMilestoneMessage(item);
        try {
          await navigator.clipboard.writeText(text);
          showToast('success', `Copied congratulatory message for ${item.full_name}`);
        } catch {
          showToast('info', text);
        }
      });
    });
  } catch (err) {
    console.warn('Could not load admin milestones:', err);
    if (countEl) countEl.textContent = 'Unavailable';
    listEl.innerHTML = `
      <div style="font-size: var(--text-xs); color: var(--text-muted);">
        Could not load milestone alerts: ${escapeHtml(err.message || 'Unknown error')}
      </div>
    `;
  }
}

/**
 * Loads Phase 5b Weekly Report Delivery History (`report_log`)
 */
async function loadReportLogs() {
  const tbody = document.getElementById('report-log-table-body');
  if (!tbody) return;

  try {
    const logs = await fetchReportLogs(10);

    if (!logs || logs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; color: var(--text-muted); padding: var(--space-5);">
            No weekly reports have been logged yet. Click <strong>Preview Weekly Report</strong> or <strong>Send Report Now</strong> above.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = logs
      .map((row) => {
        const weekStr = row.week_start ? formatDisplayDateIST(row.week_start) : '—';
        const kindLabel = row.kind === 'cron' ? 'Scheduled (Cron)' : 'Manual (Admin)';
        const status = String(row.status || 'sending').toLowerCase();

        let statusHtml = `<span style="color: var(--text-muted); font-weight: 600;">⏳ Sending</span>`;
        if (status === 'sent') {
          statusHtml = `<span style="color: var(--color-score-perfect); font-weight: 700;">✓ Sent</span>`;
        } else if (status === 'failed') {
          statusHtml = `<span style="color: var(--color-danger); font-weight: 700;">✕ Failed</span>`;
        }

        const timeStr = formatTimestampIST(row.finished_at || row.created_at);
        const detailStr = row.error
          ? `<span style="color: var(--color-danger); font-size: var(--text-xs);">${escapeHtml(row.error)}</span>`
          : `<span style="color: var(--text-muted); font-size: var(--text-xs);">Delivered</span>`;

        return `
          <tr>
            <td class="num" style="font-weight: 600;">${escapeHtml(weekStr)}</td>
            <td style="font-size: var(--text-xs); color: var(--text-muted);">${escapeHtml(kindLabel)}</td>
            <td>${statusHtml}</td>
            <td class="num" style="font-size: var(--text-xs); color: var(--text-muted);">${escapeHtml(row.to_email || '—')}</td>
            <td class="num" style="font-size: var(--text-xs); color: var(--text-muted);">${escapeHtml(timeStr)}</td>
            <td>${detailStr}</td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    console.warn('Could not load report_log:', err);
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="color: var(--text-muted); font-size: var(--text-xs); padding: var(--space-4);">
          Could not load report history: ${escapeHtml(err.message || 'Check database connection.')}
        </td>
      </tr>
    `;
  }
}

/**
 * Subtracts calendar days from a YYYY-MM-DD date string.
 */
function subtractDaysIST(dateStr, days) {
  if (!dateStr) return '';
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Practice that is saved outside results/activity_results: Jr.MCWC score entries
 * (student_rounds) and Weekly Test attempts. Each becomes { student_id, day, at } so it
 * can mark a student as entered today and move their last entry date. These rows have
 * no correct/total, so they never change 7-day entries or accuracy.
 */
export function buildOtherPracticeRows(studentRoundRows, weeklyAttemptRows) {
  const out = [];
  if (Array.isArray(studentRoundRows)) {
    for (const r of studentRoundRows) {
      if (!r || !r.student_id) continue;
      const day = r.round_date ? String(r.round_date).slice(0, 10) : (r.created_at ? getISTDateString(r.created_at) : null);
      if (!day) continue;
      out.push({ student_id: r.student_id, day, at: r.created_at || null });
    }
  }
  if (Array.isArray(weeklyAttemptRows)) {
    for (const w of weeklyAttemptRows) {
      if (!w || !w.student_id) continue;
      const at = w.finished_at || w.started_at || null;
      if (!at) continue;
      const day = getISTDateString(at);
      if (!day) continue;
      out.push({ student_id: w.student_id, day, at });
    }
  }
  return out;
}

/**
 * Enriches admin_overview rows with recent activity_results (Elements, Flash Anzan, Memoriad),
 * 7-day results, and other saved practice (Jr.MCWC entries, Weekly Tests) so last_entry_date,
 * entered_today, entries_7d, and accuracy_7d reflect all practice.
 */
export function enrichOverviewRows(overviewRows, activityRows, resultRows, currentTodayIST, otherPracticeRows = null) {
  if (!Array.isArray(overviewRows)) return [];
  const sevenDaysAgoIST = subtractDaysIST(currentTodayIST, 6);

  const actByStudent = new Map();
  if (Array.isArray(activityRows)) {
    for (const r of activityRows) {
      if (!r || !r.student_id) continue;
      if (!actByStudent.has(r.student_id)) actByStudent.set(r.student_id, []);
      actByStudent.get(r.student_id).push(r);
    }
  }

  const resByStudent = new Map();
  if (Array.isArray(resultRows)) {
    for (const r of resultRows) {
      if (!r || !r.student_id) continue;
      if (!resByStudent.has(r.student_id)) resByStudent.set(r.student_id, []);
      resByStudent.get(r.student_id).push(r);
    }
  }

  const otherByStudent = new Map();
  if (Array.isArray(otherPracticeRows)) {
    for (const o of otherPracticeRows) {
      if (!o || !o.student_id || !o.day) continue;
      if (!otherByStudent.has(o.student_id)) otherByStudent.set(o.student_id, []);
      otherByStudent.get(o.student_id).push(o);
    }
  }

  return overviewRows.map((student) => {
    const stuId = student.student_id;
    const stuActs = actByStudent.get(stuId) || [];
    const stuRes = resByStudent.get(stuId) || [];
    const stuOther = otherByStudent.get(stuId) || [];

    let latestOtherDate = null;
    for (const o of stuOther) {
      // Ignore future-dated entries so they cannot mark someone as entered today early.
      if (o.day > currentTodayIST) continue;
      if (!latestOtherDate || o.day > latestOtherDate) latestOtherDate = o.day;
    }

    let latestActDate = null;
    const acts7d = [];
    for (const a of stuActs) {
      const dStr = a.created_at ? getISTDateString(a.created_at) : null;
      if (!dStr) continue;
      if (!latestActDate || dStr > latestActDate) {
        latestActDate = dStr;
      }
      if (dStr >= sevenDaysAgoIST && dStr <= currentTodayIST) {
        acts7d.push(a);
      }
    }

    let latestResDate = student.last_entry_date || null;
    const res7d = [];
    for (const r of stuRes) {
      const dStr = r.entry_date ? String(r.entry_date).slice(0, 10) : (r.created_at ? getISTDateString(r.created_at) : null);
      if (!dStr) continue;
      if (!latestResDate || dStr > latestResDate) {
        latestResDate = dStr;
      }
      if (dStr >= sevenDaysAgoIST && dStr <= currentTodayIST) {
        res7d.push(r);
      }
    }

    const effectiveLastDate =
      [latestResDate, latestActDate, latestOtherDate].filter(Boolean).sort().pop() || null;

    const baseEntries7d = Array.isArray(resultRows)
      ? Math.max(Number(student.entries_7d) || 0, res7d.length)
      : Number(student.entries_7d) || 0;
    const effectiveEntries7d = baseEntries7d + acts7d.length;

    let effectiveAccuracy7d = student.accuracy_7d;
    if (acts7d.length > 0) {
      let totalCorrect = 0;
      let totalAttempted = 0;
      for (const r of res7d) {
        totalCorrect += Math.max(0, Number(r.correct) || 0);
        totalAttempted += Math.max(0, Number(r.total) || 0);
      }
      for (const a of acts7d) {
        totalCorrect += Math.max(0, Number(a.correct) || 0);
        totalAttempted += Math.max(0, Number(a.total) || 0);
      }
      if (totalAttempted > 0) {
        effectiveAccuracy7d = Number(((totalCorrect / totalAttempted) * 100).toFixed(1));
      }
    }

    const effectiveEnteredToday = Boolean(
      student.entered_today || (effectiveLastDate && effectiveLastDate === currentTodayIST)
    );

    // Compute actual first/latest entry timestamps within IST boundaries for todayIST
    let firstEntryTime = student.first_entry_time || 'Unavailable';
    let latestEntryTime = student.latest_entry_time || 'Unavailable';

    const [tYear, tMonth, tDay] = currentTodayIST.split('-').map(Number);
    if (tYear && tMonth && tDay) {
      // IST is UTC + 5:30 (5.5 hours = 19,800,000 ms)
      const startOfTodayISTMs = Date.UTC(tYear, tMonth - 1, tDay, 0, 0, 0) - (5.5 * 3600 * 1000);
      const endOfTodayISTMs = Date.UTC(tYear, tMonth - 1, tDay, 23, 59, 59, 999) - (5.5 * 3600 * 1000);

      const todayEntries = [];
      for (const a of stuActs) {
        if (a && a.created_at) {
          const ms = new Date(a.created_at).getTime();
          if (!isNaN(ms) && ms >= startOfTodayISTMs && ms <= endOfTodayISTMs) {
            todayEntries.push(new Date(ms));
          }
        }
      }
      for (const r of stuRes) {
        if (r && r.created_at) {
          const ms = new Date(r.created_at).getTime();
          if (!isNaN(ms) && ms >= startOfTodayISTMs && ms <= endOfTodayISTMs) {
            todayEntries.push(new Date(ms));
          }
        }
      }
      for (const o of stuOther) {
        if (o && o.at && o.day === currentTodayIST) {
          const ms = new Date(o.at).getTime();
          if (!isNaN(ms) && ms >= startOfTodayISTMs && ms <= endOfTodayISTMs) {
            todayEntries.push(new Date(ms));
          }
        }
      }
      todayEntries.sort((a, b) => a.getTime() - b.getTime());

      if (todayEntries.length > 0) {
        firstEntryTime = formatTimeIST(todayEntries[0]);
        latestEntryTime = formatTimeIST(todayEntries[todayEntries.length - 1]);
      }
    }

    return {
      ...student,
      last_entry_date: effectiveLastDate,
      entered_today: effectiveEnteredToday,
      entries_7d: effectiveEntries7d,
      accuracy_7d: effectiveAccuracy7d,
      first_entry_time: firstEntryTime,
      latest_entry_time: latestEntryTime,
    };
  });
}

/**
 * Fills #filter-overview-level from the one standard level list.
 */
function syncOverviewLevelFilterOptions() {
  const selectEl = document.getElementById('filter-overview-level');
  if (!selectEl) return;
  const currentVal = selectEl.value;
  selectEl.innerHTML = levelFilterOptionsHtml({ allLabel: 'All Levels' });
  if (currentVal && [...selectEl.options].some((o) => o.value === currentVal)) {
    selectEl.value = currentVal;
  }
}

/**
 * Fetches overview data from RPC admin_overview() once per page load
 */
async function loadOverviewData() {
  const tbody = document.getElementById('overview-table-body');
  if (tbody) {
    tbody.innerHTML = `
      <tr><td colspan="9"><div class="skeleton-row"></div></td></tr>
      <tr><td colspan="9"><div class="skeleton-row"></div></td></tr>
      <tr><td colspan="9"><div class="skeleton-row"></div></td></tr>
    `;
  }

  try {
    if (isSupabaseConfigured()) {
      const supabase = await getSupabase();
      if (supabase) {
        // Resolve authoritative Indian time, admin_overview RPC, and recent activity_results in parallel
        const [istRes, overviewRes, actRes, resRes, roundsRes, weeklyRes] = await Promise.all([
          (async () => {
            try {
              return await cachedTodayIst(supabase);
            } catch {
              return { data: null };
            }
          })(),
          supabase.rpc('admin_overview'),
          (async () => {
            try {
              return await supabase
                .from('activity_results')
                .select('student_id, correct, total, created_at')
                .order('created_at', { ascending: false })
                .limit(2000);
            } catch {
              return { data: null };
            }
          })(),
          (async () => {
            try {
              return await supabase
                .from('results')
                .select('student_id, correct, total, entry_date, created_at')
                .order('created_at', { ascending: false })
                .limit(2000);
            } catch {
              return { data: null };
            }
          })(),
          // Jr.MCWC score entries and Weekly Test attempts also count as practice today.
          (async () => {
            try {
              return await supabase
                .from('student_rounds')
                .select('student_id, round_date, created_at')
                .gte('round_date', getISTDateString(new Date(Date.now() - 14 * 86400000)))
                .limit(2000);
            } catch {
              return { data: null };
            }
          })(),
          (async () => {
            try {
              return await supabase
                .from('weekly_test_attempts')
                .select('student_id, started_at, finished_at')
                .gte('started_at', new Date(Date.now() - 14 * 86400000).toISOString())
                .limit(2000);
            } catch {
              return { data: null };
            }
          })(),
        ]);

        todayIST = istRes?.data
          ? getISTDateString(istRes.data)
          : getISTDateString(new Date());

        const { data, error } = overviewRes || {};
        if (!error && Array.isArray(data)) {
          allOverviewData = enrichOverviewRows(
            data,
            actRes?.data || null,
            resRes?.data || null,
            todayIST,
            buildOtherPracticeRows(roundsRes?.data || null, weeklyRes?.data || null)
          );
          if (showCentre) await attachCentres(supabase, allOverviewData);
          updateDashboard();
          return;
        } else if (error) {
          console.warn('RPC admin_overview error:', error.message);
          allOverviewData = [];
          updateDashboard();
          return;
        }
      }
      todayIST = getISTDateString(new Date());
      allOverviewData = [];
      updateDashboard();
      return;
    }

    // Demo Mode fallback (only when Supabase is not configured)
    todayIST = getISTDateString(new Date());
    allOverviewData = DemoDB.getAdminOverview();
    updateDashboard();
  } catch (err) {
    console.warn('Failed to load admin overview:', err);
    todayIST = getISTDateString(new Date());
    allOverviewData = isSupabaseConfigured() ? [] : DemoDB.getAdminOverview();
    updateDashboard();
  }
}

/** Adds each student's centre to the overview rows (owners and directors only). */
async function attachCentres(supabase, rowsList) {
  try {
    const [labels, centres] = await Promise.all([loadCentreLabels(supabase), loadStudentCentres(supabase)]);
    centreLabels = labels;
    for (const row of rowsList) row.centre_id = centres.get(row.student_id) || null;
  } catch (err) {
    console.warn('Could not load centres for the overview:', err);
  }
}

/**
 * Updates top summary cards, attention box, and triggers table re-render
 */
function updateDashboard() {
  const todayEl = document.getElementById('overview-today-ist');
  if (todayEl) {
    todayEl.textContent = formatDisplayDateIST(todayIST);
  }

  syncOverviewLevelFilterOptions();

  // 1. Calculate top summary metrics
  const activeStudents = allOverviewData.filter(s => !!s.active);
  const activeCount = activeStudents.length;

  const enteredTodayStudents = activeStudents.filter(s => !!s.entered_today);
  const enteredTodayCount = enteredTodayStudents.length;
  const notEnteredTodayCount = Math.max(0, activeCount - enteredTodayCount);

  // Average 7-day accuracy among active students with an accuracy value
  const accuracyValues = activeStudents
    .map(s => s.accuracy_7d)
    .filter(a => a !== null && a !== undefined && !isNaN(Number(a)));

  const avgAccuracy = accuracyValues.length > 0
    ? (accuracyValues.reduce((acc, v) => acc + Number(v), 0) / accuracyValues.length).toFixed(1)
    : '—';

  // Longest current streak
  let longestStreakVal = 0;
  let longestStreakName = '—';
  activeStudents.forEach(s => {
    const st = Number(s.current_streak) || 0;
    if (st > longestStreakVal) {
      longestStreakVal = st;
      longestStreakName = s.full_name || s.student_code;
    }
  });

  // Populate cards
  const elActive = document.getElementById('stat-active-students');
  const elEntered = document.getElementById('stat-entered-today');
  const elNotEntered = document.getElementById('stat-not-entered');
  const elAvgAcc = document.getElementById('stat-avg-accuracy');
  const elStreak = document.getElementById('stat-longest-streak');

  if (elActive) elActive.textContent = String(activeCount);
  if (elEntered) elEntered.innerHTML = `${enteredTodayCount} <small>of ${activeCount}</small>`;
  const bar = document.getElementById('bar-entered-today');
  if (bar) bar.style.width = `${activeCount ? Math.round((100 * enteredTodayCount) / activeCount) : 0}%`;
  if (elNotEntered) elNotEntered.textContent = String(notEnteredTodayCount);
  if (elAvgAcc) elAvgAcc.textContent = avgAccuracy !== '—' ? `${avgAccuracy}%` : '—';
  if (elStreak) {
    elStreak.textContent = longestStreakVal > 0
      ? `Longest streak 🔥 ${longestStreakVal}d · ${longestStreakName}`
      : 'No streaks yet';
  }

  renderCentreCards(activeStudents);

  // 2. Needs Attention: active students with no entry in 3 or more days
  renderNeedsAttention(activeStudents);

  // 3. Render filtered, sorted & paginated table
  renderTable();
}

/**
 * One card per centre with today's practice (owners and directors, 2+ centres).
 * Exported for tests.
 */
export function centreTodayCards(activeStudents, labels) {
  const by = new Map();
  for (const s of activeStudents) {
    if (!s.centre_id) continue;
    if (!by.has(s.centre_id)) by.set(s.centre_id, { id: s.centre_id, active: 0, done: 0 });
    const c = by.get(s.centre_id);
    c.active += 1;
    if (s.entered_today) c.done += 1;
  }
  return [...by.values()]
    .map((c) => ({ ...c, name: labels?.get(c.id)?.name || 'Centre', code: labels?.get(c.id)?.code || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function renderCentreCards(activeStudents) {
  const section = document.getElementById('overview-centres');
  const box = document.getElementById('overview-centre-cards');
  if (!section || !box) return;
  const cards = showCentre ? centreTodayCards(activeStudents, centreLabels) : [];
  section.hidden = cards.length < 2;
  if (section.hidden) return;
  box.innerHTML = cards.map((c) => {
    const pct = c.active ? Math.round((100 * c.done) / c.active) : 0;
    return `<div class="pn-ccard">
      <div class="pn-ccard-h"><div class="pn-who"><span class="pn-av" aria-hidden="true">🏫</span><span><b>${escapeHtml(c.name)}</b><small class="num">${escapeHtml(c.code)}</small></span></div>
        <span class="pn-dot${pct >= 70 ? ' is-good' : ' is-warn'}">${pct}% today</span></div>
      <div class="pn-ccard-stats"><span><b class="num">${c.done}</b> of <b class="num">${c.active}</b> practised today</span></div>
      <div class="pn-bar" aria-hidden="true"><span style="width: ${pct}%"></span></div>
      <div class="pn-ccard-actions"><a class="btn btn-outline btn-sm" href="/pages/centre.html?centre=${encodeURIComponent(c.id)}">Open centre</a></div>
    </div>`;
  }).join('');
}

/**
 * Renders the "Needs Attention" alert box for active students inactive for 3+ days
 */
function renderNeedsAttention(activeStudents) {
  const container = document.getElementById('needs-attention-box');
  const listEl = document.getElementById('attention-list');
  const countEl = document.getElementById('attention-count');
  if (!container || !listEl || !countEl) return;

  const inactiveList = activeStudents.filter(s => {
    if (!s.last_entry_date) return true; // never entered
    const days = getDaysDifference(todayIST, s.last_entry_date);
    return days >= 3;
  });

  if (inactiveList.length === 0) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';
  countEl.textContent = `${inactiveList.length} student${inactiveList.length === 1 ? '' : 's'}`;

  listEl.innerHTML = inactiveList.map(s => {
    const daysAgo = s.last_entry_date
      ? getDaysDifference(todayIST, s.last_entry_date)
      : null;
    const daysLabel = daysAgo !== null ? `${daysAgo} days ago` : 'Never recorded';

    return `
      <div class="attention-item">
        <div style="min-width: 0;">
          <div>
            <a href="/pages/student-detail.html?id=${encodeURIComponent(s.student_id)}" class="student-name-link" style="color: var(--color-primary); font-weight: 600; text-decoration: none;">
              ${escapeHtml(s.full_name)}
            </a>
          </div>
          <div style="font-size: 11px; color: var(--text-muted); display: flex; gap: 4px; align-items: center;">
            <span class="num">${escapeHtml(s.student_code)}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(s.level || 'Unassigned')}</span>
          </div>
        </div>
        <div style="text-align: right; white-space: nowrap;">
          <span style="font-size: 11px; font-weight: 700; color: var(--color-warning-text); display: block;">
            ${daysLabel}
          </span>
          <span style="font-size: 10px; color: var(--text-dim);">
            ${s.last_entry_date ? formatDisplayDateIST(s.last_entry_date) : 'No entries'}
          </span>
        </div>
      </div>
    `;
  }).join('');
}

/**
 * Filters, sorts, and renders the current page of students
 */
function renderTable() {
  const tbody = document.getElementById('overview-table-body');
  if (!tbody) return;

  // 1. Filter
  let filtered = allOverviewData.filter(student => {
    // Search query: match student_code or full_name
    if (currentSearch) {
      const q = currentSearch.toLowerCase();
      const matchName = String(student.full_name || '').toLowerCase().includes(q);
      const matchCode = String(student.student_code || '').toLowerCase().includes(q);
      if (!matchName && !matchCode) return false;
    }

    // Level filter
    if (!matchesLevelFilter(student.level, currentLevelFilter)) return false;

    // Status filter
    if (currentStatusFilter) {
      if (currentStatusFilter === 'done' && (!student.active || !student.entered_today)) return false;
      if (currentStatusFilter === 'pending' && (!student.active || student.entered_today)) return false;
      if (currentStatusFilter === 'inactive' && student.active) return false;
    }

    return true;
  });

  // 2. Sort
  filtered.sort((a, b) => {
    let valA = a[currentSortColumn];
    let valB = b[currentSortColumn];

    if (currentSortColumn === 'today_status') {
      valA = !a.active ? 0 : (a.entered_today ? 2 : 1);
      valB = !b.active ? 0 : (b.entered_today ? 2 : 1);
    } else if (currentSortColumn === 'accuracy_7d') {
      valA = valA !== null && valA !== undefined ? Number(valA) : -1;
      valB = valB !== null && valB !== undefined ? Number(valB) : -1;
    } else if (currentSortColumn === 'current_streak' || currentSortColumn === 'entries_7d') {
      valA = Number(valA) || 0;
      valB = Number(valB) || 0;
    } else if (typeof valA === 'string' || typeof valB === 'string') {
      valA = String(valA || '').toLowerCase();
      valB = String(valB || '').toLowerCase();
    }

    if (valA < valB) return currentSortAsc ? -1 : 1;
    if (valA > valB) return currentSortAsc ? 1 : -1;
    return 0;
  });

  // 3. Paginate
  const totalStudents = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalStudents / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;

  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  // Update pagination indicators
  const pageInfoEl = document.getElementById('overview-pagination-info');
  const pageCurEl = document.getElementById('overview-page-current');
  const btnPrev = document.getElementById('btn-page-prev');
  const btnNext = document.getElementById('btn-page-next');

  if (pageInfoEl) {
    if (totalStudents === 0) {
      pageInfoEl.textContent = 'Showing 0 of 0 students';
    } else {
      const endCount = Math.min(startIndex + PAGE_SIZE, totalStudents);
      pageInfoEl.textContent = `Showing ${startIndex + 1}–${endCount} of ${totalStudents} students`;
    }
  }
  if (pageCurEl) {
    pageCurEl.textContent = `Page ${currentPage} of ${totalPages}`;
  }
  if (btnPrev) btnPrev.disabled = currentPage <= 1;
  if (btnNext) btnNext.disabled = currentPage >= totalPages;

  // 4. Render rows or empty state
  if (pageRows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" class="empty-state-cell">
          <div class="empty-state" style="padding: var(--space-8) var(--space-4);">
            <div class="empty-state-icon" aria-hidden="true">🔍</div>
            <h3 class="empty-state-title">No students match your filter</h3>
            <p class="empty-state-desc">Try clearing your search term or selecting "All Levels" and "All Statuses".</p>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = pageRows.map(student => {
    // Today's Status Chip
    let statusChip = '';
    if (!student.active) {
      statusChip = '<span class="status-chip chip-inactive">Inactive</span>';
    } else if (student.entered_today) {
      statusChip = '<span class="status-chip chip-done">✓ Done</span>';
    } else {
      statusChip = '<span class="status-chip chip-pending">⏳ Not yet</span>';
    }

    // Last Entry Date
    const lastEntryStr = student.last_entry_date
      ? formatDisplayDateIST(student.last_entry_date)
      : '<span style="color: var(--text-dim);">No entries</span>';

    // 7-Day Accuracy
    const accStr = student.accuracy_7d !== null && student.accuracy_7d !== undefined
      ? `${Number(student.accuracy_7d).toFixed(1)}%`
      : '<span style="color: var(--text-dim);">—</span>';

    // Current Streak Display
    const streakNum = Number(student.current_streak) || 0;
    const streakDisplay = streakNum > 0
      ? `<span style="color: #f97316; font-weight: 700;">🔥 ${streakNum}d</span>`
      : '<span style="color: var(--text-dim);">0d</span>';

    return `
      <tr class="${student.active ? '' : 'row-inactive'}">
        <td style="font-weight: 600;">
          <a href="/pages/student-detail.html?id=${encodeURIComponent(student.student_id)}" class="student-name-link" style="color: var(--color-primary); font-weight: 600; text-decoration: none;">
            ${escapeHtml(student.full_name)}
          </a>
        </td>
        <td class="num" style="color: var(--text-muted); font-size: var(--text-xs);">
          ${escapeHtml(student.student_code)}
        </td>
        <td style="color: var(--text-muted);">
          ${student.level ? escapeHtml(student.level) : '<span style="color: var(--text-dim);">—</span>'}
        </td>
        ${showCentre ? centreCellHtml(centreLabels, student.centre_id, escapeHtml) : ''}
        <td>
          ${streakDisplay}
        </td>
        <td>
          ${statusChip}
        </td>
        <td style="font-size: var(--text-xs);">
          ${lastEntryStr}
        </td>
        <td class="num" style="text-align: right; font-weight: 500;">
          ${Number(student.entries_7d) || 0}
        </td>
        <td class="num" style="text-align: right; font-weight: 600; color: ${student.accuracy_7d && student.accuracy_7d >= 90 ? 'var(--color-accent-text)' : 'inherit'};">
          ${accStr}
        </td>
        <td style="text-align: right;">
          <a
            href="/pages/monthly-report.html?id=${encodeURIComponent(student.student_id)}"
            style="font-size: var(--text-xs); font-weight: 600; color: var(--color-primary); text-decoration: none;"
          >
            Monthly &rarr;
          </a>
        </td>
      </tr>
    `;
  }).join('');
}

/**
 * Handles opening the Weekly Report Preview modal
 */
async function handlePreviewWeeklyReport(triggerBtn) {
  const origLabel = triggerBtn ? triggerBtn.textContent : 'Preview Weekly Report';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'Loading Preview...';
  }

  try {
    const preview = await requestWeeklyReportPreview();

    const subjEl = document.getElementById('preview-report-subject');
    const iframeEl = document.getElementById('preview-report-iframe');
    const textEl = document.getElementById('preview-report-text');

    if (subjEl) subjEl.textContent = preview.subject || 'Trendz Tracker weekly report';
    if (iframeEl) iframeEl.srcdoc = preview.html || '';
    if (textEl) textEl.textContent = preview.text || '';

    openModal('weekly-report-preview-modal', triggerBtn);
  } catch (err) {
    showToast('error', err.message || 'Could not preview weekly report.');
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origLabel;
    }
  }
}

/**
 * Handles manually sending the Weekly Report email
 */
async function handleSendWeeklyReport(triggerBtn) {
  const origLabel = triggerBtn ? triggerBtn.textContent : 'Send Report Now';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'Sending...';
  }

  try {
    await requestWeeklyReportSend();
    showToast('success', 'Weekly report email sent successfully.');
    closeModal('weekly-report-preview-modal');
    await loadReportLogs();
  } catch (err) {
    showToast('error', err.message || 'Failed to send weekly report email.');
    await loadReportLogs();
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origLabel;
    }
  }
}

/**
 * Attaches search, filter, sort, pagination, and weekly report listeners
 */
function attachEventListeners() {
  // Search input
  const searchInput = document.getElementById('search-overview');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      currentSearch = e.target.value.trim();
      currentPage = 1;
      renderTable();
    });
  }

  // Level filter
  const levelSelect = document.getElementById('filter-overview-level');
  if (levelSelect) {
    levelSelect.addEventListener('change', (e) => {
      currentLevelFilter = e.target.value;
      currentPage = 1;
      renderTable();
    });
  }

  // Status filter (select + chips + the tappable KPI tiles stay in step)
  const statusSelect = document.getElementById('filter-overview-status');
  const syncStatusChips = () => {
    document.querySelectorAll('#overview-status-chips [data-overview-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.overviewFilter === currentStatusFilter ? 'true' : 'false');
    });
  };
  if (statusSelect) {
    statusSelect.addEventListener('change', (e) => {
      currentStatusFilter = e.target.value;
      currentPage = 1;
      syncStatusChips();
      renderTable();
    });
  }
  document.querySelectorAll('[data-overview-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      currentStatusFilter = b.dataset.overviewFilter;
      if (statusSelect) statusSelect.value = currentStatusFilter;
      currentPage = 1;
      syncStatusChips();
      renderTable();
      if (b.closest('#overview-kpis')) {
        document.getElementById('overview-status-chips')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // Table header sorting
  document.querySelectorAll('#overview-table th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.getAttribute('data-sort');
      if (currentSortColumn === col) {
        currentSortAsc = !currentSortAsc;
      } else {
        currentSortColumn = col;
        currentSortAsc = true;
      }

      // Update sort indicators
      document.querySelectorAll('#overview-table th[data-sort] .sort-icon').forEach(icon => {
        icon.textContent = '↕';
      });
      const icon = th.querySelector('.sort-icon');
      if (icon) {
        icon.textContent = currentSortAsc ? '▲' : '▼';
      }

      renderTable();
    });
  });

  // Pagination buttons
  const btnPrev = document.getElementById('btn-page-prev');
  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage--;
        renderTable();
      }
    });
  }

  const btnNext = document.getElementById('btn-page-next');
  if (btnNext) {
    btnNext.addEventListener('click', () => {
      currentPage++;
      renderTable();
    });
  }

  // Weekly Report Preview & Send actions
  const btnPreview = document.getElementById('btn-preview-weekly-report');
  if (btnPreview) {
    btnPreview.addEventListener('click', () => handlePreviewWeeklyReport(btnPreview));
  }

  const btnSend = document.getElementById('btn-send-weekly-report');
  if (btnSend) {
    btnSend.addEventListener('click', () => handleSendWeeklyReport(btnSend));
  }

  const btnModalSend = document.getElementById('btn-modal-send-weekly-report');
  if (btnModalSend) {
    btnModalSend.addEventListener('click', () => handleSendWeeklyReport(btnModalSend));
  }

  // HTML vs Plain Text toggle in preview modal
  const btnModeHtml = document.getElementById('btn-preview-mode-html');
  const btnModeText = document.getElementById('btn-preview-mode-text');
  const htmlWrap = document.getElementById('preview-html-wrapper');
  const textWrap = document.getElementById('preview-report-text');

  if (btnModeHtml && btnModeText && htmlWrap && textWrap) {
    btnModeHtml.addEventListener('click', () => {
      btnModeHtml.classList.add('active');
      btnModeText.classList.remove('active');
      htmlWrap.style.display = 'block';
      textWrap.style.display = 'none';
    });

    btnModeText.addEventListener('click', () => {
      btnModeText.classList.add('active');
      btnModeHtml.classList.remove('active');
      htmlWrap.style.display = 'none';
      textWrap.style.display = 'block';
    });
  }

  // Entered Today Clickable Card & Modal Handlers
  const btnEnteredCard = document.getElementById('btn-entered-today-card');
  const modalEntered = document.getElementById('modal-entered-today');
  const btnCloseEntered = document.getElementById('btn-close-entered-today-modal');
  const btnDoneEntered = document.getElementById('btn-done-entered-today-modal');
  const searchInputEntered = document.getElementById('search-entered-today-modal');

  if (btnEnteredCard) {
    btnEnteredCard.addEventListener('click', () => {
      openEnteredTodayModal();
    });
  }

  const closeEnteredModal = () => {
    closeModal('modal-entered-today');
    btnEnteredCard?.focus();
  };

  btnCloseEntered?.addEventListener('click', closeEnteredModal);
  btnDoneEntered?.addEventListener('click', closeEnteredModal);

  // Search input inside modal
  searchInputEntered?.addEventListener('input', (e) => {
    enteredTodaySearchQuery = e.target.value.trim();
    renderEnteredTodayList();
  });

  // Escape key listener for accessible dismissal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalEntered && modalEntered.style.display !== 'none') {
      closeEnteredModal();
    }
  });
}

let enteredTodaySearchQuery = '';
let cachedEnteredTodayStudents = [];

function openEnteredTodayModal() {
  const modal = document.getElementById('modal-entered-today');
  if (!modal) return;

  openModal('modal-entered-today');
  loadEnteredTodayModalContent();
}

async function loadEnteredTodayModalContent() {
  const contentEl = document.getElementById('entered-today-modal-content');
  const subtitleEl = document.getElementById('modal-entered-today-subtitle');
  if (!contentEl) return;

  contentEl.innerHTML = '<div class="loading-state" style="padding: var(--space-4);">Loading entered students...</div>';

  const enteredStudents = allOverviewData.filter((s) => Boolean(s.active && s.entered_today));

  if (subtitleEl) {
    subtitleEl.textContent = `${enteredStudents.length} active ${enteredStudents.length === 1 ? 'student has' : 'students have'} recorded qualifying practice today (${formatDisplayDateIST(todayIST)}).`;
  }

  // Authoritative to-do progress resolution for entered students today
  // daily_todo_log schema: (student_id, day) PRIMARY KEY with tasks_done, tasks_total, all_done
  const todoLogByStudent = new Map();
  let todoFetchError = null;

  if (isSupabaseConfigured()) {
    try {
      const supabase = await getSupabase();
      if (supabase && todayIST) {
        const { data: logs, error: todoErr } = await supabase
          .from('daily_todo_log')
          .select('student_id, tasks_done, tasks_total, all_done')
          .eq('day', todayIST);

        if (todoErr) {
          console.error('Failed to query daily_todo_log for today:', todoErr);
          todoFetchError = todoErr.message || 'Database error querying to-do log';
        } else if (Array.isArray(logs)) {
          for (const l of logs) {
            if (!l || !l.student_id) continue;
            todoLogByStudent.set(l.student_id, {
              tasks_done: Number(l.tasks_done) || 0,
              tasks_total: Number(l.tasks_total) || 0,
              all_done: Boolean(l.all_done),
            });
          }
        }
      }
    } catch (err) {
      console.error('Error in daily_todo_log retrieval:', err);
      todoFetchError = err.message || 'Error loading to-do progress';
    }
  } else if (isDemoMode() && DemoDB && DemoDB.getDailyTodoLog) {
    try {
      const logs = DemoDB.getDailyTodoLog();
      if (Array.isArray(logs)) {
        for (const l of logs) {
          const logDay = l?.day || l?.completed_date;
          if (l && logDay === todayIST && l.student_id) {
            todoLogByStudent.set(l.student_id, {
              tasks_done: Number(l.tasks_done ?? l.count ?? 0),
              tasks_total: Number(l.tasks_total ?? 0),
              all_done: Boolean(l.all_done),
            });
          }
        }
      }
    } catch (err) {
      console.warn('DemoDB daily_todo_log error:', err);
    }
  }

  cachedEnteredTodayStudents = enteredStudents.map((s) => {
    const todoEntry = todoLogByStudent.get(s.student_id);

    let doneCount = null;
    let totalCount = null;
    let isTodoComplete = false;

    if (todoEntry) {
      doneCount = todoEntry.tasks_done;
      totalCount = todoEntry.tasks_total;
      isTodoComplete = Boolean(todoEntry.all_done || (totalCount > 0 && doneCount >= totalCount));
    } else if (typeof s.todo_done_count === 'number' && typeof s.todo_total_count === 'number') {
      doneCount = s.todo_done_count;
      totalCount = s.todo_total_count;
      isTodoComplete = Boolean(totalCount > 0 && doneCount >= totalCount);
    } else if (typeof s.daily_tasks_count === 'number') {
      totalCount = s.daily_tasks_count;
      doneCount = 0;
      isTodoComplete = false;
    }

    return {
      student_id: s.student_id,
      student_code: s.student_code,
      full_name: s.full_name,
      level: s.level || '—',
      first_entry_time: s.first_entry_time || 'Unavailable',
      latest_entry_time: s.latest_entry_time || 'Unavailable',
      todo_done_count: doneCount,
      todo_total_count: totalCount,
      is_todo_complete: isTodoComplete,
      todo_fetch_error: todoFetchError,
    };
  });

  renderEnteredTodayList();
}

function renderEnteredTodayList() {
  const contentEl = document.getElementById('entered-today-modal-content');
  if (!contentEl) return;

  const query = enteredTodaySearchQuery.toLowerCase();
  const filtered = cachedEnteredTodayStudents.filter((s) => {
    if (!query) return true;
    const nameMatch = (s.full_name || '').toLowerCase().includes(query);
    const codeMatch = (s.student_code || '').toLowerCase().includes(query);
    return nameMatch || codeMatch;
  });

  if (filtered.length === 0) {
    contentEl.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: var(--space-5); font-size: var(--text-sm);">
        ${enteredTodaySearchQuery ? 'No matching students found.' : 'No students have recorded practice yet today.'}
      </div>
    `;
    return;
  }

  contentEl.innerHTML = `
    <div class="table-container" style="border: none;">
      <table class="data-table" aria-label="Students Entered Today" style="width: 100%;">
        <thead>
          <tr>
            <th>Student</th>
            <th>Level</th>
            <th>First Entry (IST)</th>
            <th>Latest Entry (IST)</th>
            <th>Daily To-Do Progress</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((s) => {
            let statusBadge = '<span class="badge" style="background: var(--color-surface-sunken); color: var(--text-muted); font-size: 11px;">Practice only</span>';
            let progressText = 'Unavailable';

            if (s.todo_fetch_error) {
              progressText = 'Error loading';
              statusBadge = '<span class="badge badge-warning" style="font-size: 11px;">Unavailable</span>';
            } else if (s.todo_total_count !== null && s.todo_done_count !== null) {
              if (s.todo_total_count > 0) {
                progressText = `${s.todo_done_count} / ${s.todo_total_count}`;
                if (s.is_todo_complete) {
                  statusBadge = `<span class="badge badge-success" style="background: #ecfdf5; color: #047857; font-weight: 700; font-size: 11px;">✓ All done (${s.todo_done_count}/${s.todo_total_count})</span>`;
                } else {
                  statusBadge = `<span class="badge" style="background: #eff6ff; color: var(--color-primary); font-weight: 700; font-size: 11px;">${s.todo_done_count} of ${s.todo_total_count} done</span>`;
                }
              } else {
                progressText = 'No to-dos assigned';
                statusBadge = '<span class="badge" style="background: var(--color-surface-sunken); color: var(--text-muted); font-size: 11px;">No tasks</span>';
              }
            }

            return `
              <tr>
                <td>
                  <a href="/pages/student-detail.html?id=${encodeURIComponent(s.student_id)}" style="font-weight: 700; color: var(--color-primary); text-decoration: none;">
                    ${escapeHtml(s.full_name)}
                  </a>
                  <div class="num" style="font-size: 11px; color: var(--text-muted);">${escapeHtml(s.student_code)}</div>
                </td>
                <td><span class="badge" style="font-size: 11px;">${escapeHtml(s.level)}</span></td>
                <td class="num" style="font-size: var(--text-xs); color: var(--text-muted);">${escapeHtml(s.first_entry_time)}</td>
                <td class="num" style="font-size: var(--text-xs); color: var(--text-muted);">${escapeHtml(s.latest_entry_time)}</td>
                <td class="num" style="font-size: var(--text-xs); font-weight: 600;">${escapeHtml(progressText)}</td>
                <td>${statusBadge}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

/**
 * Checks whether the last completed backup is older than 2 days (48 hours) or has never run,
 * and shows a non-blocking warning banner on /pages/admin.html linking to /pages/backup.html.
 */
async function checkBackupStalenessBanner() {
  const bannerEl = document.getElementById('overview-backup-warning-banner');
  const textEl = document.getElementById('overview-backup-warning-text');
  if (!bannerEl || !textEl) return;

  const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

  try {
    let lastCompletedIso = null;

    if (!isSupabaseConfigured()) {
      const status = DemoDB.getBackupStatus ? DemoDB.getBackupStatus() : null;
      const runs = Array.isArray(status?.runs) ? status.runs : [];
      const doneRun = runs.find((r) => r.status === 'done');
      lastCompletedIso = doneRun?.finished_at || doneRun?.started_at || null;
    } else {
      const supabase = await getSupabase();
      const { data, error } = await supabase
        .from('backup_runs')
        .select('finished_at, started_at, status, kind')
        .eq('status', 'done')
        .order('started_at', { ascending: false })
        .limit(1);

      if (error) {
        return;
      }
      if (Array.isArray(data) && data.length > 0) {
        lastCompletedIso = data[0].finished_at || data[0].started_at || null;
      }
    }

    if (!lastCompletedIso) {
      textEl.textContent =
        'No completed data backup has been recorded yet. Visit the Backup page to run a Google Sheet backup or download a full ZIP archive.';
      bannerEl.style.display = 'flex';
      return;
    }

    const lastMs = Date.parse(lastCompletedIso);
    if (!Number.isFinite(lastMs)) return;

    const ageMs = Date.now() - lastMs;
    if (ageMs > TWO_DAYS_MS) {
      const daysAgo = Math.floor(ageMs / (24 * 60 * 60 * 1000));
      textEl.textContent = `Last completed data backup was ${daysAgo} day${daysAgo === 1 ? '' : 's'} ago (${formatTimestampIST(lastCompletedIso)} IST). Please verify the nightly Google Sheet backup or download a fresh ZIP archive.`;
      bannerEl.style.display = 'flex';
    } else {
      bannerEl.style.display = 'none';
    }
  } catch {
    // Non-blocking check on overview page
  }
}

// Bootstrap
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initAdminOverview);
}

