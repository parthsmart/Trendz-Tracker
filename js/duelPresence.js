/**
 * Trendz Tracker - live duel presence and challenge pop-up (js/duelPresence.js)
 *
 * Started once per page for signed-in students (js/guard.js). It:
 *   - marks the student online with duel_lobby() about every 90 seconds (migration 75),
 *     so a student counts as online on any page of the site, not only the duel pages.
 *     There is no shared presence channel: with thousands of students each page change
 *     would be sent to every other student;
 *   - listens on the student's own `duel-user:<id>` channel and, when someone
 *     challenges them personally, shows a pop-up with Accept / Reject. Quick-match
 *     searches never send these, so they never pop up.
 *
 * The live duel page and the home card subscribe here (on / watchLobby) instead
 * of opening their own copies.
 */

import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { showToast } from './toast.js';
import { isInRound, onRoundChange, watchRoundRequests } from './roundStatus.js';

const LOBBY_URL = '/pages/live-duel.html';
const STYLE_ID = 'tt-duel-pop-styles';

/** A student counts as online for 150 s after a beat (duel_lobby, migration 75). */
export const BEAT_MS = 90_000;
const LOBBY_TICK_MS = 5000;
const FIRST_BEAT_DELAY_MS = 3000;
const RETRY_MS = 60_000;
const BEAT_KEY = 'tt.lobby.beat';

let hubPromise = null;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeSessionStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * "I am here" beats and the online list, both through duel_lobby().
 * One request does both jobs, nothing is sent while the page is hidden, and moving
 * between pages does not send another beat until the last one is BEAT_MS old.
 * Only "busy" is shared about a round, never its category or mode.
 * @param {{ call: Function, me: string, isBusy?: Function, isHidden?: Function,
 *           storage?: { getItem: Function, setItem: Function } | null, now?: Function }} deps
 */
export function createLobby({ call, me, isBusy = () => false, isHidden = () => false, storage = null, now = Date.now }) {
  const watchers = new Set();
  let running = false;
  let again = false;
  let retryAt = 0;

  let last = { me: null, at: 0, busy: false };
  try {
    last = JSON.parse(storage?.getItem(BEAT_KEY)) || last;
  } catch {
    // Unreadable: beat again.
  }
  if (last.me !== me) last = { me, at: 0, busy: false };

  async function tick() {
    if (running) {
      again = true;
      return;
    }
    const t = now();
    if (isHidden() || t < retryAt) return;
    const busy = Boolean(isBusy());
    const due = [...watchers].filter((w) => t - w.at >= w.everyMs && w.when());
    if (!due.length && busy === last.busy && t - last.at < BEAT_MS) return;

    running = true;
    const ids = [...new Set(due.flatMap((w) => (w.ids ? w.ids() : [])))];
    const args = { p_busy: busy, p_list: due.some((w) => !w.ids), p_ids: ids.length ? ids.slice(0, 300) : null };
    for (const w of due) w.at = t;
    let data = null;
    try {
      const res = await call(args);
      data = res?.error ? null : res?.data;
    } catch {
      data = null;
    }
    running = false;
    if (data) {
      last = { me, at: t, busy };
      try {
        storage?.setItem(BEAT_KEY, JSON.stringify(last));
      } catch {
        // Storage full or blocked: the next page just beats again.
      }
      const seen = { count: Number(data.count) || 0, players: data.players || [], onlineIds: data.online_ids || [] };
      for (const w of due) {
        if (!watchers.has(w)) continue;
        try { w.fn(seen); } catch { /* one watcher must not break another */ }
      }
    } else {
      retryAt = now() + RETRY_MS;
    }
    if (again) {
      again = false;
      tick();
    }
  }

  return {
    tick,
    /**
     * fn({ count, players, onlineIds }) now and about every `everyMs`.
     * With `ids` (a function returning student ids) only onlineIds is filled: which of them
     * are online. Without it, count and players are: everyone I may duel, at most 50 listed.
     * `when` can pause the watcher. Returns unsubscribe.
     */
    watch(fn, { everyMs = 60_000, ids = null, when = () => true } = {}) {
      const w = { fn, everyMs, ids, when, at: -Infinity };
      watchers.add(w);
      tick();
      return () => watchers.delete(w);
    },
  };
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

  const lobby = createLobby({
    call: (args) => supabase.rpc('duel_lobby', args),
    me: viewer.id,
    isBusy: isInRound,
    isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
    storage: safeSessionStorage(),
  });
  // A page that shows the list asks for it straight away, and that already marks me online.
  setTimeout(() => {
    lobby.tick();
    setInterval(lobby.tick, LOBBY_TICK_MS);
  }, FIRST_BEAT_DELAY_MS);
  onRoundChange(lobby.tick);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', lobby.tick);

  return {
    supabase,
    /** Subscribe to a duel-user event (invite, cancelled, declined, matched, responded). Returns unsubscribe. */
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    /** Who is online, now and every `everyMs`: see createLobby().watch. Returns unsubscribe. */
    watchLobby: lobby.watch,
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
