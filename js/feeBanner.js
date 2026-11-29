/**
 * Trendz Tracker - gentle "Fee due" banner on the student home (js/feeBanner.js)
 *
 * Shown only when the owner turns on both the `fees` and `fee_due_banner` switches and
 * the fee is due (or the last claim was rejected). It never blocks practice.
 */

import { isFeatureVisible } from './featureFlags.js';
import { loadMyClaims, loadPublicSettings } from './feesData.js';
import { formatRupees, statusFromClaims } from '../shared/fees.js';
import { esc } from './feesUi.js';

/** Banner markup for a status, or '' when nothing should show. Exported for tests. */
export function feeBannerHtml(st, amount) {
  if (!st || (st.key !== 'due' && st.key !== 'rejected')) return '';
  const msg = st.key === 'rejected'
    ? 'The centre could not confirm your last fee payment. Please check the Fees page.'
    : `Your yearly fee (${formatRupees(amount)}) is due. You can pay by UPI on the Fees page.`;
  return `<div class="alert alert-warning fee-due-banner" role="status"><div>💳 ${esc(msg)} <a href="/pages/fees.html">Open Fees</a></div></div>`;
}

export async function renderFeeDueBanner(anchor, profile) {
  if (!anchor || profile?.role !== 'student') return;
  if (!isFeatureVisible('fees', profile) || !isFeatureVisible('fee_due_banner', profile)) return;
  const [settings, claims] = await Promise.all([loadPublicSettings(), loadMyClaims()]);
  if (!settings?.configured) return;
  const html = feeBannerHtml(statusFromClaims(claims), settings.annual_amount);
  if (!html) return;
  anchor.insertAdjacentHTML('afterend', html);
}
