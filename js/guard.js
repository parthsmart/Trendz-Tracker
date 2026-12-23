/**
 * Trendz Tracker - Route Guard & Header Setup
 * Protects pages from unauthorized access and syncs user header info.
 */

import { getCurrentProfile, logoutUser, redirectByRole } from './auth.js';
import { isSupabaseConfigured, isDemoAllowedHost } from './config.js';
import { isDemoMode } from './demoDb.js';
import { openModal } from './modal.js';
import { showToast } from './toast.js';
import { initStudentNotificationBell } from './notificationBadge.js';
import { setupHeaderNavigation, isFullScreenStageActive } from './headerNav.js';
import { initMotion } from './motion.js';
import { initPrefs, syncPrefsForProfile } from './prefs.js';
import { initFeedback } from './feedback.js';
import { formatShortFirstName } from './navConfig.js';
import { readProfileCache } from './profileCache.js';
import { forgetBoardsAfterScoring } from './rpcCache.js';
import { markPerf, reportPagePerf } from './perf.js';
import { applyFeatureSwitches, loadFeatureFlags } from './featureFlags.js';
import { setBandViewer } from './friendlyBands.js';
import { countPageView } from './usage.js';

/**
 * Enforces production configuration lock:
 * If Supabase is unconfigured on a production hostname, renders a full-page
 * configuration error and stops all execution.
 */
export function checkProductionConfigLock() {
  if (!isSupabaseConfigured() && !isDemoAllowedHost()) {
    document.body.innerHTML = `
      <main style="min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #f8fafc; font-family: system-ui, -apple-system, sans-serif; padding: 24px;">
        <div style="max-width: 480px; width: 100%; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); text-align: center;">
          <div style="font-size: 48px; margin-bottom: 16px;">⚠️</div>
          <h1 style="font-size: 20px; font-weight: 700; color: #0f172a; margin-bottom: 8px;">Configuration error</h1>
          <p style="font-size: 15px; color: #475569; line-height: 1.5; margin: 0;">Please contact the administrator.</p>
        </div>
      </main>
    `;
    return true;
  }
  return false;
}

/**
 * Route guard for protected pages (Student, Teacher, & Admin).
 * @param {Array<'student' | 'teacher' | 'admin'>} allowedRoles
 */
export async function requireAuth(allowedRoles = ['student', 'teacher', 'admin']) {
  markPerf('tt:guard-start');
  initMotion({ isQuiet: isFullScreenStageActive });
  initPrefs();
  initFeedback();
  forgetBoardsAfterScoring();
  if (checkProductionConfigLock()) {
    return null;
  }

  // Synchronously pre-render student navigation ONLY when a cached student profile is present.
  // Privileged admin/teacher navigation is NEVER inferred or pre-rendered from unverified cache, page URLs, or allowedRoles.
  const earlyCachedProfile = readProfileCache();
  if (earlyCachedProfile && earlyCachedProfile.role === 'student' && allowedRoles.includes('student')) {
    setupHeaderNavigation(earlyCachedProfile);
    setupHeaderUserUI(earlyCachedProfile);
  } else {
    setupHeaderNavigation(null);
  }

  // Fresh authorization is strictly required for privileged (admin/teacher) access.
  // Cached profiles are NEVER trusted to authorize admin or teacher-only routes or controls.
  const requiresPrivilegedOnly =
    (allowedRoles.includes('admin') || allowedRoles.includes('teacher')) &&
    !allowedRoles.includes('student');
  const allowCached = !requiresPrivilegedOnly && earlyCachedProfile?.role === 'student';

  // Fetch the owner's feature switches while the profile loads.
  loadFeatureFlags();

  const profile = await getCurrentProfile({
    allowCached,
    onRevalidated: (freshProfile) => {
      if (!freshProfile) {
        // Transient network error or offline state during revalidation: keep current view
        return;
      }
      if (!allowedRoles.includes(freshProfile.role)) {
        if (freshProfile.role === 'admin') {
          window.location.replace('/pages/admin.html');
        } else if (freshProfile.role === 'teacher') {
          window.location.replace('/pages/teacher.html');
        } else if (freshProfile.role === 'student') {
          window.location.replace('/pages/student.html');
        } else if (freshProfile.role === 'centre_head' || freshProfile.role === 'vice_centre_head') {
          window.location.replace('/pages/centre.html');
        } else {
          window.location.replace('/index.html');
        }
        return;
      }
      setupHeaderNavigation(freshProfile);
      setupHeaderUserUI(freshProfile);
    },
  });

  if (!profile) {
    // Save attempted URL or redirect to login
    window.location.replace('/index.html');
    return null;
  }

  if (!allowedRoles.includes(profile.role)) {
    // If admin attempts to view student-only or teacher-only page:
    if (profile.role === 'admin') {
      window.location.replace('/pages/admin.html');
      return null;
    }
    // If teacher attempts to view admin or student-only page:
    if (profile.role === 'teacher') {
      window.location.replace('/pages/teacher.html');
      return null;
    }
    // If student attempts to view teacher/admin page:
    if (profile.role === 'student') {
      window.location.replace('/pages/student.html');
      return null;
    }
    // Centre heads and vice heads have their own panel.
    if (profile.role === 'centre_head' || profile.role === 'vice_centre_head') {
      window.location.replace('/pages/centre.html');
      return null;
    }
    window.location.replace('/index.html');
    return null;
  }

  // Owner feature switches: hide switched-off blocks and links, and show "Coming soon"
  // instead of a page whose feature is hidden for this person.
  const pageAllowed = await applyFeatureSwitches(profile);
  // Friendly leaderboard bands (KA levels) need to know who is looking.
  setBandViewer(profile);

  // Mount Phase 14e header & mobile three-dot menu and populate user details
  setupHeaderNavigation(profile);
  setupHeaderUserUI(profile);
  if (!pageAllowed) return null;
  renderConfigBanner();
  // Sound, theme and other comfort settings follow the person across devices.
  syncPrefsForProfile(profile);
  if (profile.role === 'student') {
    initStudentNotificationBell(profile);
    // Online for live duels on every page, and personal challenges pop up anywhere.
    if (typeof window !== 'undefined') {
      import('./duelPresence.js').then((m) => m.startDuelPresence(profile)).catch(() => {});
    }
  }

  countPageView(profile);
  markPerf('tt:guard-ready');
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      window.setTimeout(() => reportPagePerf(), 0);
    });
  }

  return profile;
}

/**
 * Route guard for public pages (Login page).
 * If user is already authenticated, redirects them straight to their dashboard.
 */
export async function requireNoAuth() {
  markPerf('tt:guard-start');
  initMotion();
  if (checkProductionConfigLock()) {
    return;
  }

  const profile = await getCurrentProfile({ allowCached: true });
  markPerf('tt:guard-ready');
  if (profile) {
    redirectByRole(profile);
  } else {
    renderConfigBanner();
    countPageView();
    reportPagePerf('/index.html');
  }
}

/**
 * Injects user details and sign out handler into top navigation bar.
 */
function setupHeaderUserUI(profile) {
  const userNameEl = document.getElementById('header-user-name');
  const userRoleEl = document.getElementById('header-user-role');
  const userCodeEl = document.getElementById('header-user-code');
  const logoutBtn = document.getElementById('btn-header-logout');

  const roleLabel =
    profile.role === 'admin'
      ? 'Admin'
      : profile.role === 'teacher'
      ? 'Teacher'
      : 'Student';

  if (userNameEl) {
    userNameEl.textContent = profile.full_name;
    userNameEl.setAttribute(
      'data-short-name',
      formatShortFirstName(profile.full_name, roleLabel)
    );
    userNameEl.title = profile.full_name || '';
  }
  if (userRoleEl) userRoleEl.textContent = roleLabel;
  if (userCodeEl) userCodeEl.textContent = profile.student_code || roleLabel;

  if (logoutBtn && !logoutBtn.dataset.logoutWired) {
    logoutBtn.dataset.logoutWired = 'true';
    logoutBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      await logoutUser();
      showToast('info', 'Logged out successfully');
    });
  }
}

/**
 * Renders an informative, friendly status banner if Supabase is in Demo Mode.
 * Only renders where demo mode is permitted (localhost or run.app).
 */
function renderConfigBanner() {
  const container = document.getElementById('config-banner-placeholder');
  if (!container) return;

  if (isDemoMode()) {
    container.innerHTML = `
      <div class="banner banner-warning" style="margin-bottom: var(--space-4); border: 2px dashed var(--color-warning);">
        <div>
          <strong>⚠️ DEMO MODE — data is fake:</strong> Running in local preview mode. Real Supabase keys are not set.
        </div>
        <button id="btn-show-sql-guide" class="btn btn-outline btn-sm" style="background:#fff;">
          Setup Guide & SQL
        </button>
      </div>
    `;

    const guideBtn = document.getElementById('btn-show-sql-guide');
    if (guideBtn) {
      guideBtn.addEventListener('click', () => {
        openModal('guide-modal');
      });
    }
  } else {
    container.innerHTML = '';
  }
}
