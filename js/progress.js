/**
 * Trendz Tracker - Progress page controller (js/progress.js)
 *
 * Practice of one category and type at a time (js/progressGrowth.js), with the Jr.MCWC score
 * sheet as one more category for students who have rounds, then attendance and resources. This used to be the
 * "Score Sheet & Progress" view on the student home; it is reached from the
 * "Progress" tile in Practice & More.
 *
 * Like /pages/student.html it ALWAYS shows the logged-in student's own data and
 * never reads a student id from the URL.
 */

import { requireAuth } from './guard.js';
import './infoTooltip.js';
import { fetchStudentDashboardData, fetchStudentScoreSheetData } from './dashboardData.js';
import {
  renderResources,
  renderAttendanceCard,
  setupScoreSheetController,
} from './dashboardComponents.js';
import { CALENDAR_WEEKS, renderGrowth } from './progressGrowth.js';
import { fetchPracticeHistory } from './practiceHistory.js';
import { addDaysYMD } from './periods.js';
import { getISTDateString } from './stats.js';

const ROW_LIMIT = 1000;

function renderHeaderUser(profile) {
  const container = document.getElementById('user-pill-container');
  const nameEl = document.getElementById('header-user-name');
  const codeEl = document.getElementById('header-user-code');
  if (container) container.style.display = 'flex';
  if (nameEl) nameEl.textContent = profile.full_name || 'Student';
  if (codeEl) codeEl.textContent = profile.student_code || 'STU';

  document.getElementById('btn-header-logout')?.addEventListener('click', async () => {
    const { logoutUser } = await import('./auth.js');
    await logoutUser();
  });
}

async function initProgressPage() {
  const profile = await requireAuth(['student']);
  if (!profile) return;
  const studentId = profile.id;

  renderHeaderUser(profile);
  const growth = document.getElementById('growth-container');

  try {
    const [data, scoreSheetData, history] = await Promise.all([
      fetchStudentDashboardData(studentId, { includeScoreSheet: false, activityLimit: 1 }),
      fetchStudentScoreSheetData(studentId, { resultsLimit: ROW_LIMIT }),
      fetchPracticeHistory(studentId, addDaysYMD(getISTDateString(new Date()), -7 * CALENDAR_WEEKS)),
    ]);

    // Without the category names Basics would look as if it was never practised.
    if (history.results.length && !data.categories.length) throw new Error('Categories did not load');
    renderGrowth(growth, {
      ...history,
      categories: data.categories,
      todayIST: data.todayIST,
      sheetCard: scoreSheetData.studentRounds?.length ? document.getElementById('score-sheet-card') : null,
    });

    const fullResults =
      Array.isArray(scoreSheetData.allResults) && scoreSheetData.allResults.length > 0
        ? scoreSheetData.allResults
        : data.results;

    // Score sheet with series selector, 5-round pagination and sticky column
    setupScoreSheetController({
      results: fullResults,
      categories: data.categories,
      roundSeries: scoreSheetData.roundSeries,
      categorySeries: scoreSheetData.categorySeries,
      studentRounds: scoreSheetData.studentRounds,
    });

    renderAttendanceCard(data.attendance, 'attendance-card-container');
    renderResources(scoreSheetData.resources);
  } catch (err) {
    console.error('Failed to load the Progress page:', err);
    if (growth?.querySelector('.loading-state')) {
      growth.innerHTML = '<p class="card gr-card gr-start" role="alert">Your progress could not be loaded. Check your internet and refresh the page.</p>';
    }
  }
}

document.addEventListener('DOMContentLoaded', initProgressPage);
