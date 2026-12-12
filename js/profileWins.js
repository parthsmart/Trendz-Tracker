/**
 * Trendz Tracker - "My wins" on the profile (js/profileWins.js)
 *
 * A strip of the student's latest wins (badges, level-ups, Star of the Month...) as
 * animated medal tiles. The student can share any of them as a branded picture, and big
 * wins open a certificate. Staff see the same strip with certificate links only.
 * Also adds a small "Share" button to every earned badge on the badge wall.
 * Behind the achievement_sharing feature switch (migration 62).
 */

import { loadShareInfo, openShareDialog, ensureShareStyles } from './shareDialog.js';
import { formatDay, isCertificateMoment, shareCardModel } from './shareCard.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export function certificateHrefFor(moment, studentId = null) {
  const q = new URLSearchParams({ m: String(moment?.id || '') });
  if (studentId) q.set('student', String(studentId));
  return `/pages/certificate.html?${q.toString()}`;
}

/** Latest wins first; at most `limit`. */
export function recentWins(info, limit = 8) {
  const list = Array.isArray(info?.moments) ? info.moments.slice() : [];
  list.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return list.slice(0, limit);
}

function winHtml(m, i, { own, studentId }) {
  const big = isCertificateMoment(m);
  const cheers = Number(m.cheers) || 0;
  return `<article class="sh-win ${big ? 'is-big' : ''}" style="--i:${i}">
    ${cheers ? `<span class="sh-cheer" title="Cheers from your teachers">👏 ${cheers}</span>` : ''}
    <span class="sh-win-ic" aria-hidden="true">${esc(m.icon)}</span>
    <b>${esc(m.title)}</b><small>${esc(formatDay(m.at))}</small>
    <div class="sh-win-btns">
      ${own ? `<button type="button" data-win="${esc(m.id)}">📲 Share</button>` : ''}
      ${big ? `<a href="${esc(certificateHrefFor(m, studentId))}">🎓 Certificate</a>` : ''}
    </div>
  </article>`;
}

export async function mountProfileWins({ host, studentId = null, canShare = false } = {}) {
  if (!host || !canShare) return;
  ensureShareStyles();
  const info = await loadShareInfo(studentId);
  if (!info) { host.innerHTML = ''; return; }
  const own = Boolean(info.own);
  const wins = recentWins(info);
  host.innerHTML = `<section class="card pf-card" data-feature="achievement_sharing" aria-labelledby="pf-wins-h">
    <div class="ac-card-h"><h2 id="pf-wins-h">🎉 ${own ? 'My wins' : 'Wins'}</h2><span class="ac-sub">${own ? 'Share them with family and friends' : 'Certificates to print'}</span></div>
    ${wins.length
      ? `<div class="sh-wins">${wins.map((m, i) => winHtml(m, i, { own, studentId })).join('')}</div>`
      : '<p class="pf-dim">Practise to earn your first badge — it will appear here, ready to share.</p>'}
  </section>`;
  const open = (m) => openShareDialog({
    model: shareCardModel(info, m),
    certificateHref: isCertificateMoment(m) ? certificateHrefFor(m, studentId) : '',
  });
  host.querySelectorAll('[data-win]').forEach((btn) => btn.addEventListener('click', () => {
    const m = info.moments.find((x) => x.id === btn.dataset.win);
    if (m) open(m);
  }));

  // Share buttons on the badge wall (own profile only).
  if (!own) return;
  document.querySelectorAll('#pf-badges .pf-badge.is-earned[data-badge]').forEach((li) => {
    if (li.querySelector('.sh-mini')) return;
    const m = info.moments.find((x) => x.id === `badge:${li.dataset.badge}`)
      || (li.dataset.badge === 'star_month' && info.moments.find((x) => x.kind === 'award' && x.key === 'month'))
      || (li.dataset.badge === 'week_champion' && info.moments.find((x) => x.kind === 'award' && x.key === 'week'));
    if (!m) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sh-mini';
    btn.textContent = '📲 Share';
    btn.addEventListener('click', () => open(m));
    li.appendChild(btn);
  });
}
