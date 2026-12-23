/**
 * Trendz Tracker - anonymous visit counts (js/usage.js)
 *
 * Tells our own server that a page was opened: the page, student / staff / visitor, and
 * phone or computer. Never a name, code, id, score or full address. The server
 * (api/_usage.js) passes the count on, so the browser never contacts PostHog.
 *
 * `visit` is a random number for this tab only. It is gone when the tab closes and is
 * not linked to the person who signed in.
 *
 * Off unless the site was built with POSTHOG_PROJECT_TOKEN set (vite.config.ts), and
 * for browsers that ask not to be tracked.
 */

import { countedPage } from '../shared/sitePages.js';

const VISIT_KEY = 'trendz_visit';
const ENABLED = Boolean(
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_USAGE_COUNTS === '1',
);
let counted = false;

function visitId() {
  let id = '';
  try {
    id = sessionStorage.getItem(VISIT_KEY) || '';
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem(VISIT_KEY, id);
    }
  } catch {
    // storage or crypto unavailable: not counted
  }
  return id;
}

/** Student, staff or visitor. Exported for tests. */
export function visitGroup(profile) {
  if (!profile) return 'visitor';
  return profile.role === 'student' ? 'student' : 'staff';
}

/** What is sent for one page, or null when the page is not counted. Exported for tests. */
export function usagePayload({ pathname, profile = null, narrow = false, visit = '' }) {
  const page = countedPage(pathname);
  if (!page || !visit) return null;
  return { page, who: visitGroup(profile), device: narrow ? 'phone' : 'computer', visit };
}

/** Counts this page once, after it has finished loading. Never throws or delays the page. */
export function countPageView(profile = null) {
  if (!ENABLED || counted || typeof window === 'undefined') return;
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  counted = true;
  const send = () => {
    try {
      const body = usagePayload({
        pathname: window.location.pathname,
        profile,
        narrow: window.matchMedia('(max-width: 767px)').matches,
        visit: visitId(),
      });
      if (body) navigator.sendBeacon?.('/api/usage', new Blob([JSON.stringify(body)], { type: 'application/json' }));
    } catch {
      // a missed count must never affect the page
    }
  };
  const later = () => window.setTimeout(send, 1500);
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}
