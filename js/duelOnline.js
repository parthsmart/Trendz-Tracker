/**
 * Trendz Tracker - who is online for live duels (js/duelOnline.js)
 *
 * Built so that thousands of students can be online together (migration 76):
 *   createHere()        tells the database this student is here (about every 45 seconds), in a
 *                       round, or gone. Moving between pages of the site sends nothing.
 *   createOnlineList()  the list a page shows. It loads from duel_online() and is kept fresh by
 *                       short updates on the duel-online channel, which only pages that show the
 *                       list listen to.
 *
 * Both take their connections as arguments, so tests need no browser and no server.
 */

export const HERE_EVERY_MS = 45_000;
/** Pages that show the list ask sooner: that also flushes updates on a quiet evening. */
export const WATCHING_EVERY_MS = 20_000;
/** A phone browser in the background can be swiped away without a word, so it speaks often... */
export const AWAY_EVERY_MS = 15_000;
/** ...at first. Later, browsers slow the timers of background pages down. */
export const AWAY_FOR_MS = 120_000;
/** A student who comes back within this time (a slow page change) never leaves the list. */
export const LEAVE_GRACE_MS = 3000;
export const PAGE_SIZE = 100;
const RETRY_MS = 60_000;
const HERE_KEY = 'tt.duel.here';
const CLIENT_KEY = 'tt.duel.client';

function readJson(storage, key) {
  try {
    return JSON.parse(storage?.getItem(key)) || null;
  } catch {
    return null;
  }
}

function write(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage full or blocked: the next page just says "here" again.
  }
}

/** A random id for this browser, shared by its tabs. It says nothing about the student. */
export function clientId(storage) {
  let id = null;
  try {
    id = storage?.getItem(CLIENT_KEY);
  } catch {
    id = null;
  }
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    write(storage, CLIENT_KEY, id);
  }
  return id;
}

/**
 * @param {{ call: (state: string) => Promise<{ error?: unknown }>, sendLeft: () => void, me: string,
 *           isBusy?: () => boolean, isAway?: () => boolean, isWatching?: () => boolean, storage?: Storage | null, now?: () => number }} deps
 */
export function createHere({ call, sendLeft, me, isBusy = () => false, isAway = () => false, isWatching = () => false, storage = null, now = Date.now }) {
  let running = false;
  let again = false;
  let retryAt = 0;
  let left = false;
  let last = readJson(storage, HERE_KEY);
  if (last?.me !== me) last = { me, at: 0, state: 'here' };

  const remember = (at, state) => {
    last = { me, at, state };
    write(storage, HERE_KEY, JSON.stringify(last));
  };

  async function tick() {
    if (left) return;
    if (running) {
      again = true;
      return;
    }
    const t = now();
    const state = isBusy() ? 'busy' : isAway() ? 'away' : 'here';
    const every = state === 'away' ? AWAY_EVERY_MS : isWatching() ? WATCHING_EVERY_MS : HERE_EVERY_MS;
    if (t < retryAt || (state === last.state && t - last.at < every)) return;
    running = true;
    let ok = false;
    try {
      ok = !(await call(state))?.error;
    } catch {
      ok = false;
    }
    running = false;
    if (left) return;
    if (ok) remember(t, state);
    else retryAt = now() + RETRY_MS;
    if (again) {
      again = false;
      tick();
    }
  }

  return {
    tick,
    /** The student leaves the site (not: moves to another page of it). */
    leave() {
      if (left) return;
      left = true;
      remember(0, 'here');
      sendLeft();
    },
    /** The page is back (browser Back button), or another tab of mine just closed. */
    back() {
      left = false;
      remember(0, 'here');
      return tick();
    },
  };
}

/**
 * @param {{ rpc: (args: object) => Promise<{ data: any, error: any }>,
 *           cards: (ids: string[]) => Promise<object[]>,
 *           me: string, setTimer?: Function, clearTimer?: Function, random?: () => number }} deps
 *   rpc    calls duel_online();  cards  calls live_duel_online_players() for new arrivals.
 */
export function createOnlineList({ rpc, cards, me, setTimer = setTimeout, clearTimer = clearTimeout, random = Math.random }) {
  const players = new Map(); // id -> player, in list order
  const leaving = new Map(); // id -> timer
  const oldApp = new Map(); // id -> player: students seen only on the old duel-lobby channel
  const listeners = new Set();
  let count = 0;
  let matches = 0;
  let more = false;
  let open = true;
  let search = '';
  let loaded = false;
  let seq = 0;
  let reloadTimer = null;

  const shownOldApp = () => [...oldApp.values()].filter((p) => p && !players.has(p.id)
    && (!search || String(p.display_name).toLowerCase().includes(search.toLowerCase())));

  const snapshot = () => {
    const extra = shownOldApp();
    const list = [...players.values(), ...extra]
      .sort((a, b) => Number(Boolean(b.classmate)) - Number(Boolean(a.classmate)));
    return {
      loaded, search, more, players: list,
      count: Math.max(count + [...oldApp.values()].filter((p) => p && !players.has(p.id)).length, search ? 0 : list.length),
      matches: Math.max(matches + extra.length, list.length),
    };
  };
  const emit = () => {
    const snap = snapshot();
    for (const fn of listeners) {
      try { fn(snap); } catch { /* one listener must not break another */ }
    }
  };

  async function load({ skip = 0 } = {}) {
    const mine = ++seq;
    const limit = skip ? PAGE_SIZE : Math.min(Math.max(players.size, PAGE_SIZE), 200);
    const { data, error } = await rpc({ p_ids: null, p_search: search || null, p_skip: skip, p_limit: limit });
    if (mine !== seq || error || !data) return false;
    if (!skip) players.clear();
    for (const p of data.players || []) if (!leaving.has(p.id)) players.set(p.id, p);
    ({ count, matches, more, open } = data);
    loaded = true;
    emit();
    return true;
  }

  const reloadSoon = (spread) => {
    if (reloadTimer) return;
    reloadTimer = setTimer(() => {
      reloadTimer = null;
      load().catch(() => {});
    }, 500 + random() * spread);
  };

  function remove(id) {
    leaving.delete(id);
    if (players.delete(id)) matches = Math.max(0, matches - 1);
    emit();
  }

  /** One message from the duel-online channel. */
  async function onUpdate(msg = {}) {
    if (!loaded) return;
    if (msg.again || !open) {
      // A rush, or only my own level and centre: read the list again, not all at the same moment.
      if (msg.again || msg.on?.length || msg.off?.some((id) => players.has(id))) reloadSoon(msg.again ? 5000 : 500);
      if (!open) for (const id of msg.off || []) scheduleLeave(id);
      return;
    }
    const busy = new Set(msg.busy || []);
    const fresh = [];
    for (const id of msg.on || []) {
      if (id === me) continue;
      clearTimer(leaving.get(id));
      leaving.delete(id);
      if (!players.has(id)) fresh.push(id);
    }
    for (const id of busy) if (players.has(id)) players.get(id).busy = true;
    for (const id of msg.free || []) if (players.has(id)) players.get(id).busy = false;
    for (const id of msg.off || []) scheduleLeave(id);
    count = Math.max(0, (Number(msg.count) || 0) - 1); // everyone online, minus me
    emit();
    // New arrivals join the list while all of it is on screen; a longer list has "Show more".
    if (fresh.length && !more && !search && players.size + fresh.length <= PAGE_SIZE * 2) {
      const found = await cards(fresh).catch(() => []);
      for (const p of found) if (!players.has(p.id) && !leaving.has(p.id)) players.set(p.id, { ...p, busy: busy.has(p.id) });
      matches = Math.max(matches, players.size);
      emit();
    } else if (fresh.length) {
      if (!search) matches = count;
      more = more || !search;
      emit();
    }
  }

  function scheduleLeave(id) {
    if (!players.has(id) || leaving.has(id)) return;
    leaving.set(id, setTimer(() => remove(id), LEAVE_GRACE_MS));
  }

  return {
    load,
    onUpdate,
    more: () => (more ? load({ skip: players.size }) : Promise.resolve(false)),
    find(text) {
      search = String(text || '').trim();
      return load();
    },
    /** Asks again about the students on screen: in a round, or gone without a message reaching us. */
    async check() {
      const ids = [...players.keys()].slice(0, 500);
      if (!loaded || !ids.length) return;
      const { data, error } = await rpc({ p_ids: ids });
      if (error || !data) return;
      const online = new Set(data.online_ids);
      const busy = new Set(data.busy_ids);
      for (const id of ids) {
        const p = players.get(id);
        if (p && !online.has(id)) scheduleLeave(id);
        else if (p) p.busy = busy.has(id);
      }
      emit();
    },
    /** Students on older Android apps (or a page opened before the update). */
    async setOldApp(ids, busyIds = []) {
      const now = new Set(ids);
      for (const id of [...oldApp.keys()]) if (!now.has(id)) oldApp.delete(id);
      const missing = ids.filter((id) => id !== me && !oldApp.has(id));
      if (missing.length) {
        const found = await cards(missing).catch(() => []);
        for (const id of missing) oldApp.set(id, null);
        for (const p of found) oldApp.set(p.id, p);
      }
      for (const p of oldApp.values()) if (p) p.busy = busyIds.includes(p.id);
      if (loaded) emit();
    },
    /** fn(snapshot) on every change (and now, if loaded). Returns unsubscribe. */
    on(fn) {
      listeners.add(fn);
      if (loaded) fn(snapshot());
      return () => listeners.delete(fn);
    },
    snapshot,
  };
}
