/**
 * Trendz Tracker - live duel presence and challenge pop-up (js/duelPresence.js)
 *
 * Started once per page for signed-in students (js/guard.js). It:
 *   - tells the database that the student is here, on any page of the site, and when they
 *     leave it (js/duelOnline.js, migration 76). Until every student has the new Android app
 *     it also joins the shared `duel-lobby` channel (switch old_app_lobby);
 *   - listens on the student's own `duel-user:<id>` channel and, when someone
 *     challenges them personally, shows a pop-up with Accept / Reject. Quick-match
 *     searches never send these, so they never pop up.
 *
 * The live duel page and the home card subscribe here (on / watchOnline / watchIds) instead
 * of opening their own copies of these channels.
 */

import { getSupabase } from './supabaseClient.js';
import { SUPABASE_CONFIG, isSupabaseConfigured } from './config.js';
import { AWAY_FOR_MS, clientId, createHere, createOnlineList, HERE_EVERY_MS, WATCHING_EVERY_MS } from './duelOnline.js';
import { isFeatureVisible, loadFeatureFlags } from './featureFlags.js';
import { showToast } from './toast.js';
import { isInRound, onRoundChange, watchRoundRequests } from './roundStatus.js';

const LOBBY_URL = '/pages/live-duel.html';
const STYLE_ID = 'tt-duel-pop-styles';
const TICK_MS = 5000;

let hubPromise = null;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Students on the shared duel-lobby channel who are not known to duel_here(): older Android
 * apps, or a page opened before the update. Newer clients mark themselves with v: 2.
 */
export function oldAppIds(state, meId) {
  const ids = [];
  const busy = [];
  for (const [id, metas] of Object.entries(state || {})) {
    if (!id || id === meId || !Array.isArray(metas)) continue;
    const old = metas.filter((m) => m && !(m.v >= 2));
    if (!old.length) continue;
    ids.push(id);
    if (old.some((m) => m.busy === true)) busy.push(id);
  }
  return { ids, busy };
}

function safeStorage(name) {
  try {
    return window[name];
  } catch {
    return null;
  }
}

async function currentToken(supabase) {
  try {
    return (await supabase.auth.getSession())?.data?.session?.access_token || null;
  } catch {
    return null;
  }
}

/** "I left", sent while the page closes: only a keepalive request survives that. */
function sendLeft(client, token) {
  if (!token) return;
  try {
    fetch(`${SUPABASE_CONFIG.url}/rest/v1/rpc/duel_here`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_CONFIG.anonKey, Authorization: `Bearer ${token}` },
      body: JSON.stringify({ p_client: client, p_state: 'left' }),
    }).catch(() => {});
  } catch {
    // Not possible in this browser: the student is dropped 75 seconds after the last beat.
  }
}

/**
 * Calls leave() when the student leaves the site, not when they move to another page of it.
 * The Navigation API sees every way of moving; where it is missing, clicks on links do.
 */
export function onLeavingSite({ leave, back, win = window }) {
  let movingUntil = 0;
  const toward = (href) => {
    let inside = false;
    try {
      const url = new URL(href, win.location.href);
      inside = url.origin === win.location.origin && url.pathname.startsWith('/pages/');
    } catch {
      inside = false;
    }
    movingUntil = inside ? Date.now() + 10_000 : 0;
  };
  if (win.navigation?.addEventListener) {
    win.navigation.addEventListener('navigate', (e) => {
      if (e.destination?.sameDocument || e.downloadRequest) return; // the page stays
      toward(e.destination?.url);
    });
  } else {
    win.document.addEventListener('click', (e) => {
      const a = e.target?.closest?.('a[href]');
      if (!a || e.defaultPrevented || a.target === '_blank' || a.hasAttribute('download') || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (a.pathname === win.location.pathname && a.hash) return;
      toward(a.href);
    });
  }
  win.addEventListener('pagehide', () => {
    if (Date.now() > movingUntil) leave();
  });
  win.addEventListener('pageshow', (e) => {
    if (e.persisted) back();
  });
}

/** Pop-up HTML for a personal challenge. */
export function buildDuelPopupHtml(invite, secondsLeftNow = null) {
  const from = esc(invite?.from_name || 'A student');
  const cat = invite?.category_name ? ` · ${esc(invite.category_name)}` : '';
  const left = Number.isFinite(secondsLeftNow) ? `<span class="tt-dp-left num">${Math.max(0, Math.ceil(secondsLeftNow))}s</span>` : '';
  return `
    <div class="tt-dp-ic" aria-hidden="true">⚔️</div>
    <div class="tt-dp-text">
      <strong id="tt-dp-title">${from} challenges you!</strong>
      <span>Live duel${cat} ${left}</span>
    </div>
    <div class="tt-dp-actions">
      <button type="button" class="tt-dp-accept" data-dp="accept">Accept</button>
      <button type="button" class="tt-dp-reject" data-dp="reject">Reject</button>
    </div>`;
}

/** Pop-up on other pages when a tournament match is ready to check in. */
export function buildTournamentPopupHtml() {
  return `
    <div class="tt-dp-ic" aria-hidden="true">🏆</div>
    <div class="tt-dp-text">
      <strong id="tt-dp-title">Your tournament match is ready!</strong>
      <span>Check in within 3 minutes or you forfeit.</span>
    </div>
    <div class="tt-dp-actions">
      <a class="tt-dp-accept" href="${LOBBY_URL}?mode=tourney">Check in</a>
      <button type="button" class="tt-dp-reject" data-dp="later">Later</button>
    </div>`;
}

function ensureStyles(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.tt-dp { position: fixed; z-index: 10050; right: 20px; bottom: 20px; width: min(380px, calc(100vw - 24px));
  display: grid; grid-template-columns: auto 1fr; gap: 10px 12px; align-items: center; padding: 14px 16px;
  border-radius: 16px; color: #fff; background: linear-gradient(135deg, #1E1B4B 0%, #312E81 60%, #4338CA 100%);
  box-shadow: 0 18px 40px rgba(30, 27, 75, .35); animation: tt-dp-in .25s ease-out; }
.tt-dp-ic { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; font-size: 22px; background: rgba(255,255,255,.12); }
.tt-dp-text { display: grid; gap: 2px; min-width: 0; }
.tt-dp-text strong { font-size: 15px; }
.tt-dp-text span { font-size: 13px; color: rgba(255,255,255,.78); }
.tt-dp-left { margin-left: 4px; padding: 1px 7px; border-radius: 999px; background: rgba(255,255,255,.16); color: #fff; font-weight: 700; }
.tt-dp-actions { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.tt-dp-actions button { border: 0; border-radius: 10px; padding: 10px 12px; font: inherit; font-weight: 800; cursor: pointer; }
.tt-dp-accept { background: #FACC15; color: #1E1B4B; }
.tt-dp-accept:hover { background: #FDE047; }
.tt-dp-reject { background: rgba(255,255,255,.14); color: #fff; }
.tt-dp-reject:hover { background: rgba(255,255,255,.22); }
.tt-dp button:disabled { opacity: .6; cursor: default; }
@keyframes tt-dp-in { from { transform: translateY(16px); opacity: 0; } to { transform: none; opacity: 1; } }
@media (max-width: 640px) { .tt-dp { right: 12px; left: 12px; bottom: 12px; width: auto; } }
@media (prefers-reduced-motion: reduce) { .tt-dp { animation: none; } }`;
  doc.head.appendChild(style);
}

async function createHub(viewer) {
  const supabase = await getSupabase();
  if (!supabase?.channel) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const t = data?.session?.access_token;
    if (t) await supabase.realtime.setAuth(t);
  } catch {
    // Without a token the private channels refuse the join.
  }

  const listeners = new Map(); // event -> Set(fn)
  let popupsBlocked = () => false;
  const popups = new Map(); // duel id -> { el, timer }

  const emit = (event, payload) => {
    for (const fn of listeners.get(event) || []) {
      try { fn(payload); } catch { /* one listener must not break another */ }
    }
  };

  const closePopup = (id) => {
    const p = popups.get(id);
    if (!p) return;
    clearInterval(p.timer);
    p.el.remove();
    popups.delete(id);
  };

  const showPopup = (invite) => {
    const id = invite?.duel_id;
    if (!id || popups.has(id) || popupsBlocked() || typeof document === 'undefined') return;
    ensureStyles(document);
    const el = document.createElement('div');
    el.className = 'tt-dp';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-labelledby', 'tt-dp-title');
    el.dataset.duel = id;
    const expires = invite.expires_at ? new Date(invite.expires_at).getTime() : Date.now() + 60_000;
    const paint = () => {
      const left = (expires - Date.now()) / 1000;
      if (left <= 0) return closePopup(id);
      const busy = el.querySelector('button:disabled');
      if (!busy) el.innerHTML = buildDuelPopupHtml(invite, left);
    };
    paint();
    el.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-dp]');
      if (!btn) return;
      const accept = btn.dataset.dp === 'accept';
      el.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      btn.textContent = accept ? 'Joining…' : 'Rejecting…';
      try {
        const { data, error } = await supabase.rpc('live_duel_respond', { p_duel: id, p_accept: accept });
        closePopup(id);
        emit('responded', { duel_id: id, accept, ok: !error && data?.ok });
        if (accept && !error && data?.ok) window.location.href = `${LOBBY_URL}?duel=${encodeURIComponent(id)}`;
        else if (accept) showToast('info', data?.error || 'That challenge has ended.');
      } catch {
        closePopup(id);
      }
    });
    document.body.appendChild(el);
    popups.set(id, { el, timer: setInterval(paint, 1000) });
    el.querySelector('.tt-dp-accept')?.focus({ preventScroll: true });
  };

  const user = supabase.channel(`duel-user:${viewer.id}`, { config: { private: true } });
  const showTournamentPopup = (payload) => {
    const id = `tourney:${payload?.match_id || ''}`;
    if (popups.has(id) || typeof document === 'undefined') return;
    if (typeof location !== 'undefined' && location.pathname.startsWith(LOBBY_URL)) return; // the page shows its own card
    ensureStyles(document);
    const el = document.createElement('div');
    el.className = 'tt-dp';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-labelledby', 'tt-dp-title');
    el.innerHTML = buildTournamentPopupHtml();
    el.addEventListener('click', (e) => { if (e.target.closest('[data-dp="later"]')) closePopup(id); });
    document.body.appendChild(el);
    popups.set(id, { el, timer: setTimeout(() => closePopup(id), 180_000) });
  };

  for (const event of ['invite', 'cancelled', 'declined', 'matched', 'tournament_ready']) {
    user.on('broadcast', { event }, (msg) => {
      const payload = msg?.payload || {};
      if (event === 'invite') showPopup(payload);
      if (event === 'tournament_ready') showTournamentPopup(payload);
      if (event === 'cancelled') closePopup(payload.duel_id);
      emit(event, payload);
    });
  }
  user.subscribe();

  /* ---- I am here (js/duelOnline.js) ---- */

  let watching = 0; // lists on this page that are kept live right now
  let hiddenAt = Date.now();
  const onPhone = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const client = clientId(safeStorage('localStorage'));
  const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('tt-duel-tabs') : null;
  const here = createHere({
    call: (state) => supabase.rpc('duel_here', { p_client: client, p_state: state }),
    sendLeft: () => {
      sendLeft(client, accessToken);
      tabs?.postMessage('left');
    },
    me: viewer.id,
    isBusy: isInRound,
    isAway: () => onPhone && document.visibilityState === 'hidden' && Date.now() - hiddenAt < AWAY_FOR_MS,
    isWatching: () => watching > 0 && document.visibilityState !== 'hidden',
    storage: safeStorage('sessionStorage'),
  });
  let accessToken = await currentToken(supabase);
  supabase.auth.onAuthStateChange?.((event, session) => {
    if (event === 'SIGNED_OUT') here.leave();
    accessToken = session?.access_token || null;
  });
  here.tick();
  setInterval(here.tick, TICK_MS);
  onRoundChange(here.tick);
  document.addEventListener('visibilitychange', () => {
    hiddenAt = Date.now();
    here.tick();
  });
  onLeavingSite({ leave: here.leave, back: here.back });
  // Another tab of mine closed and said "left", but I am still here.
  if (tabs) tabs.onmessage = () => setTimeout(here.back, 1000);

  /* ---- Who is online ---- */

  const list = createOnlineList({
    rpc: (args) => supabase.rpc('duel_online', args),
    cards: async (ids) => {
      const parts = [];
      for (let i = 0; i < ids.length; i += 300) {
        parts.push(supabase.rpc('live_duel_online_players', { p_ids: ids.slice(i, i + 300) }));
      }
      return (await Promise.all(parts)).flatMap(({ data }) => (Array.isArray(data) ? data : []));
    },
    me: viewer.id,
  });
  const watchers = new Set(); // { live: () => boolean, onIds }
  let updates = null;
  let checkedAt = 0;
  let asked = false;

  const keepFresh = () => {
    if (!watchers.size || document.visibilityState === 'hidden') return;
    const live = [...watchers].some((w) => w.live());
    watching = live ? 1 : 0;
    if (live && !updates) {
      // Every (re)connection reads the list again: updates sent in between are lost.
      updates = supabase.channel('duel-online', { config: { private: true } })
        .on('broadcast', { event: 'online' }, ({ payload }) => {
          list.onUpdate(payload).catch(() => {});
          for (const w of watchers) w.onIds?.(payload || {});
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') refresh();
        });
    } else if (!live && updates) {
      supabase.removeChannel(updates);
      updates = null;
    }
    if (Date.now() - checkedAt >= (live ? WATCHING_EVERY_MS : HERE_EVERY_MS)) refresh({ light: live });
  };
  const refresh = ({ light = false } = {}) => {
    checkedAt = Date.now();
    asked = true;
    for (const w of watchers) w.refresh?.();
    if ([...watchers].some((w) => !w.refresh)) (light ? list.check() : list.load()).catch(() => {});
  };
  const watch = (w) => {
    watchers.add(w);
    if (updates || !w.live()) {
      refresh();
    } else {
      // The list is read once duel-online is connected, so nothing falls in between.
      asked = false;
      checkedAt = Date.now();
      setTimeout(() => { if (!asked) refresh(); }, 1500);
    }
    keepFresh();
    return () => watchers.delete(w);
  };
  setInterval(keepFresh, TICK_MS);
  document.addEventListener('visibilitychange', keepFresh);

  /* ---- Older Android apps: the shared presence channel ---- */

  loadFeatureFlags().catch(() => null).then(() => {
    if (!isFeatureVisible('old_app_lobby', viewer)) return;
    const lobby = supabase.channel('duel-lobby', { config: { private: true, presence: { key: viewer.id } } });
    lobby.on('presence', { event: 'sync' }, () => {
      const { ids, busy } = oldAppIds(lobby.presenceState(), viewer.id);
      list.setOldApp(ids, busy).catch(() => {});
      for (const w of watchers) w.onOldApp?.(ids);
    });
    // Only "busy" is shared about a round, never its category or mode.
    let joined = false;
    const track = () => {
      if (!joined) return;
      const where = typeof location !== 'undefined' ? location.pathname : '';
      lobby.track({ id: viewer.id, at: Date.now(), where, busy: isInRound(), v: 2 }).catch(() => {});
    };
    lobby.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        joined = true;
        track();
      }
    });
    onRoundChange(track);
  });

  return {
    supabase,
    /** Subscribe to a duel-user event (invite, cancelled, declined, matched, responded). Returns unsubscribe. */
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    /**
     * fn(snapshot) whenever Online now changes: { loaded, count, matches, more, players, search }.
     * `live` says whether changes should arrive at once (a list is open) or every 45 seconds.
     */
    watchOnline(fn, { live = () => true } = {}) {
      const off = list.on(fn);
      const unwatch = watch({ live });
      return () => { off(); unwatch(); };
    },
    moreOnline: list.more,
    findOnline: list.find,
    refreshLive: keepFresh,
    /** fn(ids online, out of those `ids()` returns), now and on every change. */
    watchIds(ids, fn) {
      const online = new Set();
      let oldApp = [];
      const tell = () => fn([...new Set([...online, ...oldApp])]);
      return watch({
        live: () => true,
        async refresh() {
          const { data, error } = await supabase.rpc('duel_online', { p_ids: ids().slice(0, 500) });
          if (error || !data) return;
          online.clear();
          for (const id of data.online_ids) online.add(id);
          tell();
        },
        onIds(msg) {
          if (msg.again) return;
          for (const id of msg.on || []) online.add(id);
          for (const id of msg.off || []) online.delete(id);
          if (msg.on?.length || msg.off?.length) tell();
        },
        onOldApp(list) {
          oldApp = list;
          tell();
        },
      });
    },
    /** The duel page hides pop-ups while a race is on screen. */
    blockPopups(fn) { popupsBlocked = typeof fn === 'function' ? fn : () => Boolean(fn); },
    closePopup,
    showPopup,
  };
}

/** Starts presence and pop-ups for a signed-in student, once per page. Resolves to the hub or null. */
export function startDuelPresence(viewer) {
  if (hubPromise) return hubPromise;
  if (!viewer?.id || viewer.role !== 'student' || !isSupabaseConfigured()) return Promise.resolve(null);
  watchRoundRequests();
  hubPromise = createHub(viewer).catch(() => null);
  return hubPromise;
}

/** The running hub, starting it if needed. */
export function getDuelHub(viewer) {
  return hubPromise || startDuelPresence(viewer);
}
