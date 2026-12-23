/**
 * Trendz Tracker - live duel page (js/liveDuel.js)
 *
 * Students: lobby (quick match, live challenges, rating, top duellists), then a
 * 60-second race against a classmate or a ghost with both progress lanes moving
 * live, then results with XP, rating change and rematch.
 * Teachers and admins: recent live duels, too-fast flags, and (admins) the switch.
 *
 * The server owns the clock and the score. The page never sees expected answers:
 * each answer goes to the live_duel_answer RPC, which grades it and broadcasts
 * progress on the private Realtime channel duel:<id>. If the socket drops the page
 * falls back to polling live_duel_state. Reloading with ?duel=<id> resumes.
 */

import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { celebrate } from './motion.js';
import { cue, practiceStarted, practiceEnded } from './feedback.js';
import { loadStoreExtras } from './avatarStore.js';
import { STORE_FX_CSS, fxHtml } from '../shared/storeArt.js';
import { getDuelHub } from './duelPresence.js';
import { setInRound } from './roundStatus.js';
import { SEARCH_FROM } from './liveDuelHome.js';
import { ensureAvatarStyles, signAvatarUrls } from './avatars.js';
import { enterRoyale, loadRoyaleHome, royaleBusy, setupRoyale } from './royale.js';
import {
  loadTournamentHome,
  loadTournamentStaff,
  onTournamentReady,
  pauseTournaments,
  setupTournaments,
} from './tournament.js';
import {
  GHOST_WAIT_SECONDS,
  LIVE_DUEL_GRACE_SECONDS,
  LIVE_DUEL_MIN_MS_PER_ANSWER,
  LIVE_DUEL_RESYNC_MS,
  answerRefusalMessage,
  raceInputState,
  secondsLeft,
  timelineProgress,
} from '../shared/liveDuel.js';
import {
  buildBoardHtml,
  buildEmoteBarHtml,
  emoteIcon,
  buildGhostOptionsHtml,
  buildInvitesHtml,
  buildLanesHtml,
  buildOnlinePlayersHtml,
  buildQuestionHtml,
  buildRatingHtml,
  buildRecentHtml,
  buildResultHtml,
  buildStaffHtml,
} from './liveDuelView.js';

const $ = (id) => document.getElementById(id);
const MUTE_KEY = 'tt.liveDuel.muted';
const VIEWS = ['ld-lobby', 'ld-search', 'ld-waiting', 'ld-race', 'ld-results', 'ld-staff', 'ld-royale-game'];

const st = {
  viewer: null,
  supabase: null,
  hub: null,
  online: { players: [], count: 0, more: false, search: '' }, // js/duelOnline.js snapshot
  onlineSeen: false,
  avatarUrls: new Map(),
  duelChannel: null,
  duelChannelOk: false,
  opponents: [],
  home: null,
  searching: false,
  searchTimer: null,
  duel: null, // last live_duel_state
  offset: 0, // server clock minus local clock (ms)
  index: 0, // next question index to answer
  sending: Promise.resolve(),
  mine: 0,
  theirs: 0,
  tick: null,
  poll: null,
  settling: false,
  muted: false,
};

function show(view) {
  for (const v of VIEWS) if ($(v)) $(v).hidden = v !== view;
}

const serverNow = () => Date.now() + st.offset;

/* ------------------------------------------------------------ Network */

async function rpc(name, args = {}) {
  try {
    const { data, error } = await st.supabase.rpc(name, args);
    if (error) return { data: null, error: error.message || 'Something went wrong.' };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err?.message || 'Something went wrong.' };
  }
}

async function token() {
  const { data } = await st.supabase.auth.getSession();
  return data?.session?.access_token || null;
}

async function drillApi(body) {
  const t = await token();
  const resp = await fetch('/api/drill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || 'Something went wrong.');
  return json;
}

async function privateChannel(topic, handlers, presenceKey) {
  const t = await token();
  if (t) await st.supabase.realtime.setAuth(t);
  const ch = st.supabase.channel(topic, { config: { private: true, presence: presenceKey ? { key: presenceKey } : undefined } });
  for (const [event, fn] of Object.entries(handlers.broadcast || {})) {
    ch.on('broadcast', { event }, (msg) => fn(msg.payload || {}));
  }
  if (handlers.presence) ch.on('presence', { event: 'sync' }, () => handlers.presence(ch.presenceState()));
  ch.subscribe((status) => {
    if (handlers.status) handlers.status(status);
    if (status === 'SUBSCRIBED' && presenceKey) ch.track({ id: presenceKey, at: Date.now() }).catch(() => {});
  });
  return ch;
}

/* -------------------------------------------------------------- Lobby */

async function loadLobby() {
  const [home, board] = await Promise.all([rpc('my_live_duels'), rpc('live_duel_board')]);
  st.home = home.data;
  if (home.error || !home.data) {
    $('ld-lobby-body').innerHTML = '<p class="ar-dim">Could not load live duels. Please refresh.</p>';
    return;
  }
  if (home.data.active) {
    enterDuel(home.data.active);
    return;
  }
  $('ld-off').hidden = home.data.enabled !== false;
  $('ld-quick').disabled = home.data.enabled === false;
  $('ld-rating').innerHTML = buildRatingHtml(home.data.rating);
  $('ld-invites').innerHTML = buildInvitesHtml(home.data.invites, home.data.sent);
  $('ld-recent').innerHTML = buildRecentHtml(home.data.recent);
  $('ld-board').innerHTML = board.error ? '' : buildBoardHtml(board.data);
  renderMates();
  show('ld-lobby');
}

function renderMates() {
  if (!$('ld-mates')) return;
  ensureAvatarStyles(document);
  const { players, count, more, search } = st.online;
  const list = players.map((p) => ({ ...p, url: st.avatarUrls.get(p.avatar_path) || null }));
  $('ld-online-count').textContent = count ? String(count) : '';
  $('ld-find').hidden = count <= SEARCH_FROM && !search;
  $('ld-mates').innerHTML = buildOnlinePlayersHtml(list, { loading: !st.onlineSeen, more, search });
}

async function onOnline(snap) {
  st.online = snap;
  st.onlineSeen = true;
  renderMates();
  const paths = snap.players.map((p) => p.avatar_path).filter((p) => p && !st.avatarUrls.has(p));
  if (!paths.length) return;
  const urls = await signAvatarUrls(paths).catch(() => new Map());
  for (const p of paths) st.avatarUrls.set(p, urls.get(p) || null);
  renderMates();
}

async function startSearch() {
  if (st.searching) return;
  st.searching = true;
  show('ld-search');
  $('ld-search-text').textContent = 'Looking for an opponent near your rating…';
  const loop = async () => {
    if (!st.searching) return;
    try {
      const res = await drillApi({ action: 'live_queue' });
      if (!st.searching) return;
      if (res.duel_id) return foundDuel(res.duel_id);
      const waited = Number(res.waited_seconds) || 0;
      const left = Math.max(0, (Number(res.ghost_after) || GHOST_WAIT_SECONDS) - waited);
      $('ld-search-text').textContent = left > 0
        ? `Looking for an opponent near your rating… (${Math.ceil(left)}s)`
        : 'Nobody free right now. Racing a ghost runner instead…';
      if (left <= 0) {
        const g = await drillApi({ action: 'live_ghost' });
        if (st.searching && g.duel_id) return foundDuel(g.duel_id);
      }
    } catch (err) {
      stopSearch();
      showToast('error', err.message);
      return;
    }
    st.searchTimer = setTimeout(loop, 2500);
  };
  loop();
}

function stopSearch({ leave = true } = {}) {
  st.searching = false;
  clearTimeout(st.searchTimer);
  if (leave) rpc('live_duel_leave_queue');
  loadLobby();
}

function foundDuel(id) {
  st.searching = false;
  clearTimeout(st.searchTimer);
  enterDuel(id);
}

/* --------------------------------------------------------- Mode tabs */

const MODES = ['duel', 'ghost', 'royale', 'tourney'];

function setMode(mode) {
  const m = MODES.includes(mode) ? mode : 'duel';
  document.querySelectorAll('[data-ld-mode]').forEach((b) => {
    const on = b.dataset.ldMode === m;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('[data-ld-pane]').forEach((p) => { p.hidden = p.dataset.ldPane !== m; });
  const url = new URL(window.location.href);
  if (m === 'duel') url.searchParams.delete('mode');
  else url.searchParams.set('mode', m);
  window.history.replaceState(null, '', url);
  if (m === 'ghost') loadGhostOptions();
  if (m === 'royale') loadRoyaleHome();
  if (m === 'tourney') loadTournamentHome();
  else pauseTournaments();
}

async function loadGhostOptions() {
  try {
    const opts = await drillApi({ action: 'ghost_options' });
    $('ld-ghost').innerHTML = buildGhostOptionsHtml(opts, { disabled: st.home?.enabled === false });
  } catch {
    $('ld-ghost').innerHTML = '<p class="ar-dim">Could not load ghost races. Please refresh.</p>';
  }
}

function setupModeActions() {
  document.querySelectorAll('[data-ld-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.ldMode)));
  $('ld-ghost').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-ghost-target]');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Starting…';
    try {
      const res = await drillApi({ action: 'live_ghost', target: btn.dataset.ghostTarget });
      enterDuel(res.duel_id);
    } catch (err) {
      showToast('error', err.message);
      btn.disabled = false;
      btn.textContent = '👻 Start race';
    }
  });
}

function setupLobbyActions() {
  $('ld-quick').addEventListener('click', startSearch);
  $('ld-search-cancel').addEventListener('click', () => stopSearch());
  $('ld-lobby').addEventListener('click', async (e) => {
    const challenge = e.target.closest('[data-challenge]');
    const accept = e.target.closest('[data-accept]');
    const decline = e.target.closest('[data-decline]');
    const cancel = e.target.closest('[data-cancel-invite]');
    const btn = challenge || accept || decline || cancel;
    if (!btn) return;
    btn.disabled = true;
    try {
      if (challenge) {
        challenge.textContent = 'Sending…';
        await drillApi({ action: 'live_invite', opponent_id: challenge.dataset.challenge });
        showToast('success', 'Challenge sent! They get a pop-up to accept or reject.');
      } else if (accept || decline) {
        const id = (accept || decline).dataset.accept || (accept || decline).dataset.decline;
        st.hub?.closePopup(id);
        const { data, error } = await rpc('live_duel_respond', { p_duel: id, p_accept: Boolean(accept) });
        if (error || !data?.ok) throw new Error(error || data?.error || 'That challenge has ended.');
        if (accept) return enterDuel(id);
      } else {
        await rpc('live_duel_cancel', { p_duel: cancel.dataset.cancelInvite });
      }
      await loadLobby();
    } catch (err) {
      showToast('error', err.message);
      btn.disabled = false;
      if (challenge) challenge.textContent = 'Challenge';
    }
  });
}

/* --------------------------------------------------------------- Duel */

async function fetchState(id) {
  const sent = Date.now();
  const { data, error } = await rpc('live_duel_state', { p_duel: id });
  if (error || !data) return null;
  const rtt = Date.now() - sent;
  const offset = Date.parse(data.server_now) + rtt / 2 - Date.now();
  // Keep the first good estimate steady; only nudge it for large drift.
  if (!st.duel || st.duel.id !== data.id || Math.abs(offset - st.offset) > 400) st.offset = offset;
  return data;
}

async function enterDuel(id) {
  const url = new URL(window.location.href);
  url.searchParams.set('duel', id);
  window.history.replaceState(null, '', url);
  const state = await fetchState(id);
  if (!state) {
    showToast('error', 'Duel not found.');
    leaveDuelView();
    return;
  }
  const fresh = !st.duel || st.duel.id !== id;
  st.duel = state;
  if (fresh) {
    st.index = Number(state.me?.attempted) || 0;
    st.mine = Number(state.me?.correct) || 0;
    st.theirs = Number(state.other?.correct) || 0;
    st.sending = Promise.resolve();
    st.settling = false;
    await joinDuelChannel(id, state);
  }
  route();
}

function leaveDuelView() {
  clearInterval(st.tick);
  clearInterval(st.poll);
  if (st.duelChannel) st.supabase.removeChannel(st.duelChannel);
  st.duelChannel = null;
  st.duel = null;
  const url = new URL(window.location.href);
  url.searchParams.delete('duel');
  window.history.replaceState(null, '', url);
  loadLobby();
}

async function joinDuelChannel(id, state) {
  if (st.duelChannel) st.supabase.removeChannel(st.duelChannel);
  st.duelChannelOk = false;
  if (state.other?.ghost) {
    st.duelChannel = null;
    return;
  }
  st.duelChannel = await privateChannel(`duel:${id}`, {
    broadcast: {
      progress: (p) => {
        if (p.side === st.duel?.side) return;
        st.theirs = Number(p.correct) || 0;
        renderLanes();
      },
      emote: (p) => {
        if (p.side !== st.duel?.side) showEmote(p.emote, 'is-other');
      },
      finished: () => settle(),
      rematch: () => refreshResults(),
    },
    status: (s) => {
      st.duelChannelOk = s === 'SUBSCRIBED';
    },
  }, st.viewer.id);
}

/** Decides which screen to show from the current state and clock. */
function route() {
  const d = st.duel;
  if (!d) return;
  clearInterval(st.tick);
  clearInterval(st.poll);
  if (d.status === 'invited' && d.side === 'b') return leaveDuelView(); // the lobby shows Accept / Not now
  if (d.status === 'invited') {
    show('ld-waiting');
    $('ld-waiting-text').textContent = d.side === 'a'
      ? `Waiting for ${d.other?.name || 'your classmate'} to accept…`
      : `${d.other?.name || 'A classmate'} challenged you.`;
    st.poll = setInterval(async () => {
      const s = await fetchState(d.id);
      if (!s) return;
      st.duel = s;
      if (s.status !== 'invited') route();
    }, 2000);
    return;
  }
  if (d.status === 'done' || d.status === 'expired') return showResults();
  if (d.status !== 'live') {
    showToast('info', 'That duel was cancelled.');
    return leaveDuelView();
  }
  startRace();
}

function startRace() {
  setInRound(true);
  const d = st.duel;
  const startMs = Date.parse(d.start_at);
  const endMs = Date.parse(d.end_at);
  show('ld-race');
  $('ld-vs').textContent = `vs ${d.other?.name || 'Opponent'}${d.other?.ghost ? '' : d.other?.rating ? ` (${d.other.rating})` : ''}`;
  $('ld-cat').textContent = d.category_name || '';
  $('ld-emotes').hidden = Boolean(d.other?.ghost);
  $('ld-emotes').innerHTML = buildEmoteBarHtml(st.muted, st.extras?.emote_packs);
  renderLanes();
  playStoreFx('entrance', $('ld-race'));
  renderQuestion();

  // Everything on this screen comes from the server times on each tick, so a page
  // that opens late, misses a broadcast or wakes from the background still plays.
  const duelId = d.id;
  let started = false;
  st.tick = setInterval(() => {
    if (st.duel?.id !== duelId) return;
    const now = serverNow();
    const qs = st.duel.questions;
    const view = raceInputState({
      nowMs: now,
      startMs,
      endMs,
      hasQuestions: Array.isArray(qs),
      index: st.index,
      total: Array.isArray(qs) ? qs.length : 0,
    });
    const input = $('ld-answer');
    if (view.phase === 'countdown') {
      $('ld-countdown').hidden = false;
      const left = String(Math.max(1, Math.ceil((startMs - now) / 1000)));
      if ($('ld-countdown').textContent !== left) cue('tick');
      $('ld-countdown').textContent = left;
      $('ld-timer').textContent = String(d.seconds || 60);
      input.disabled = true;
      return;
    }
    $('ld-countdown').hidden = true;
    if (view.phase === 'play' && !started) {
      started = true;
      practiceStarted('test');
    }
    if (view.resync && now - startMs >= LIVE_DUEL_RESYNC_MS) resyncState();
    if (input.disabled !== !view.enabled) {
      input.disabled = !view.enabled;
      if (view.enabled) input.focus();
    }
    if (d.other?.ghost) {
      st.theirs = timelineProgress(st.duel.other.timeline, now - startMs).correct;
      renderLanes();
    }
    const left = secondsLeft(endMs, now);
    $('ld-timer').textContent = String(left);
    $('ld-timer').classList.toggle('is-low', left <= 10);
    if (view.phase === 'over') {
      clearInterval(st.tick);
      settle();
    }
  }, 100);
  if (serverNow() >= startMs && !Array.isArray(d.questions)) resyncState();

  // Polling fallback: keeps the other lane moving if the socket is down.
  st.poll = setInterval(async () => {
    if (st.duelChannelOk || st.duel?.other?.ghost) return;
    const s = await fetchState(d.id);
    if (!s) return;
    st.theirs = Number(s.other?.correct) || 0;
    renderLanes();
  }, 2500);
}

/**
 * Fetches live_duel_state again (at most every ~1 s) and takes the server's word for
 * the questions, my next question and both scores. Used when the questions have not
 * arrived shortly after the start, and when the page comes back online or into view.
 */
let resyncing = null;
let lastResync = 0;
function resyncState() {
  const id = st.duel?.id;
  if (!id || resyncing || Date.now() - lastResync < 1000) return resyncing;
  lastResync = Date.now();
  resyncing = (async () => {
    try {
      const s = await fetchState(id);
      if (!s || st.duel?.id !== id) return;
      const hadQuestions = Array.isArray(st.duel.questions);
      st.duel = { ...st.duel, ...s };
      const attempted = Number(s.me?.attempted) || 0;
      if (attempted > st.index) st.index = attempted;
      st.mine = Math.max(st.mine, Number(s.me?.correct) || 0);
      st.theirs = Number(s.other?.correct) || st.theirs;
      renderLanes();
      if (!hadQuestions || attempted >= st.index) renderQuestion();
      if (s.status === 'done' || s.status === 'expired') settle();
    } finally {
      resyncing = null;
    }
  })();
  return resyncing;
}

function renderQuestion() {
  const qs = st.duel?.questions;
  $('ld-question').innerHTML = Array.isArray(qs) ? buildQuestionHtml(qs[st.index]) : '<div class="ld-q ld-q-wait">Get ready…</div>';
  $('ld-qnum').textContent = Array.isArray(qs) ? `Question ${st.index + 1}` : '';
}

function renderLanes() {
  const d = st.duel;
  if (!d) return;
  $('ld-lanes').innerHTML = buildLanesHtml({
    myName: 'You',
    otherName: d.other?.name || 'Opponent',
    mine: st.mine,
    theirs: st.theirs,
    ghost: Boolean(d.other?.ghost),
    myRunner: st.extras?.extras?.runner,
  });
}

function submitAnswer() {
  const input = $('ld-answer');
  const value = input.value.trim();
  const d = st.duel;
  if (!d || !value || input.disabled || !Array.isArray(d.questions) || st.index >= d.questions.length) return;
  const index = st.index;
  st.index += 1;
  input.value = '';
  renderQuestion();
  const startMs = Date.parse(d.start_at);
  // Answers go one at a time, in order, never faster than the server allows.
  st.sending = st.sending.then(async () => {
    const earliest = startMs + (index + 1) * LIVE_DUEL_MIN_MS_PER_ANSWER + 30;
    const wait = earliest - serverNow();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const { data, error } = await rpc('live_duel_answer', { p_duel: d.id, p_index: index, p_answer: value });
    if (st.duel?.id !== d.id) return;
    if (!data || error) {
      // Never fail silently: say so and take the server's word for where we are.
      showToast('error', error || answerRefusalMessage(null));
      await resyncState();
      return;
    }
    const refusal = data.ok ? null : answerRefusalMessage(data.code);
    if (refusal) {
      showToast('error', refusal);
      await resyncState();
    }
    if (data.ok) {
      st.mine = Number(data.my_correct) || 0;
      flash(data.correct);
      renderLanes();
    } else if (data.code === 'OUT_OF_ORDER' && Number.isInteger(data.attempted)) {
      st.index = data.attempted;
      renderQuestion();
    } else if (data.code === 'TIME_UP') {
      input.disabled = true;
    }
  });
}

function flash(ok) {
  const el = $('ld-question');
  el.classList.remove('is-right', 'is-wrong');
  void el.offsetWidth;
  el.classList.add(ok ? 'is-right' : 'is-wrong');
  cue(ok ? 'correct' : 'wrong');
}

function showEmote(key, cls) {
  const icon = emoteIcon(key);
  if (st.muted || !icon) return;
  const bubble = document.createElement('div');
  bubble.className = `ld-bubble ${cls}`;
  bubble.textContent = icon;
  $('ld-race').appendChild(bubble);
  setTimeout(() => bubble.remove(), 1800);
}

function setupRaceActions() {
  $('ld-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitAnswer();
  });
  $('ld-emotes').addEventListener('click', async (e) => {
    const mute = e.target.closest('[data-mute]');
    if (mute) {
      st.muted = !st.muted;
      try { localStorage.setItem(MUTE_KEY, st.muted ? '1' : '0'); } catch { /* private mode */ }
      $('ld-emotes').innerHTML = buildEmoteBarHtml(st.muted, st.extras?.emote_packs);
      return;
    }
    const btn = e.target.closest('[data-emote]');
    if (!btn || !st.duel) return;
    const { data } = await rpc('live_duel_emote', { p_duel: st.duel.id, p_emote: btn.dataset.emote });
    if (data?.ok) showEmote(btn.dataset.emote, 'is-me');
    else if (data?.code === 'SLOW_DOWN') showToast('info', 'One emote every few seconds.');
    $('ld-answer').focus();
  });
}

/* ------------------------------------------------------------ Results */

/** A victory pose or entrance effect the student wears from the store (nothing if none). */
function playStoreFx(kind, host) {
  const key = st.extras?.extras?.[kind];
  const html = host && key ? fxHtml(kind, key) : null;
  if (!html) return;
  ensureRunnerCss();
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.insertAdjacentHTML('beforeend', html);
  setTimeout(() => host.querySelector(':scope > .sfx')?.remove(), 1800);
}

async function settle() {
  if (st.settling || !st.duel) return;
  st.settling = true;
  const id = st.duel.id;
  const endMs = Date.parse(st.duel.end_at);
  await st.sending;
  const waitMs = endMs + LIVE_DUEL_GRACE_SECONDS * 1000 + 300 - serverNow();
  if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  for (let i = 0; i < 10; i += 1) {
    const s = await fetchState(id);
    if (s && (s.status === 'done' || s.status === 'expired')) {
      st.duel = s;
      return showResults();
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  showToast('error', 'Still adding up the scores. Refresh in a moment.');
}

function showResults() {
  setInRound(false);
  clearInterval(st.tick);
  clearInterval(st.poll);
  const d = st.duel;
  show('ld-results');
  $('ld-results-lanes').innerHTML = buildLanesHtml({
    otherName: d.other?.name,
    mine: Number(d.me?.correct) || 0,
    theirs: Number(d.other?.correct) || 0,
    ghost: Boolean(d.other?.ghost),
    myRunner: st.extras?.extras?.runner,
  });
  $('ld-results-body').innerHTML = buildResultHtml(d);
  practiceEnded({ cue: d.result !== 'won' });
  if (d.result === 'won') {
    celebrate('big', $('ld-results-body'));
    playStoreFx('victory', $('ld-results-body'));
    cue('win');
  }
  // Watch for the other player's rematch request or the new duel.
  if (!d.other?.ghost) {
    st.poll = setInterval(refreshResults, 3000);
  }
}

async function refreshResults() {
  if (!st.duel || (st.duel.status !== 'done' && st.duel.status !== 'expired')) return;
  const s = await fetchState(st.duel.id);
  if (!s) return;
  st.duel = s;
  if (s.rematch_id) {
    clearInterval(st.poll);
    return enterDuel(s.rematch_id);
  }
  $('ld-results-body').innerHTML = buildResultHtml(s);
}

function setupResultActions() {
  $('ld-results').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-rematch]');
    if (!btn || !st.duel) return;
    btn.disabled = true;
    btn.textContent = 'Asking…';
    try {
      const res = await drillApi({ action: 'live_rematch', duel_id: st.duel.id });
      if (res.duel_id) return enterDuel(res.duel_id);
      btn.textContent = 'Waiting for them…';
    } catch (err) {
      showToast('error', err.message);
      btn.disabled = false;
      btn.textContent = 'Rematch';
    }
  });
}

/* -------------------------------------------------------------- Staff */

async function loadStaff() {
  show('ld-staff');
  const { data, error } = await rpc('live_duels_staff', { p_days: 7 });
  $('ld-staff-body').innerHTML = error ? '<p class="ar-dim">Could not load live duels.</p>' : buildStaffHtml(data);
  await loadTournamentStaff();
}

function setupStaffActions() {
  $('ld-staff').addEventListener('change', async (e) => {
    const box = e.target.closest('[data-live-toggle]');
    if (!box) return;
    box.disabled = true;
    const { error } = await rpc('live_duel_set_enabled', { p_enabled: box.checked });
    if (error) showToast('error', error);
    else showToast('success', box.checked ? 'Live duels are on.' : 'Live duels are off. Anyone waiting was taken out of the queue.');
    await loadStaff();
  });
}

/* --------------------------------------------------------------- Init */

function ensureRunnerCss() {
  if (document.getElementById('sfx-style')) return;
  const css = document.createElement('style');
  css.id = 'sfx-style';
  css.textContent = `${STORE_FX_CSS}.ld-runner-skin svg{width:28px;height:28px;display:block}`;
  document.head.appendChild(css);
}

async function initLiveDuelPage() {
  const viewer = await requireAuth(['student', 'teacher', 'admin']);
  if (!viewer) return;
  st.viewer = viewer;
  if (!isSupabaseConfigured()) {
    $('ld-lobby-body').innerHTML = '<p class="ar-dim">Live duels need the online database.</p>';
    show('ld-lobby');
    return;
  }
  st.supabase = await getSupabase();
  try { st.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { st.muted = false; }
  if (viewer.role === 'student') loadStoreExtras().then((x) => { st.extras = x; ensureRunnerCss(); });

  const tournamentDeps = {
    rpc,
    drillApi,
    showToast,
    enabled: () => st.home?.enabled !== false,
    enterDuel: (id) => { pauseTournaments(); enterDuel(id); },
    inDuel: () => Boolean(st.duel),
  };

  if (viewer.role !== 'student') {
    setupTournaments({ ...tournamentDeps, enterDuel: () => {} });
    setupStaffActions();
    await loadStaff();
    return;
  }
  setupLobbyActions();
  setupModeActions();
  setupRoyale({
    rpc,
    drillApi,
    showToast,
    celebrate: () => celebrate('big'),
    enabled: () => st.home?.enabled !== false,
    show,
    back: () => { show('ld-lobby'); setMode('royale'); },
  });
  setupTournaments(tournamentDeps);
  setupRaceActions();
  setupResultActions();

  // Presence and the personal channel are shared with the rest of the site (js/duelPresence.js):
  // invites arrive as a pop-up with Accept / Reject, here and on every other page.
  st.hub = await getDuelHub(viewer);
  if (st.hub) {
    st.hub.blockPopups(() => Boolean(st.duel && st.duel.status === 'live') || royaleBusy());
    st.hub.on('matched', (p) => {
      if (!p.duel_id || st.duel?.id === p.duel_id) return;
      if ((st.duel && st.duel.status === 'live') || royaleBusy()) return;
      st.searching = false;
      clearTimeout(st.searchTimer);
      enterDuel(p.duel_id);
    });
    st.hub.on('tournament_ready', () => {
      if (!st.duel && !royaleBusy()) onTournamentReady();
    });
    st.hub.on('invite', () => {
      if (!st.duel && !st.searching) loadLobby();
    });
    st.hub.on('declined', () => {
      showToast('info', 'They said not now.');
      if (st.duel?.status === 'invited') leaveDuelView();
      else if (!st.duel) loadLobby();
    });
    st.hub.on('cancelled', () => {
      if (!st.duel && !st.searching) loadLobby();
      else if (st.duel?.status === 'invited') leaveDuelView();
    });
    st.hub.on('responded', (p) => {
      if (!p.accept && !st.duel) loadLobby();
    });
    st.hub.watchOnline(onOnline, { live: () => !st.duel && !royaleBusy() });
  }
  // If the list never arrives, stop saying "checking".
  setTimeout(() => {
    if (!st.onlineSeen) {
      st.onlineSeen = true;
      renderMates();
    }
  }, 8000);

  let typing = null;
  $('ld-find').addEventListener('input', (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => st.hub?.findOnline(e.target.value), 300);
  });
  $('ld-mates').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-more-online]');
    if (!btn) return;
    btn.disabled = true;
    st.hub?.moreOnline();
  });
  $('ld-waiting-cancel').addEventListener('click', async () => {
    if (st.duel) await rpc('live_duel_cancel', { p_duel: st.duel.id });
    leaveDuelView();
  });

  const params = new URLSearchParams(window.location.search);
  const duelId = params.get('duel');
  if (duelId) await enterDuel(duelId);
  else if (params.get('royale')) {
    await loadLobby();
    show('ld-lobby');
    if (!(await enterRoyale(params.get('royale')))) setMode('royale');
  } else {
    await loadLobby();
    if (params.get('mode')) setMode(params.get('mode'));
  }

  window.addEventListener('pagehide', () => {
    if (st.searching) rpc('live_duel_leave_queue');
  });
  // Back online or back in view during a race: catch up with the server at once.
  const catchUp = () => {
    if (st.duel?.status === 'live' && document.visibilityState !== 'hidden') resyncState();
  };
  window.addEventListener('online', catchUp);
  document.addEventListener('visibilitychange', catchUp);
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initLiveDuelPage);
}
