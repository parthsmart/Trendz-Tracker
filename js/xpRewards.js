/**
 * Trendz Tracker - XP, personal bests and the end-of-round card (js/xpRewards.js)
 *
 * XP, tiers, personal bests, ranks and streaks are never computed in JS: they come from the
 * database (student_xp_events, filled by triggers when a trusted round is saved) through
 * the RPCs `xp_round_summary_for(p_source_id)` and `my_xp_summary(p_student)`.
 * This file only formats what those return.
 */

import { getSupabase, DemoDB } from './supabaseClient.js';
import { clearBoardCache } from './rpcCache.js';
import { celebrate, celebrateOnce, countUpWithin } from './motion.js';
import { cue } from './feedback.js';
import { bandViewer, shouldUseBands, toFriendlyBand, bandText } from './friendlyBands.js';

const STYLE_ID = 'xp-rewards-style';
const CARD_CLASS = 'xp-round-card';

/** Escapes text for HTML. */
export function escapeXpHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 12345 -> "12,345". */
export function formatXp(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-IN');
}

const TIER_ICONS = {
  Bronze: '🥉',
  Silver: '🥈',
  Gold: '🥇',
  Platinum: '💠',
  Diamond: '💎',
  Elite: '👑',
  Master: '👑', // old name of Elite, kept for saved season results
  Legend: '🌟',
};

/** "Master level" / "Level 2" / "your level": a class level, never confused with a tier. */
export function levelName(level) {
  const l = String(level ?? '').trim();
  if (!l) return 'your level';
  return /\blevel\b/i.test(l) ? l : `${l} level`;
}

export function tierIcon(name) {
  return TIER_ICONS[name] || '⭐';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

/**
 * Season XP (this calendar month, IST) decides the tier. Older servers only sent
 * total_xp, so fall back to it.
 */
export function seasonXp(summary) {
  const s = summary || {};
  return Math.max(0, Number(s.season_xp ?? s.total_xp) || 0);
}

/** Lifetime XP: never resets, shown as the career number. */
export function careerXp(summary) {
  const s = summary || {};
  return Math.max(0, Number(s.lifetime_xp ?? s.total_xp) || 0);
}

/** '2026-11-01' -> 'November 2026' (or just 'November' with short). '' when unknown. */
export function seasonName(isoDate, { short = false } = {}) {
  const m = /^(\d{4})-(\d{2})/.exec(String(isoDate || ''));
  if (!m) return '';
  const name = MONTHS[Number(m[2]) - 1];
  if (!name) return '';
  return short ? name : `${name} ${m[1]}`;
}

/** '📅 November season · 4 days left' style text, or '' without season data. */
export function seasonLine(summary) {
  const season = summary?.season;
  const name = seasonName(season?.from, { short: true });
  if (!name) return '';
  const left = Number(season?.days_left);
  let when = '';
  if (Number.isFinite(left) && left > 0) when = left === 1 ? ' · last day!' : ` · ${left} days left`;
  return `📅 ${name} season${when}`;
}

/**
 * Progress through the current tier, from the RPC's tier object.
 * Returns { name, icon, pct, toNext, nextName } (pct 100 at the top tier).
 */
export function tierProgress(totalXp, tier) {
  const t = tier || {};
  const total = Math.max(0, Number(totalXp) || 0);
  const floor = Number(t.floor) || 0;
  const next = t.next_floor == null ? null : Number(t.next_floor);
  if (next == null || next <= floor) {
    return { name: t.name || 'Bronze', icon: tierIcon(t.name), pct: 100, toNext: 0, nextName: null };
  }
  const pct = Math.max(0, Math.min(100, Math.floor(((total - floor) / (next - floor)) * 100)));
  return { name: t.name || 'Bronze', icon: tierIcon(t.name), pct, toNext: Math.max(0, next - total), nextName: t.next_name || null };
}

/** Rounds 21-40 of the day earn half XP, after that a quarter. Returns the note or ''. */
export function dailyFactorNote(factor) {
  const f = Number(factor);
  if (!Number.isFinite(f) || f >= 1) return '';
  if (f >= 0.5) return 'Half XP: you have played 20+ rounds today. Great effort! Full XP comes back tomorrow.';
  return 'Quarter XP: you have played 40+ rounds today. Rest up, full XP comes back tomorrow.';
}

/** Streak line for the card. */
export function streakLine(streak) {
  const s = streak || {};
  const current = Number(s.current) || 0;
  const shields = Number(s.shields) || 0;
  if (current <= 0) return 'Start a streak: practise again tomorrow.';
  const base = `🔥 ${current}-day streak`;
  const shieldText = shields > 0 ? ` · 🛡️ ${shields} streak shield${shields === 1 ? '' : 's'}` : '';
  return `${base}${shieldText}`;
}

/**
 * "🚀 Top 25%" when `viewer` (default: the signed-in student) gets friendly bands for a
 * position at `level` (KA-1 to KA-3), otherwise null and callers show the exact rank.
 */
export function friendlyPlaceText(rank, of, level, viewer = bandViewer()) {
  if (!Number(rank) || !shouldUseBands(viewer, { level: level || viewer?.level || null })) return null;
  return bandText(toFriendlyBand(rank, of));
}

/** "18 XP behind Riya S." / "You lead your level this week" / '' when unranked. */
export function rankLine(weekRank, viewer = bandViewer()) {
  const r = weekRank || {};
  if (!r.rank) return '';
  const band = friendlyPlaceText(r.rank, r.of, r.level, viewer);
  if (band) {
    const where = `${band} in ${levelName(r.level)} this week`;
    if (Number(r.rank) === 1) return `${where}. You are on top!`;
    return r.above_name ? `${where} · ${formatXp(r.gap)} XP behind ${r.above_name}` : `${where}. Keep going!`;
  }
  const of = Number(r.of) > 0 ? ` of ${formatXp(r.of)}` : '';
  const pos = `#${r.rank}${of} in ${levelName(r.level)} this week`;
  if (r.rank === 1 || !r.above_name) return `🏆 ${pos}. You are on top!`;
  return `🏆 ${pos} · ${formatXp(r.gap)} XP behind ${r.above_name}`;
}

/**
 * Builds the end-of-round card HTML from `xp_round_summary_for`.
 * Returns '' when the round earned nothing (not saved, nothing answered, awaiting verification).
 */
export function buildRoundCardHtml(summary) {
  if (!summary || !summary.round) return '';
  const r = summary.round;
  const xp = Number(r.xp) || 0;
  const bonus = Number(r.bonus_xp) || 0;
  const tp = tierProgress(seasonXp(summary), summary.tier);

  let bestHtml = '';
  if (r.personal_best) {
    bestHtml = `<div class="xp-pb">🎉 New personal best: <strong>${escapeXpHtml(r.score)}</strong>`
      + (r.prev_best ? ` <span class="xp-dim">(was ${escapeXpHtml(r.prev_best)})</span>` : '')
      + ` <span class="xp-chip">+${bonus} XP bonus</span></div>`;
  } else if (r.first_best) {
    bestHtml = `<div class="xp-pb">⭐ First score for this practice: <strong>${escapeXpHtml(r.score)}</strong>. Beat it next time for +25 XP.</div>`;
  } else if (r.last_time) {
    bestHtml = `<div class="xp-dim">Last time: ${escapeXpHtml(r.last_time)} · This time: ${escapeXpHtml(r.score)}</div>`;
  }

  const note = dailyFactorNote(r.daily_factor);
  const rank = rankLine(summary.week_rank);
  const newBadges = Array.isArray(summary.new_badges) ? summary.new_badges : [];
  const badgesHtml = newBadges.length
    ? `<div class="xp-badges">${newBadges
        .map((b) => `<span class="xp-badge" title="${escapeXpHtml(b?.description)}">${escapeXpHtml(b?.icon)} <b>${escapeXpHtml(b?.name)}</b></span>`)
        .join('')}<a class="xp-badges-link" href="/pages/profile.html">Badge unlocked! See all ›</a>`
      + `<button type="button" class="xp-share" data-feature="achievement_sharing" data-xp-share="${escapeXpHtml(newBadges[0]?.name)}">📲 Share</button></div>`
    : '';
  const nextText = tp.nextName
    ? `${formatXp(tp.toNext)} XP to ${tierIcon(tp.nextName)} ${escapeXpHtml(tp.nextName)}`
    : 'Top tier reached';

  return `
    <div class="xp-head">
      <div class="xp-gain">+${formatXp(xp)} XP</div>
      <div class="xp-head-side">
        <div class="xp-tier">${tp.icon} ${escapeXpHtml(tp.name)} · ${formatXp(seasonXp(summary))} season XP</div>
        <div class="xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${tp.pct}" aria-label="Progress to next tier"><span style="width:${tp.pct}%"></span></div>
        <div class="xp-dim">${nextText}</div>
      </div>
    </div>
    ${bestHtml}
    ${badgesHtml}
    <div class="xp-meta">
      <span>${escapeXpHtml(streakLine(summary.streak))}</span>
      <span>📅 ${formatXp(summary.week_xp)} XP this week</span>
    </div>
    ${rank ? `<div class="xp-meta"><span>${escapeXpHtml(rank)}</span></div>` : ''}
    ${note ? `<div class="xp-note">${escapeXpHtml(note)}</div>` : ''}
  `;
}

/** Shared styles for the round card and the progress card (injected once). */
export function ensureXpStyles(doc = globalThis.document) {
  if (!doc || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .${CARD_CLASS}, .xp-progress-card { border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; padding: 14px 16px; margin: 12px 0; background: var(--bg-card, var(--surface, #fff)); }
    .${CARD_CLASS} { border-left: 4px solid #f59e0b; animation: xp-pop .35s ease-out; }
    @keyframes xp-pop { from { transform: scale(.97); opacity: 0; } to { transform: none; opacity: 1; } }
    .xp-head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    .xp-gain { font-size: 28px; font-weight: 800; color: #d97706; line-height: 1; }
    .xp-head-side { flex: 1; min-width: 180px; }
    .xp-tier { font-weight: 700; margin-bottom: 4px; }
    .xp-bar { height: 8px; border-radius: 99px; background: var(--border-color, #e2e8f0); overflow: hidden; margin-bottom: 4px; }
    .xp-bar > span { display: block; height: 100%; background: linear-gradient(90deg, #f59e0b, #ef4444); border-radius: 99px; }
    .xp-dim { color: var(--text-muted, #64748b); font-size: 13px; }
    .xp-pb { margin-top: 10px; font-size: 14px; }
    .xp-chip { display: inline-block; background: #fef3c7; color: #92400e; border-radius: 99px; padding: 1px 8px; font-size: 12px; font-weight: 700; }
    .xp-meta { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 8px; font-size: 13px; }
    .xp-note { margin-top: 8px; font-size: 12px; color: var(--text-muted, #64748b); }
    .xp-recap { border: 1px solid var(--border-color, #e2e8f0); border-radius: 14px; padding: 12px 14px; margin: 0 0 14px;
      background: linear-gradient(135deg, rgba(250, 204, 21, .14), rgba(99, 102, 241, .10)); }
    .xp-recap-head { display: flex; gap: 12px; align-items: center; }
    .xp-recap-icon { font-size: 34px; line-height: 1; }
    .xp-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin: 10px 0; }
    .xp-stat { border: 1px solid var(--border-color, #e2e8f0); border-radius: 10px; padding: 8px 10px; }
    .xp-stat b { display: block; font-size: 20px; }
    .xp-list { list-style: none; margin: 6px 0 0; padding: 0; font-size: 13px; }
    .xp-list li { display: flex; justify-content: space-between; gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--border-color, #f1f5f9); }
    .xp-list li:last-child { border-bottom: 0; }
    .xp-list .me { font-weight: 700; }
    .xp-section-title { font-weight: 700; margin-top: 12px; font-size: 14px; }
    .xp-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 10px; }
    .xp-badge { display: inline-flex; align-items: center; gap: 4px; background: #ede9fe; color: #5b21b6; border-radius: 99px; padding: 3px 10px; font-size: 13px; animation: xp-pop .5s ease-out; }
    .xp-badges-link { font-size: 12.5px; }
    .xp-share { margin-left: auto; padding: 4px 12px; border-radius: 999px; border: 0; cursor: pointer; font-weight: 800; font-size: 12.5px; color: #fff; background: linear-gradient(135deg, #F59E0B, #EF4444); animation: xp-share-pulse 1.6s ease-in-out 3; }
    @keyframes xp-share-pulse { 50% { transform: scale(1.08); box-shadow: 0 0 0 6px rgba(245, 158, 11, .2); } }
  `;
  doc.head.appendChild(style);
}

/** Calls an XP RPC; returns null on any failure (XP must never break a result screen). */
export async function callXpRpc(name, args) {
  let supabase = null;
  try {
    supabase = await getSupabase();
  } catch {
    supabase = null;
  }
  if (!supabase) {
    try {
      return DemoDB?.mockXpRpc ? await DemoDB.mockXpRpc(name, args) : null;
    } catch {
      return null;
    }
  }
  try {
    const { data, error } = await supabase.rpc(name, args);
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

export function fetchRoundSummary(sourceId) {
  if (!sourceId) return Promise.resolve(null);
  return callXpRpc('xp_round_summary_for', { p_source_id: String(sourceId) });
}

export function fetchXpSummary(studentId = null) {
  return callXpRpc('my_xp_summary', { p_student: studentId });
}

/** Removes a previously shown round card inside `scope`. */
export function clearRoundRewards(scope = globalThis.document) {
  scope?.querySelectorAll?.(`.${CARD_CLASS}`).forEach((el) => el.remove());
}

/**
 * Shows the XP card for one saved round, just before `anchor` (or at the top of `container`).
 * `sourceId` is the saved row id returned by the save call. Does nothing when there is no id,
 * the round earned no XP, or the RPC fails.
 */
export async function showRoundRewards({ sourceId, anchor = null, container = null } = {}) {
  const host = anchor?.parentElement || container;
  if (sourceId) clearBoardCache(); // a round was just saved
  if (!host || !sourceId) return null;
  clearRoundRewards(host);
  const summary = await fetchRoundSummary(sourceId);
  const html = buildRoundCardHtml(summary);
  if (!html) return null;
  ensureXpStyles(host.ownerDocument);
  clearRoundRewards(host);
  const card = host.ownerDocument.createElement('div');
  card.className = CARD_CLASS;
  card.setAttribute('role', 'status');
  card.innerHTML = html;
  if (anchor) host.insertBefore(card, anchor);
  else host.insertBefore(card, host.firstElementChild?.nextSibling || null);
  const hasBadge = Array.isArray(summary.new_badges) && summary.new_badges.length > 0;
  celebrate(hasBadge ? 'big' : summary.round?.personal_best ? 'pb' : 'small', card);
  // New badge = level-up fanfare; personal best = sparkle (the finish sound already played).
  if (hasBadge) cue('levelup');
  else if (summary.round?.personal_best) cue('pb');
  countUpWithin(card);
  card.querySelector('[data-xp-share]')?.addEventListener('click', (e) => shareNewBadge(e.currentTarget.dataset.xpShare, summary));
  // The student's mascot reacts to the round (only if they picked one on the Journey page).
  import('./mascot.js').then((m) => m.attachRoundMascot(card, summary)).catch(() => {});
  return card;
}

/** Opens the share card for a badge the round just unlocked (migration 62). */
async function shareNewBadge(name, summary) {
  try {
    const [{ loadShareInfo, openShareDialog }, { shareCardModel, isCertificateMoment }] = await Promise.all([
      import('./shareDialog.js'), import('./shareCard.js')]);
    const info = await loadShareInfo(null, { force: true });
    if (!info) return;
    // The round summary lists new badges by name (no key).
    const b = (summary.new_badges || []).find((x) => x?.name === name) || {};
    const moment = (info.moments || []).find((m) => m.kind === 'badge' && m.title === name)
      || { id: '', kind: 'badge', key: '', category: '', title: b.name || name, icon: b.icon, detail: b.description, at: new Date().toISOString() };
    openShareDialog({
      model: shareCardModel(info, moment),
      certificateHref: moment.id && isCertificateMoment(moment) ? `/pages/certificate.html?m=${encodeURIComponent(moment.id)}` : '',
    });
  } catch (err) {
    console.warn('Share failed:', err);
  }
}

/**
 * Builds the student home "My XP" card from `my_xp_summary`: tier, season/week XP, ranks and streak.
 * The weekly board and personal bests live on the leaderboard and profile pages.
 * Returns '' when there is no summary.
 */
export function buildProgressCardHtml(summary) {
  if (!summary) return '';
  const tp = tierProgress(seasonXp(summary), summary.tier);
  const streak = summary.streak || {};
  const sRank = summary.season_rank || {};
  const sLine = seasonLine(summary);
  const rank = summary.week_rank || {};
  const nextText = tp.nextName
    ? `${formatXp(tp.toNext)} XP to ${tierIcon(tp.nextName)} ${escapeXpHtml(tp.nextName)}`
    : 'Top tier reached';
  const rankText = rankLine(rank);
  const sBand = friendlyPlaceText(sRank.rank, sRank.of, sRank.level || rank.level);
  const wBand = friendlyPlaceText(rank.rank, rank.of, rank.level || sRank.level);

  return `
    <div class="xp-head">
      <div class="xp-gain" style="font-size:22px">${tp.icon} ${escapeXpHtml(tp.name)}</div>
      <div class="xp-head-side">
        <div class="xp-tier">${formatXp(seasonXp(summary))} XP this season</div>
        <div class="xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${tp.pct}" aria-label="Progress to next tier"><span style="width:${tp.pct}%"></span></div>
        <div class="xp-dim">${nextText}</div>
      </div>
    </div>
    <div class="xp-stats">
      <div class="xp-stat"><span class="xp-dim">This week</span><b>${formatXp(summary.week_xp)} XP</b><span class="xp-dim">Today ${formatXp(summary.today_xp)}</span></div>
      ${sBand
        ? `<div class="xp-stat"><span class="xp-dim">Season</span><b>${escapeXpHtml(sBand)}</b><span class="xp-dim">${escapeXpHtml(levelName(sRank.level || rank.level))}</span></div>`
        : `<div class="xp-stat"><span class="xp-dim">Season rank</span><b>${sRank.rank ? `#${formatXp(sRank.rank)}` : '—'}</b><span class="xp-dim">${sRank.of ? `of ${formatXp(sRank.of)} · ${escapeXpHtml(levelName(sRank.level || rank.level))}` : ''}</span></div>`}
      <div class="xp-stat"><span class="xp-dim">Streak</span><b>🔥 ${formatXp(streak.current)}</b><span class="xp-dim">${Number(streak.shields) > 0 ? `🛡️ ${formatXp(streak.shields)} shield${Number(streak.shields) === 1 ? '' : 's'}` : `Best ${formatXp(streak.best)}`}</span></div>
      ${wBand
        ? `<div class="xp-stat"><span class="xp-dim">This week</span><b>${escapeXpHtml(wBand)}</b><span class="xp-dim">${escapeXpHtml(levelName(rank.level || sRank.level))}</span></div>`
        : `<div class="xp-stat"><span class="xp-dim">Week rank</span><b>${rank.rank ? `#${formatXp(rank.rank)}` : '—'}</b><span class="xp-dim">${rank.of ? `of ${formatXp(rank.of)} · ${escapeXpHtml(levelName(rank.level || sRank.level))}` : ''}</span></div>`}
    </div>
    ${rankText ? `<div class="xp-meta"><span>${escapeXpHtml(rankText)}</span></div>` : ''}
    <div class="xp-meta">${sLine ? `<span>${escapeXpHtml(sLine)}</span>` : ''}<span class="xp-dim">Career ${formatXp(careerXp(summary))} XP</span></div>
  `;
}

/**
 * Renders the "My XP" card into `container` (student home). Hides it when XP is unavailable.
 */
export async function renderXpProgressCard(container, { studentId = null } = {}) {
  if (!container) return;
  const summary = await fetchXpSummary(studentId);
  const html = buildProgressCardHtml(summary);
  if (!html) {
    container.hidden = true;
    return;
  }
  ensureXpStyles(container.ownerDocument);
  const recap = buildSeasonRecapHtml(summary.season_recap);
  container.innerHTML = `${recap}<h2 class="xp-card-title" style="margin:0 0 10px;font-size:18px">⚡ My XP</h2>${html}`;
  container.hidden = false;
  const recapEl = container.querySelector('.xp-recap');
  if (recapEl) {
    celebrateOnce(`season_${summary.season_recap.season}`, 'pb', recapEl);
    countUpWithin(recapEl);
  }
}

/**
 * "Your October season" recap, shown in the first days of a new month.
 * `recap` comes from my_xp_summary.season_recap. Returns '' when there is nothing to recap.
 */
export function buildSeasonRecapHtml(recap) {
  if (!recap || !(Number(recap.rounds) > 0)) return '';
  const name = seasonName(recap.season, { short: true }) || 'Last';
  const tier = recap.tier || {};
  const icon = tierIcon(tier.name);
  const recapBand = friendlyPlaceText(recap.level_rank, recap.level_size, recap.level);
  const rank = Number(recap.level_rank) > 0
    ? recapBand
      ? `${recapBand.includes('Growing') ? '' : 'in the '}${escapeXpHtml(recapBand)} ${recapBand.includes('Growing') ? 'in' : 'of'} ${escapeXpHtml(levelName(recap.level))}`
      : `#${formatXp(recap.level_rank)} of ${formatXp(recap.level_size)} in ${escapeXpHtml(levelName(recap.level))}`
    : '';
  const badges = Array.isArray(recap.badges) ? recap.badges : [];
  const stat = (label, value) => `<div class="xp-stat"><span class="xp-dim">${label}</span><b>${value}</b></div>`;
  return `
    <div class="xp-recap" role="note" aria-label="${escapeXpHtml(name)} season recap">
      <div class="xp-recap-head">
        <span class="xp-recap-icon" aria-hidden="true">${icon}</span>
        <div>
          <div class="xp-section-title" style="margin:0">Your ${escapeXpHtml(name)} season</div>
          <div class="xp-gain" style="font-size:20px">${escapeXpHtml(tier.name || 'Bronze')} · ${formatXp(recap.xp)} XP</div>
          ${rank ? `<div class="xp-dim">🏆 Finished ${rank}</div>` : ''}
        </div>
      </div>
      <div class="xp-stats">
        ${stat('Rounds', formatXp(recap.rounds))}
        ${stat('Practice days', formatXp(recap.practice_days))}
        ${stat('Bests beaten', formatXp(recap.new_bests))}
        ${stat('Badges', formatXp(badges.length))}
      </div>
      ${badges.length ? `<div class="xp-badges">${badges.slice(0, 6).map((b) => `<span class="xp-badge">${escapeXpHtml(b?.icon)} <b>${escapeXpHtml(b?.name)}</b></span>`).join('')}</div>` : ''}
      <div class="xp-dim">A new season has started: everyone is back to Bronze. Your record stays on your profile.</div>
    </div>
  `;
}
