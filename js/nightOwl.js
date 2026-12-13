/**
 * Trendz Tracker - night-owl mode (js/nightOwl.js)
 *
 * Practice peaks at 9 pm and some children practise at 1-3 am. From 10 pm to 5 am
 * (India time) the student home turns calm: one short wind-down round is offered,
 * duels and competitive cards are hidden, and the streak still counts. Nothing is
 * blocked (a hard block would punish children who only get a phone late).
 * Behind the `night_owl` feature switch.
 */

export const NIGHT_FROM_HOUR = 22;
export const NIGHT_TO_HOUR = 5;
export const WIND_DOWN_HREF = '/pages/basics.html';

/** Hour 0-23 in India time. */
export function istHour(date = new Date()) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(date);
  return Number(h) % 24;
}

export function isNightOwlTime(date = new Date()) {
  const h = istHour(date);
  return h >= NIGHT_FROM_HOUR || h < NIGHT_TO_HOUR;
}

export function nightOwlText(date = new Date()) {
  const h = istHour(date);
  if (h >= 0 && h < NIGHT_TO_HOUR) {
    return 'It is very late. If you practise, keep it to one short round, then sleep. Your streak still counts.';
  }
  return 'Late practice? One short wind-down round is plenty. Your streak still counts.';
}

export function nightOwlHtml(date = new Date()) {
  return `<span class="no-ic" aria-hidden="true">☾</span>
    <span class="no-text"><b>Night-owl mode</b><span>${nightOwlText(date)}</span></span>
    <a class="btn btn-secondary btn-sm" href="${WIND_DOWN_HREF}">One short round</a>`;
}

/** Student home: calm banner and fewer competitive cards late at night. */
export async function applyNightOwl(anchor, profile, date = new Date()) {
  if (!anchor || profile?.role !== 'student') return false;
  if (!isNightOwlTime(date)) return false;
  const { isFeatureVisible } = await import('./featureFlags.js');
  if (!isFeatureVisible('night_owl', profile)) return false;
  document.body.classList.add('night-owl');
  const div = document.createElement('div');
  div.className = 'night-owl-banner';
  div.setAttribute('role', 'status');
  div.innerHTML = nightOwlHtml(date);
  anchor.insertAdjacentElement('afterend', div);
  return true;
}
