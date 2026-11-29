/**
 * Trendz Tracker - duel challenges in the notification bell (js/duelNotifications.js)
 *
 * Small on purpose: js/notificationBadge.js loads on every page. Turns my_duels() rows
 * that are waiting on this student into 'duel_turn' notification items linking to the
 * "Your turn" section of the Duels page.
 */

function day(value) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(d);
}

/** Notification items for play-later duels someone sent this student that they have not played. */
export function duelNotificationItems(list) {
  return (Array.isArray(list) ? list : [])
    .filter((d) => d?.id && d.status === 'open' && !d.my_started && d.role === 'opponent')
    .map((d) => {
      const mins = Math.max(1, Math.round((Number(d.seconds) || 60) / 60));
      const until = day(d.expires_at);
      return {
        ref: `duel:${d.id}`,
        kind: 'duel_turn',
        title: `⚔️ ${d.other_name || 'A classmate'} challenged you to a duel`,
        body: `${d.category_name || 'Basics'} · ${mins} min.${until ? ` Play any time before ${until}.` : ''}`,
        link: '/pages/duels.html#your-turn',
        event_date: d.created_at,
        days_left: null,
        created_at: d.created_at,
      };
    });
}
