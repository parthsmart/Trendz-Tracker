/**
 * Trendz Tracker - pure helpers for the staff "Achievements" card (js/achievementAlertsView.js).
 * No DOM, no network. Tested by tests/achievementSharing.test.js.
 */

export function alertTimeLabel(at, now = new Date()) {
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.floor((now.getTime() - t) / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

export function alertsSummaryText(data) {
  const items = Array.isArray(data?.items) ? data.items : [];
  if (!items.length) return 'No new achievements in the last 30 days.';
  const unread = Number(data?.unread) || 0;
  return unread ? `${unread} new` : 'All seen';
}

export function alertRowModel(item, now = new Date()) {
  const name = String(item?.name || item?.code || 'A student').trim();
  return {
    id: item?.id,
    icon: item?.icon || '🏅',
    headline: `${name} earned ${item?.title || 'an achievement'}`,
    detail: String(item?.detail || ''),
    when: alertTimeLabel(item?.at, now),
    big: Boolean(item?.big),
    isNew: !item?.seen,
    cheered: Boolean(item?.cheered),
    profileHref: item?.student_id ? `/pages/profile.html?student=${encodeURIComponent(item.student_id)}` : '',
  };
}
