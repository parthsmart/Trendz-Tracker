/**
 * Pages that may be counted in visit totals, with a readable name
 * (shared by the browser counter and the API).
 * A page that is not listed here is never counted.
 */
export const SITE_PAGES = Object.freeze({
  '/landing.html': 'Home page',
  '/about.html': 'About',
  '/achievements.html': 'Achievements',
  '/franchise.html': 'Franchise',
  '/index.html': 'Sign in',
  '/pages/student.html': 'Student home',
  '/pages/practice.html': 'Practice menu',
  '/pages/basics.html': 'Basics',
  '/pages/basics-practice.html': 'Basics round',
  '/pages/flash.html': 'Flash Anzan',
  '/pages/elements.html': 'Elements',
  '/pages/element-drill.html': 'Elements round',
  '/pages/memoriad.html': 'Memoriad',
  '/pages/memoriad-play.html': 'Memoriad round',
  '/pages/oral-rounds.html': 'Calling rounds',
  '/pages/simple.html': 'Simple practice',
  '/pages/national.html': 'National Competition practice',
  '/pages/rush.html': 'Rush',
  '/pages/abacus.html': 'Abacus',
  '/pages/skills.html': 'Weak spots',
  '/pages/round-scores.html': 'Jr.MCWC',
  '/pages/weekly-test.html': 'Weekly test',
  '/pages/leaderboard.html': 'Leaderboard',
  '/pages/progress.html': 'Student progress',
  '/pages/monthly-report.html': 'Monthly report',
  '/pages/live-duel.html': 'Live duels',
  '/pages/duels.html': 'Challenge duels',
  '/pages/arena.html': 'Arena',
  '/pages/store.html': 'Store',
  '/pages/friends.html': 'Friends',
  '/pages/journey.html': 'Journey',
  '/pages/profile.html': 'Profile',
  '/pages/my-live-classes.html': 'Live classes',
  '/pages/resources.html': 'Lectures and resources',
  '/pages/notifications.html': 'Notifications',
  '/pages/admin.html': 'Owner home',
  '/pages/centre.html': 'Centre home',
  '/pages/teacher.html': 'Teacher home',
  '/pages/students.html': 'Students list',
  '/pages/student-detail.html': 'Student details',
  '/pages/attendance.html': 'Attendance',
  '/pages/review.html': 'Review',
  '/pages/weekly-tests.html': 'Weekly tests (staff)',
});

/** Path without query or hash, in the form used above ('' when it is not a counted page). */
export function countedPage(pathname) {
  let p = String(pathname || '').split('?')[0].split('#')[0];
  if (/^\/(pages\/)?[a-z-]+$/.test(p)) p += '.html'; // clean URLs (/pages/store)
  return Object.hasOwn(SITE_PAGES, p) ? p : '';
}

export const VISIT_GROUPS = Object.freeze(['student', 'staff', 'visitor']);
export const VISIT_DEVICES = Object.freeze(['phone', 'computer']);
