/**
 * Trendz Tracker - Authentication Module
 * Handles login, session management, ID-to-email mapping, and role checking.
 */

import { AUTH_EMAIL_DOMAIN, isSupabaseConfigured, isDemoAllowedHost, ensurePreviewConfigLoaded } from './config.js';
import { getSupabase, DemoDB, clearStaleSupabaseSession } from './supabaseClient.js';
import { isDemoMode } from './demoDb.js';
import { readProfileCache, writeProfileCache, clearProfileCache, profileCacheAgeMs, PROFILE_RECHECK_AFTER_MS } from './profileCache.js';
import { normalizeProfileRole } from './roles.js';
import { cachedRpc } from './rpcCache.js';
import { clearNotificationsCache } from './notificationBadge.js';
import { clearAllJmcwcLocalRecovery, syncJmcwcRecoveryUserScope } from './jmcwcClient.js';
import { loadMyAccountStatus, loginMessageFor } from './inactivity.js';

let inFlightProfilePromise = null;
let inFlightProfileUserId = null;

async function fetchProfileFromSupabase(supabase, userId) {
  if (inFlightProfilePromise && inFlightProfileUserId === userId) {
    return inFlightProfilePromise;
  }

  inFlightProfileUserId = userId;
  inFlightProfilePromise = (async () => {
    try {
      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('id, student_code, full_name, role, level, active, leaderboard_visible, created_at, centre_id')
        .eq('id', userId)
        .single();

      if (profileErr || !profile) {
        return { profile: null, error: profileErr || new Error('Profile not found') };
      }

      if (profile.role === 'teacher') {
        try {
          const { data: perms } = await supabase
            .from('teacher_permissions')
            .select('*')
            .eq('teacher_id', userId)
            .maybeSingle();

          profile.permissions = perms || {
            can_view_students: true,
            can_mark_attendance: true,
            can_correct_attendance: true,
            can_generate_reports: true,
            can_manage_tasks: true,
            can_manage_tests: true,
            can_publish_announcements: true,
            can_manage_resources: true,
            can_review_scores: true,
            can_request_corrections: true,
            can_schedule_live_classes: false,
          };
        } catch (permErr) {
          console.warn('Teacher permissions fetch error:', permErr);
          profile.permissions = {
            can_view_students: true,
            can_mark_attendance: true,
            can_correct_attendance: true,
            can_generate_reports: true,
            can_manage_tasks: true,
            can_manage_tests: true,
            can_publish_announcements: true,
            can_manage_resources: true,
            can_review_scores: true,
            can_request_corrections: true,
            can_schedule_live_classes: false,
          };
        }
      }

      // People of a suspended or archived centre can't use the app. They are treated
      // like a deactivated account, so every existing sign-out path applies.
      if (profile.centre_id && !['owner', 'director', 'admin'].includes(profile.role)) {
        try {
          const { data: centreStatus, error: statusErr } = await cachedRpc(supabase, 'my_centre_status', undefined, {
            ttlMs: CENTRE_STATUS_TTL_MS,
            scope: userId,
          });
          if (!statusErr && isCentreStatusBlocked(centreStatus)) {
            profile.active = false;
            profile.centre_blocked = true;
          }
        } catch {
          // The database checks staff rights itself; a failed lookup only skips this check.
        }
      }

      // Owners and directors use the admin pages until their own panels exist.
      return { profile: normalizeProfileRole(profile), error: null };
    } finally {
      inFlightProfilePromise = null;
      inFlightProfileUserId = null;
    }
  })();

  return inFlightProfilePromise;
}

/** A centre's status is re-checked at most this often per tab (ms). */
export const CENTRE_STATUS_TTL_MS = 5 * 60 * 1000;

/**
 * True when a centre status means its people may not sign in.
 * @param {unknown} status - from `my_centre_status()`
 */
export function isCentreStatusBlocked(status) {
  return status === 'suspended' || status === 'archived';
}

/**
 * Normalizes a student or admin identifier into a Supabase auth email.
 * E.g., "STU-501" -> "stu-501@trendz.local"
 * If an email was already entered (e.g. "admin@trendz.local"), it is preserved.
 */
export function formatLoginEmail(identifier) {
  const clean = identifier.trim().toLowerCase();
  if (clean.includes('@')) {
    return clean;
  }
  return `${clean}@${AUTH_EMAIL_DOMAIN}`;
}

/**
 * Turns what the person typed into the sign-in email, in live mode.
 * Login IDs changed in migration 58 (BAR_01), but sign-in emails did not, so the
 * database maps an old or new ID to the right email (login_email_for). If that
 * lookup is not there yet or finds nothing, the ID is used as before.
 * @param {object} supabase client (anon is fine)
 * @param {string} identifier what was typed: an ID or an email
 * @returns {Promise<string>}
 */
export async function resolveLoginEmail(supabase, identifier) {
  const fallback = formatLoginEmail(identifier);
  if (identifier.includes('@') || typeof supabase?.rpc !== 'function') return fallback;
  for (const candidate of loginIdCandidates(identifier)) {
    try {
      const { data, error } = await supabase.rpc('login_email_for', { p_login: candidate });
      if (error) break; // missing function or server trouble: sign in with the typed ID
      if (typeof data === 'string' && data.endsWith(`@${AUTH_EMAIL_DOMAIN}`)) {
        return data.toLowerCase();
      }
    } catch {
      break; // Network trouble: sign in with the typed ID as before.
    }
  }
  return fallback;
}

/**
 * The IDs to look up for what a child typed, most exact first. Children type
 * "bar01", "bar 01", "Bar-1" or "bar_t2" for BAR_01 / BAR_T02, so after the ID
 * exactly as typed we also try the tidy form: letters, underscore, optional T,
 * the number padded to two digits.
 * @param {string} identifier
 * @returns {string[]}
 */
export function loginIdCandidates(identifier) {
  const typed = String(identifier || '').trim();
  const out = typed ? [typed] : [];
  const squashed = typed.toUpperCase().replace(/[\s\-.]+/g, '');
  const m = /^([A-Z]{2,8}?)_?(T?)(\d{1,4})$/.exec(squashed);
  if (m) {
    const num = String(Number(m[3])).padStart(2, '0');
    const tidy = `${m[1]}_${m[2]}${num}`;
    if (!out.some((c) => c.toUpperCase() === tidy)) out.push(tidy);
  }
  return out;
}

// Made-up data on localhost or a preview host only. Never use this for a real account.
const DEMO_PASSWORD = 'demo-only';

/**
 * Log in using Student ID and password.
 * @param {string} studentId - e.g. "STU501" or "admin01"
 * @param {string} password
 */
export async function loginWithStudentId(studentId, password) {
  if (!studentId || !password) {
    throw new Error('Please enter both your Student ID and password.');
  }

  const email = formatLoginEmail(studentId);

  await ensurePreviewConfigLoaded();

  // 1. If Supabase is configured, use live auth
  if (isSupabaseConfigured()) {
    const supabase = await getSupabase();
    if (!supabase) {
      throw new Error('Could not connect to Supabase. Check your configuration.');
    }

    // Clear any stale local storage tokens before attempting new authentication
    clearStaleSupabaseSession();
    clearProfileCache();

    // Old IDs (e.g. STUD_04) and new IDs (e.g. BAR_04) both work.
    const signInEmail = await resolveLoginEmail(supabase, studentId);

    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: signInEmail,
      password,
    });

    if (authError) {
      if (authError.message.toLowerCase().includes('invalid login credentials')) {
        throw new Error('That ID or password did not match. IDs look like BAR_01. If you are not sure, ask your teacher.');
      }
      throw new Error(authError.message);
    }

    // Fetch user profile from public.profiles
    const { profile, error: profileError } = await fetchProfileFromSupabase(
      supabase,
      authData.user.id
    );

    if (profileError || !profile) {
      clearProfileCache();
      await supabase.auth.signOut();
      throw new Error('Profile record not found. Please contact your administrator.');
    }

    if (profile.centre_blocked) {
      clearProfileCache();
      await supabase.auth.signOut();
      throw new Error('Your centre is not open on Trendz Tracker right now. Please contact Trendz Abacus.');
    }

    if (!profile.active) {
      // Ask why (paused for no practice vs switched off by staff) while still signed in.
      const status = profile.role === 'student' ? await loadMyAccountStatus(supabase) : null;
      clearProfileCache();
      await supabase.auth.signOut();
      throw new Error(loginMessageFor(status));
    }

    syncJmcwcRecoveryUserScope(profile.id);
    writeProfileCache(profile);
    return { user: authData.user, profile };
  }

  // 2. Demo Mode simulation (Allowed ONLY on localhost or run.app hosts)
  if (!isDemoAllowedHost()) {
    throw new Error('Configuration error - contact the administrator.');
  }

  const cleanId = studentId.trim().toUpperCase();

  // Admin login check in Demo Mode
  if (cleanId === 'ADMIN' || cleanId === 'ADMIN01') {
    if (password === DEMO_PASSWORD) {
      const adminProfile = {
        id: 'admin-demo-uuid',
        student_code: 'ADMIN01',
        full_name: 'Master Teacher (Admin)',
        role: 'admin',
        level: 'Admin',
        active: true,
        created_at: new Date().toISOString()
      };
      DemoDB.setDemoAuth(adminProfile);
      syncJmcwcRecoveryUserScope(adminProfile.id);
      writeProfileCache(adminProfile);
      return { user: { id: adminProfile.id, email }, profile: adminProfile };
    } else {
      throw new Error(`Invalid password for Admin. (Demo password: ${DEMO_PASSWORD})`);
    }
  }

  // Teacher login check in Demo Mode
  if (cleanId === 'TEACHER' || cleanId === 'TCH01') {
    if (password === DEMO_PASSWORD) {
      const teacherProfile = {
        id: 'teacher-demo-uuid',
        student_code: 'TCH01',
        full_name: 'Anita Sharma (Teacher)',
        role: 'teacher',
        level: 'Teacher',
        active: true,
        created_at: new Date().toISOString(),
        permissions: {
          can_view_students: true,
          can_mark_attendance: true,
          can_correct_attendance: true,
          can_generate_reports: true,
          can_manage_tasks: true,
          can_manage_tests: true,
          can_publish_announcements: true,
          can_manage_resources: true,
          can_review_scores: true,
          can_request_corrections: true,
          can_schedule_live_classes: false,
        }
      };
      DemoDB.setDemoAuth(teacherProfile);
      syncJmcwcRecoveryUserScope(teacherProfile.id);
      writeProfileCache(teacherProfile);
      return { user: { id: teacherProfile.id, email }, profile: teacherProfile };
    } else {
      throw new Error(`Invalid password for Teacher. (Demo password: ${DEMO_PASSWORD})`);
    }
  }

  // Student login check in Demo Mode
  const demoStudents = DemoDB.getStudents();
  const matchedStudent = demoStudents.find(
    s => s.student_code.toUpperCase() === cleanId
  );

  if (!matchedStudent) {
    throw new Error(`Student ID "${cleanId}" not found. (In demo mode, try STU501 or ADMIN01)`);
  }

  if (password !== DEMO_PASSWORD) {
    throw new Error(`Invalid password. (Demo password: ${DEMO_PASSWORD})`);
  }

  if (!matchedStudent.active) {
    throw new Error('Your account is deactivated. Please contact your Trendz Abacus teacher.');
  }

  DemoDB.setDemoAuth(matchedStudent);
  syncJmcwcRecoveryUserScope(matchedStudent.id);
  writeProfileCache(matchedStudent);
  return { user: { id: matchedStudent.id, email }, profile: matchedStudent };
}

/**
 * Get current authenticated user profile.
 * Uses the 2-minute sessionStorage profile cache for fast initial rendering when available,
 * and always revalidates in the background against Supabase.
 *
 * @param {{ allowCached?: boolean, onRevalidated?: ((profile: any) => void) | null }} [options]
 */
export async function getCurrentProfile({ allowCached = true, onRevalidated = null } = {}) {
  await ensurePreviewConfigLoaded();
  if (isSupabaseConfigured()) {
    try {
      const supabase = await getSupabase();
      if (!supabase) return null;

      const { data, error } = await supabase.auth.getSession();
      if (error) {
        console.warn('Session check encountered an error:', error.message);
        if (
          error.message?.includes('Refresh Token') ||
          error.message?.includes('refresh_token') ||
          error.status === 400
        ) {
          clearProfileCache();
          clearStaleSupabaseSession();
          await supabase.auth.signOut().catch(() => {});
        }
        return null;
      }

      const session = data?.session;
      if (!session?.user) {
        clearProfileCache();
        return null;
      }

      const userId = session.user.id;

      // Fast path: return valid 2-minute cached profile immediately and revalidate in background
      if (allowCached) {
        const cached = readProfileCache(userId);
        // Checked in the last minute: skip the re-check (each one is a logged API request).
        // The database still checks every read and write, and the cache expires in 2 minutes.
        if (cached && cached.active !== false && profileCacheAgeMs() < PROFILE_RECHECK_AFTER_MS) {
          return cached;
        }
        if (cached && cached.active !== false) {
          fetchProfileFromSupabase(supabase, userId)
            .then(async ({ profile: freshProfile, error: profileErr }) => {
              if (freshProfile && freshProfile.active === false) {
                clearProfileCache();
                clearStaleSupabaseSession();
                await supabase.auth.signOut().catch(() => {});
                if (typeof window !== 'undefined') {
                  window.location.replace('/index.html');
                }
                return;
              }
              if (profileErr?.code === 'PGRST116') {
                // Profile row permanently deleted from database
                clearProfileCache();
                clearStaleSupabaseSession();
                await supabase.auth.signOut().catch(() => {});
                if (typeof window !== 'undefined') {
                  window.location.replace('/index.html');
                }
                return;
              }
              if (profileErr || !freshProfile) {
                // Transient network, timeout, or proxy failure during revalidation:
                // Retain existing cached profile; do NOT sign out or redirect to /index.html
                console.warn('Background profile revalidation encountered temporary error:', profileErr?.message);
                return;
              }
              writeProfileCache(freshProfile);
              if (typeof onRevalidated === 'function') {
                onRevalidated(freshProfile);
              }
            })
            .catch(() => {
              // Ignore transient network errors during background revalidation
            });

          return cached;
        }
      }

      const { profile, error: profileErr } = await fetchProfileFromSupabase(supabase, userId);

      if (profileErr || !profile) {
        console.warn('Profile retrieval error:', profileErr?.message);
        const fallbackCached = readProfileCache(userId);
        if (fallbackCached && fallbackCached.active !== false) {
          return fallbackCached;
        }
        if (profileErr?.code === 'PGRST116') {
          clearProfileCache();
          clearStaleSupabaseSession();
          await supabase.auth.signOut().catch(() => {});
        }
        return null;
      }

      if (profile.active === false) {
        clearProfileCache();
        clearStaleSupabaseSession();
        await supabase.auth.signOut().catch(() => {});
        return null;
      }

      syncJmcwcRecoveryUserScope(profile.id);
      writeProfileCache(profile);
      return profile;
    } catch (err) {
      console.warn('Error reading current profile:', err);
      if (err?.message?.includes('Refresh Token') || err?.name === 'AuthApiError') {
        clearProfileCache();
        clearStaleSupabaseSession();
      }
      return null;
    }
  }

  if (!isDemoAllowedHost()) {
    return null;
  }

  const demoProfile = normalizeProfileRole(DemoDB.getDemoAuth());
  if (demoProfile) {
    syncJmcwcRecoveryUserScope(demoProfile.id);
    writeProfileCache(demoProfile);
  }
  return demoProfile;
}

let isLoggingOut = false;

/**
 * Sign out the current user
 */
export async function logoutUser() {
  if (isLoggingOut) return;
  isLoggingOut = true;

  clearProfileCache();
  clearNotificationsCache();
  clearAllJmcwcLocalRecovery();

  try {
    await ensurePreviewConfigLoaded();
    if (isSupabaseConfigured()) {
      const supabase = await getSupabase();
      if (supabase) {
        // Clear local session immediately, then best-effort revoke on server with a short timeout
        await Promise.race([
          supabase.auth.signOut(),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]).catch((err) => {
          console.warn('Sign out warning:', err);
        });
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('Sign out error:', err);
  } finally {
    clearProfileCache();
    clearNotificationsCache();
    clearAllJmcwcLocalRecovery();
    clearStaleSupabaseSession();
    try {
      if (DemoDB && typeof DemoDB.setDemoAuth === 'function') {
        DemoDB.setDemoAuth(null);
      }
    } catch {
      // ignore in production stub
    }
    isLoggingOut = false;
    window.location.replace('/index.html');
  }
}

/**
 * Strict validator for post-login returnTo parameter.
 * Restricts return destinations exclusively to same-origin /pages/live-room.html
 * with a valid, well-formed UUID classId query parameter.
 * Rejects external origins, protocol-relative paths, arbitrary internal paths,
 * traversal attempts, and malformed identifiers.
 *
 * @param {unknown} rawUrl
 * @returns {string|null} Validated relative URL (/pages/live-room.html?classId=...) or null
 */
export function sanitizeLiveRoomReturnTo(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  // Must start with exactly one leading slash; reject protocol-relative (//) and backslash (\)
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }

  try {
    const dummyOrigin = 'https://trendz-internal.local';
    const parsed = new URL(trimmed, dummyOrigin);

    // Origin must remain strictly identical to dummy origin (no host escapes)
    if (parsed.origin !== dummyOrigin) return null;

    // Strict path matching: only /pages/live-room.html is allowed
    if (parsed.pathname !== '/pages/live-room.html') return null;

    // Must include a valid classId
    const classId = parsed.searchParams.get('classId');
    if (!classId) return null;

    // Validate classId is a standard UUID v4 format
    const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    if (!uuidRegex.test(classId)) return null;

    // Return the safe, canonical relative URL with verified classId
    return `/pages/live-room.html?classId=${classId}`;
  } catch (_) {
    return null;
  }
}

/**
 * Redirect user to their corresponding home page based on role
 */
export function redirectByRole(profile) {
  if (!profile) {
    window.location.href = '/index.html';
    return;
  }
  if (profile.role === 'admin') {
    window.location.href = '/pages/admin.html';
  } else if (profile.role === 'teacher') {
    window.location.href = '/pages/teacher.html';
  } else if (profile.role === 'centre_head' || profile.role === 'vice_centre_head') {
    window.location.href = '/pages/centre.html';
  } else {
    window.location.href = '/pages/student.html';
  }
}
