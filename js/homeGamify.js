/**
 * Trendz Tracker - student home: daily challenge and stars cards (js/homeGamify.js)
 *
 * Daily challenge: one 1-minute basics round a day, the same questions for everyone in the
 * level, one attempt. The server picks the category (POST /api/drill, action challenge_info)
 * and the board comes from the `daily_challenge_board` RPC.
 * Stars: Star of the Month and Champion of the Week from the `star_of_month` RPC.
 * Nothing is ranked or scored in JS.
 */

import { bandViewer, rankOrBandHtml } from './friendlyBands.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { callXpRpc, escapeXpHtml as esc, formatXp, levelName } from './xpRewards.js';
import { avatarHtml, ensureAvatarStyles, signAvatarUrls } from './avatars.js';

async function accessToken() {
  if (!isSupabaseConfigured()) return null;
  const supabase = await getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || null;
}

export async function fetchChallengeInfo() {
  const token = await accessToken();
  if (!token) return null;
  try {
    const resp = await fetch('/api/drill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'challenge_info' }),
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

/** Seconds -> "42s" / "1m 05s". */
export function formatSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return '';
  const s = Math.round(n);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

/** Board rows -> <ol>. `urls` maps avatar_path -> signed URL. */
export function buildChallengeBoardHtml(rows, urls = new Map(), viewer = bandViewer()) {
  const list = Array.isArray(rows) ? rows : [];
  const players = Math.max(list.length, ...list.map((r) => Number(r?.players) || 0));
  if (!list.length) return '<p class="gm-sub">Nobody has played today’s challenge yet. Be the first!</p>';
  return `<ol class="gm-board">${list
    .map((r) => `<li class="${r?.is_me ? 'me' : ''}">`
      + `<span class="gm-rank">${rankOrBandHtml(viewer, { rank: r?.rank, total: players, level: r?.level }, `#${esc(r?.rank)}`)}</span>`
      + avatarHtml(urls.get(r?.avatar_path) || null, r?.display_name, 26)
      + `<span class="gm-name">${esc(r?.display_name)}${r?.is_me ? ' (you)' : ''}</span>`
      + `<span class="gm-val"><b>${formatXp(r?.correct)}</b>/${formatXp(r?.total)}${r?.time_seconds != null ? ` · ${esc(formatSeconds(r.time_seconds))}` : ''}</span>`
      + '</li>')
    .join('')}</ol>`;
}

/** Today's board, folded into a dropdown so the card stays short. Closed by default. */
export function buildChallengeBoardDropHtml(rows, urls = new Map(), players = 0) {
  return `<details class="gm-board-drop"><summary><b>Today’s board</b><span class="gm-sub">${players ? `${formatXp(players)} played` : ''}</span></summary>${buildChallengeBoardHtml(rows, urls)}</details>`;
}

export function buildChallengeStatusHtml(info) {
  if (!info || !info.available) {
    return '<p class="gm-sub">No challenge for your level today. Keep practising and check back tomorrow!</p>';
  }
  const cat = esc(info.category?.name || 'Basics');
  const a = info.attempt;
  if (a?.submitted_at) {
    return `<div class="gm-row"><p class="gm-sub">Today: <b>${cat}</b> · You scored <b>${formatXp(a.correct)}/${formatXp(a.total)}</b>. New challenge tomorrow.</p></div>`;
  }
  if (a?.started_at) {
    return `<div class="gm-row"><p class="gm-sub">Today: <b>${cat}</b> · You started this challenge but did not finish it. One attempt per day, so it counts as played.</p></div>`;
  }
  return `<div class="gm-row"><p class="gm-sub">Today: <b>${cat}</b> · 1 minute · one attempt · same questions for your whole level.</p>`
    + '<a class="btn btn-primary btn-sm" href="/pages/basics-practice.html?challenge=1">🎲 Play today’s challenge</a></div>';
}

export async function renderDailyChallengeCard(container) {
  if (!container) return;
  const [info, rows] = await Promise.all([fetchChallengeInfo(), callXpRpc('daily_challenge_board', {})]);
  if (!info) {
    container.hidden = true;
    return;
  }
  const boardRows = Array.isArray(rows) ? rows : [];
  ensureAvatarStyles(container.ownerDocument);
  const urls = await signAvatarUrls(boardRows.map((r) => r?.avatar_path));
  const players = Number(boardRows[0]?.players) || 0;
  container.innerHTML = `
    <h2>🎲 Daily challenge</h2>
    ${buildChallengeStatusHtml(info)}
    ${info.available ? buildChallengeBoardDropHtml(boardRows, urls, players) : ''}
  `;
  container.hidden = false;
}

function winnersHtml(winners, urls, unit = 'XP') {
  const list = Array.isArray(winners) ? winners : [];
  if (!list.length) return '<p class="gm-sub">Not decided yet.</p>';
  return list
    .map((w) => `<div class="gm-winner">${avatarHtml(urls.get(w?.avatar_path) || null, w?.display_name, 40)}`
      + `<div><b>${esc(w?.display_name)}${w?.is_me ? ' (you!)' : ''}</b><span class="gm-sub">${formatXp(w?.xp)} ${unit}</span></div></div>`)
    .join('');
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "17–23 Nov" / "28 Oct – 3 Nov" from two YYYY-MM-DD dates ('' when unknown). */
export function shortDateRange(from, to) {
  const p = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    return m ? { d: Number(m[3]), m: SHORT_MONTHS[Number(m[2]) - 1] } : null;
  };
  const a = p(from);
  const b = p(to);
  if (!a || !b || !a.m || !b.m) return '';
  return a.m === b.m ? `${a.d}–${b.d} ${b.m}` : `${a.d} ${a.m} – ${b.d} ${b.m}`;
}

export function buildStarsHtml(data, urls = new Map()) {
  if (!data) return '';
  const m = data.month || {};
  const w = data.week || {};
  const youWon = [...(m.winners || []), ...(w.winners || [])].some((x) => x?.is_me);
  return `
    <h2>🌟 Stars of ${esc(levelName(data.level))}</h2>
    ${youWon ? '<p class="gm-sub">🎉 Congratulations, that’s you!</p>' : '<p class="gm-sub">Winners of the last finished week and month in your class level. Earn the most XP to be next.</p>'}
    <div class="gm-winners">
      <div class="gm-winner-box"><h3>⭐ Star of last month${m.label ? ` · ${esc(m.label)}` : ''}</h3>${winnersHtml(m.winners, urls)}</div>
      <div class="gm-winner-box"><h3>🏆 Champion of last week${shortDateRange(w.from, w.to) ? ` · ${esc(shortDateRange(w.from, w.to))}` : ''}</h3>${winnersHtml(w.winners, urls)}</div>
    </div>
  `;
}

export async function renderStarsCard(container) {
  if (!container) return;
  const data = await callXpRpc('star_of_month', {});
  const any = data && ((data.month?.winners || []).length || (data.week?.winners || []).length);
  if (!any) {
    container.hidden = true;
    return;
  }
  ensureAvatarStyles(container.ownerDocument);
  const paths = [...(data.month?.winners || []), ...(data.week?.winners || [])].map((x) => x?.avatar_path);
  const urls = await signAvatarUrls(paths);
  container.innerHTML = buildStarsHtml(data, urls);
  container.hidden = false;
}
