/**
 * Trendz Tracker - "in a round" status for live duel presence (js/roundStatus.js)
 *
 * The live duel "Online now" list tags a student who is in the middle of a round
 * as "In a round" (no category or mode is shared). A round is:
 *   - a practice, test or Memoriad round: noticed here from the student's own
 *     POST to /api/drill, /api/memoriad or /api/weekly-test ('start' / 'rush_start'
 *     begin it, 'submit' / 'rush_submit' end it), so no practice page needs wiring;
 *   - a live duel, ghost race, royale or tournament race: js/liveDuel.js calls
 *     setInRound() itself.
 * A round left without submitting clears itself after ROUND_MAX_MS. Leaving the page
 * ends presence anyway.
 */

export const ROUND_MAX_MS = 15 * 60 * 1000;
const ROUND_APIS = ['/api/drill', '/api/memoriad', '/api/weekly-test'];
const START_ACTIONS = new Set(['start', 'rush_start']);
const END_ACTIONS = new Set(['submit', 'rush_submit']);

let inRound = false;
let timer = null;
const listeners = new Set();

/** 'start', 'end' or null for a request to one of the round APIs. Pure, for tests. */
export function roundChangeFor(url, init) {
  const path = String(url ?? '').replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  if (!ROUND_APIS.includes(path)) return null;
  if (String(init?.method || 'GET').toUpperCase() !== 'POST' || typeof init?.body !== 'string') return null;
  let action = null;
  try {
    action = JSON.parse(init.body)?.action ?? null;
  } catch {
    return null;
  }
  if (START_ACTIONS.has(action)) return 'start';
  if (END_ACTIONS.has(action)) return 'end';
  return null;
}

export function isInRound() {
  return inRound;
}

/** fn(inRound) whenever it changes. Returns unsubscribe. */
export function onRoundChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setInRound(on) {
  const next = Boolean(on);
  clearTimeout(timer);
  timer = next ? setTimeout(() => setInRound(false), ROUND_MAX_MS) : null;
  if (next === inRound) return;
  inRound = next;
  for (const fn of listeners) {
    try { fn(inRound); } catch { /* one listener must not break another */ }
  }
}

let watching = false;

/** Watches the page's own fetch calls for round start / submit. Once per page. */
export function watchRoundRequests(win = typeof window !== 'undefined' ? window : null) {
  if (watching || !win || typeof win.fetch !== 'function') return;
  watching = true;
  const original = win.fetch.bind(win);
  win.fetch = (input, init) => {
    let change = null;
    try {
      change = roundChangeFor(typeof input === 'string' ? input : input?.url, init);
    } catch {
      change = null;
    }
    const p = original(input, init);
    if (change) {
      p.then((res) => {
        if (change === 'start' && res?.ok) setInRound(true);
        if (change === 'end') setInRound(false);
      }).catch(() => {});
    }
    return p;
  };
}
