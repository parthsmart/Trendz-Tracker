/**
 * Trendz Tracker - student home "Live Duels" card (js/liveDuelHome.js)
 *
 * Shows how many players are online right now (every level and centre with open matchmaking,
 * migration 72; otherwise same level, own or opened centre), a small row of their avatars, and a Play button.
 *
 * js/duelPresence.js keeps the list fresh (js/duelOnline.js): students appear within
 * seconds of opening any page of the site and go within seconds of leaving it. Personal challenges pop
 * up there with Accept / Reject; this card also lists them with a link to the lobby.
 * The "Challenge a player" dropdown sends a challenge to any online player.
 *
 * Names, centres and avatars come from duel_online(): the same list
 * the lobby shows (classmates first), with avatars that pass avatar_visible().
 */

import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { avatarHtml, ensureAvatarStyles, signAvatarUrls } from './avatars.js';
import { getDuelHub } from './duelPresence.js';
import { showToast } from './toast.js';

export const HOME_AVATAR_LIMIT = 5;
export const HOME_AVATAR_SIZE = 22;
const HOME_LIVE_LIMIT = 200;
/** With more players than this online, the list has a search box. */
export const SEARCH_FROM = 12;
const LOBBY_URL = '/pages/live-duel.html';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Card HTML. `online` is [{ id, display_name, url }]; `invites` from my_live_duels().
 * `rating` is the student's duel rating object, or null.
 */
export function buildLiveDuelHomeHtml({ online = [], total = 0, more = false, search = '', invites = [], rating = null, connecting = false } = {}) {
  const shown = online.slice(0, HOME_AVATAR_LIMIT);
  const count = Math.max(search ? 0 : online.length, Number(total) || 0);
  const extra = count - shown.length;
  const avatars = shown
    .map((m) => `<span class="ldh-av" title="${esc(m.display_name)}">${avatarHtml(m.url || null, m.display_name, HOME_AVATAR_SIZE)}</span>`)
    .join('');
  const others = extra > 0 ? `<span class="ldh-more num" aria-hidden="true">+${extra}</span>` : '';
  const status = connecting
    ? '<span class="ldh-count ldh-dim">Checking who is online…</span>'
    : count
      ? `<span class="ldh-stack" aria-hidden="true">${avatars}${others}</span>
         <span class="ldh-count"><span class="ldh-dot" aria-hidden="true"></span><b class="num">${count}</b> ${count === 1 ? 'player' : 'players'} online now</span>`
      : '<span class="ldh-count ldh-dim"><span class="ldh-dot is-off" aria-hidden="true"></span>Be the first — play vs a ghost</span>';
  const invite = Array.isArray(invites) && invites.length
    ? `<a class="ldh-invite" href="${LOBBY_URL}">⚡ <b>${esc(invites[0].from_name || 'A player')}</b> challenges you! <span>Accept ›</span></a>`
    : '';
  const pick = !connecting && count
    ? `<details class="ldh-pick"><summary>Challenge a player</summary>${count > SEARCH_FROM || search
      ? `<input type="search" class="ldh-find" placeholder="Find a player" aria-label="Find a player online" value="${esc(search)}" autocomplete="off">`
      : ''}<ul>${online
      .map((m) => `<li><span>${esc(m.display_name)}<small>${esc(m.classmate ? 'Your centre' : (m.centre_name || 'Another centre'))}${m.level ? ` · ${esc(m.level)}` : ''}</small></span>${m.busy
        ? '<span class="ldh-busy">In a round</span>'
        : `<button type="button" data-ldh-challenge="${esc(m.id)}">Challenge</button>`}</li>`)
      .join('')}${search && !online.length ? '<li class="ldh-dim">Nobody online has that name.</li>' : ''}${more
      ? '<li><button type="button" class="ldh-show-more" data-ldh-more>Show more players</button></li>'
      : ''}</ul></details>`
    : '';
  const r = rating && Number(rating.played) > 0
    ? `<span class="ldh-rating num">Rating <b>${Number(rating.rating) || 1000}</b> · ${Number(rating.won) || 0} won</span>`
    : '';
  return `
    <div class="ldh-main">
      <div class="ldh-ic" aria-hidden="true">⚔️</div>
      <div class="ldh-text">
        <h2 id="ldh-title">Live Duels <span class="ldh-live">LIVE</span></h2>
        <p>60-second maths race against a student near your rating.</p>
        <div class="ldh-online" aria-live="polite">${status}</div>
      </div>
      <div class="ldh-cta">
        <a class="btn btn-primary ldh-play" href="${LOBBY_URL}">Play live duel</a>
        ${r}
      </div>
    </div>
    ${pick}
    ${invite}
    <a class="ldh-later" href="/pages/duels.html#challenge">Friend offline? Send a challenge they can play later ›</a>`;
}

async function sendChallenge(opponentId) {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  const t = data?.session?.access_token;
  const resp = await fetch('/api/drill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify({ action: 'live_invite', opponent_id: opponentId }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || 'Could not send the challenge.');
  return json;
}

/** Fills the card and keeps the online row live. Hides the card when duels are off or unavailable. */
export async function renderLiveDuelHome(container, viewer) {
  if (!container || !viewer?.id || viewer.role !== 'student' || !isSupabaseConfigured()) return;
  const supabase = await getSupabase();
  if (!supabase?.rpc) return;

  const { data: home, error } = await supabase.rpc('my_live_duels');
  if (error || !home || home.enabled === false) {
    container.hidden = true;
    return;
  }
  ensureAvatarStyles(container.ownerDocument);
  const st = { online: [], total: 0, more: false, search: '', invites: home.invites || [], connecting: true, pickOpen: false };
  const paint = () => {
    st.pickOpen = Boolean(container.querySelector('.ldh-pick')?.open);
    const typing = container.ownerDocument.activeElement?.closest?.('.ldh-pick input');
    const typed = container.querySelector('.ldh-pick input')?.value;
    const cursor = typing?.selectionStart;
    const scroll = container.querySelector('.ldh-pick ul')?.scrollTop || 0;
    container.innerHTML = buildLiveDuelHomeHtml({ ...st, rating: home.rating });
    const pick = container.querySelector('.ldh-pick');
    if (st.pickOpen && pick) {
      pick.open = true;
      pick.querySelector('ul').scrollTop = scroll;
      const input = pick.querySelector('input');
      if (input && typed != null) input.value = typed;
      if (input && typing) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(cursor, cursor);
      }
    }
    container.hidden = false;
  };
  paint();

  let hub = null;
  let typingTimer = null;
  container.addEventListener('input', (e) => {
    if (!e.target.matches('.ldh-pick input')) return;
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => hub?.findOnline(e.target.value), 300);
  });
  container.addEventListener('toggle', () => hub?.refreshLive(), true);
  container.addEventListener('click', async (e) => {
    const moreBtn = e.target.closest('[data-ldh-more]');
    if (moreBtn) {
      moreBtn.disabled = true;
      hub?.moreOnline();
      return;
    }
    const btn = e.target.closest('[data-ldh-challenge]');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      const res = await sendChallenge(btn.dataset.ldhChallenge);
      showToast('success', 'Challenge sent! They get a pop-up to accept or reject.');
      if (res.duel_id) window.location.href = `/pages/live-duel.html?duel=${encodeURIComponent(res.duel_id)}`;
    } catch (err) {
      showToast('error', err.message);
      btn.disabled = false;
      btn.textContent = 'Challenge';
    }
  });

  let seq = 0;
  const onOnline = async (snap) => {
    const mine = ++seq;
    const urls = await signAvatarUrls(snap.players.slice(0, HOME_AVATAR_LIMIT).map((m) => m.avatar_path).filter(Boolean)).catch(() => new Map());
    if (mine !== seq) return;
    st.connecting = false;
    st.total = snap.count;
    st.more = snap.more;
    st.search = snap.search;
    st.online = snap.players.map((m) => ({ ...m, url: urls.get(m.avatar_path) || null }));
    paint();
  };
  const refreshInvites = async () => {
    const { data } = await supabase.rpc('my_live_duels');
    if (data) {
      st.invites = data.invites || [];
      paint();
    }
  };

  hub = await getDuelHub(viewer);
  if (hub) {
    for (const ev of ['invite', 'cancelled', 'responded']) hub.on(ev, refreshInvites);
    // On a very busy evening the card counts along every 45 seconds, and is live while the list is open.
    hub.watchOnline(onOnline, { live: () => st.total <= HOME_LIVE_LIMIT || Boolean(container.querySelector('.ldh-pick')?.open) });
  }
  // If the list never arrives, stop saying "checking".
  setTimeout(() => {
    if (st.connecting) {
      st.connecting = false;
      paint();
    }
  }, 8000);
}
