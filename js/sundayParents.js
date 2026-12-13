/**
 * Trendz Tracker - Sunday parents card (js/sundayParents.js)
 *
 * On Sunday from 4 pm (India time) the student home shows "This week, for parents"
 * with the WhatsApp share in front, in English and Hindi. The child can hide it for
 * the week. Same numbers as the profile card (my_profile). Behind the
 * `parents_sunday` feature switch.
 */
import { buildParentShareText, buildParentSummaryText, whatsappShareUrl } from './profileView.js';

export const SUNDAY_FROM_HOUR = 16;

function istParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { ymd: `${get('year')}-${get('month')}-${get('day')}`, weekday: get('weekday'), hour: Number(get('hour')) % 24 };
}

/** Sunday, 4 pm to midnight, India time. */
export function isParentsTime(date = new Date()) {
  const p = istParts(date);
  return p.weekday === 'Sun' && p.hour >= SUNDAY_FROM_HOUR;
}

export function dismissKey(date = new Date()) {
  return `trendz.parentsCard.${istParts(date).ymd}`;
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function sundayCardHtml(data) {
  const english = buildParentSummaryText(data);
  const share = buildParentShareText(data);
  return `<div class="sp-head">
      <h2 class="sp-title">This week, for parents</h2>
      <button type="button" class="btn btn-ghost btn-sm sp-close" data-sp-close aria-label="Hide until next Sunday">Hide</button>
    </div>
    <p class="sp-note">Sunday is family check-in day. Show this to a parent, or send it to them.</p>
    <pre class="sp-text">${esc(english)}</pre>
    <div class="sp-actions">
      <a class="btn btn-primary" href="${esc(whatsappShareUrl(share))}" target="_blank" rel="noopener">Send to parent on WhatsApp</a>
      <a class="btn btn-ghost btn-sm" href="/pages/profile.html#pf-parent-h">Open on my profile</a>
    </div>
    <p class="sp-hint">The WhatsApp message also has a Hindi version.</p>`;
}

/** Student home: shows the card on Sunday evening unless hidden for this week. */
export async function renderSundayParents(anchor, profile, date = new Date()) {
  if (!anchor || profile?.role !== 'student') return false;
  if (!isParentsTime(date)) return false;
  const key = dismissKey(date);
  try { if (localStorage.getItem(key)) return false; } catch { /* private mode */ }
  const { isFeatureVisible } = await import('./featureFlags.js');
  if (!isFeatureVisible('parents_sunday', profile)) return false;
  const { callXpRpc } = await import('./xpRewards.js');
  const data = await callXpRpc('my_profile', { p_student: null });
  if (!data || !data.profile) return false;
  const card = document.createElement('section');
  card.className = 'card sp-card';
  card.setAttribute('aria-label', 'This week, for parents');
  card.innerHTML = sundayCardHtml(data);
  card.querySelector('[data-sp-close]')?.addEventListener('click', () => {
    try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
    card.remove();
  });
  anchor.insertAdjacentElement('afterend', card);
  return true;
}
