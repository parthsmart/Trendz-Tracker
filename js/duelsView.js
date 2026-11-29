/**
 * Trendz Tracker - pure builders for the Duels page (js/duelsView.js)
 *
 * The page is one flow, top to bottom:
 *   Play now          live duel and the arena modes (static links in pages/duels.html)
 *   Challenge someone classmates and friends in one picker, each with an online dot.
 *                     Online + live duels on: "Live challenge" (they get the pop-up now).
 *                     Otherwise: "Send challenge", a play-later duel they find in their
 *                     notifications and play when they next sign in.
 *   Your turn         duels waiting for this student, one Play button each
 *   Waiting for them  and Recent results: short collapsed rows, the last 5 with "See all"
 *
 * Every rule that matters (same centre, same level, blocks, the daily limit, who wins)
 * is checked again by the server. These functions only decide what to show.
 */

import { escapeXpHtml as esc, formatXp } from './xpRewards.js';
import { avatarHtml } from './avatars.js';
import { duelPlayHref, duelScore, shortDay } from './arenaView.js';

export const RECENT_LIMIT = 5;
export const DUEL_LENGTHS = Object.freeze([
  { seconds: 60, label: '1 min' },
  { seconds: 120, label: '2 min' },
  { seconds: 180, label: '3 min' },
]);
/** Sections the page can open from a link (#your-turn etc.). */
export const DUEL_SECTIONS = Object.freeze(['play', 'challenge', 'your-turn', 'waiting', 'results']);

const HIDDEN_BY_DEFAULT = new Set(['cancelled', 'declined', 'expired']);

function minutes(seconds) {
  const m = Math.max(1, Math.round((Number(seconds) || 60) / 60));
  return `${m} min`;
}

/** The section a hash points at, or null. */
export function sectionFromHash(hash) {
  const key = String(hash || '').replace(/^#/, '').trim().toLowerCase();
  return DUEL_SECTIONS.includes(key) ? key : null;
}

/**
 * One list of people to challenge.
 * opponents: duel_options().opponents (same centre and level, may include friends)
 * friends:   social_home().friends (same centre, any level)
 * Returns [{ id, name, avatar_path, friend, online, busy, available, reason }],
 * online first, then friends, then by name. Blocked students are left out.
 */
export function buildPeople({ opponents = [], friends = [], blockedIds = [], onlineIds = [], myId = null } = {}) {
  const blocked = new Set(blockedIds || []);
  const online = new Set(onlineIds || []);
  const friendIds = new Set((friends || []).map((f) => f?.id).filter(Boolean));
  const byId = new Map();
  for (const o of opponents || []) {
    if (!o?.id || o.id === myId || blocked.has(o.id)) continue;
    byId.set(o.id, {
      id: o.id,
      name: o.display_name || o.name || 'Student',
      avatar_path: o.avatar_path || null,
      friend: friendIds.has(o.id),
      online: online.has(o.id),
      busy: Boolean(o.busy),
      available: true,
      reason: '',
    });
  }
  for (const f of friends || []) {
    if (!f?.id || f.id === myId || blocked.has(f.id) || byId.has(f.id)) continue;
    byId.set(f.id, {
      id: f.id,
      name: f.name || f.display_name || 'Friend',
      avatar_path: f.avatar_path || null,
      friend: true,
      online: online.has(f.id),
      busy: false,
      available: false,
      reason: f.same_level === false
        ? `Duels are at your own level${f.level ? ` (${f.level})` : ''}.`
        : 'Not open to duels right now.',
    });
  }
  return [...byId.values()].sort((a, b) => Number(b.available) - Number(a.available)
    || Number(b.online) - Number(a.online)
    || Number(b.friend) - Number(a.friend)
    || String(a.name).localeCompare(String(b.name)));
}

/** People matching the filter ('all' | 'friends' | 'online') and search text. */
export function filterPeople(people, filter = 'all', query = '') {
  const q = String(query || '').trim().toLowerCase();
  return (people || []).filter((p) => (filter === 'friends' ? p.friend : filter === 'online' ? p.online : true)
    && (!q || String(p.name).toLowerCase().includes(q)));
}

/**
 * How a challenge to this person goes.
 * Returns { mode: 'live' | 'later' | null, laterOk, note }.
 *   live:  they are online and live duels are on (they get a pop-up right now)
 *   later: a play-later duel (they get a notification)
 */
export function sendPlan(person, { liveOn = true, duelsOn = true, left = 0 } = {}) {
  if (!person) return { mode: null, laterOk: false, note: 'Pick someone to challenge.' };
  if (!person.available) return { mode: null, laterOk: false, note: person.reason || 'Not open to duels right now.' };
  let laterNote = '';
  if (!duelsOn) laterNote = 'Play-later challenges are switched off right now.';
  else if (person.busy) laterNote = `You already have a duel open with ${person.name}.`;
  else if (left <= 0) laterNote = 'You have sent all your challenges for today. Try again tomorrow!';
  const laterOk = !laterNote;
  if (person.online && liveOn) {
    return { mode: 'live', laterOk, note: `${person.name} is online: they get a pop-up and you race right now.` };
  }
  if (laterOk) {
    const who = person.online ? `${person.name} gets` : `${person.name} is offline. They get`;
    return { mode: 'later', laterOk, note: `${who} your challenge in their notifications and can play it any time in the next few days.` };
  }
  return { mode: null, laterOk, note: laterNote };
}

/**
 * Splits my_duels() rows for the page.
 *   yourTurn: open, and I have not started my round
 *   waiting:  open, and I have played (or my round is running)
 *   results:  finished rows; cancelled, declined and expired ones only when showHidden
 */
export function splitDuels(list, { showHidden = false } = {}) {
  const yourTurn = [];
  const waiting = [];
  const results = [];
  let hidden = 0;
  for (const d of Array.isArray(list) ? list : []) {
    if (!d?.id) continue;
    if (d.status === 'open') {
      if (!d.my_started) yourTurn.push(d);
      else waiting.push(d);
    } else if (HIDDEN_BY_DEFAULT.has(d.status)) {
      hidden += 1;
      if (showHidden) results.push(d);
    } else {
      results.push(d);
    }
  }
  const byExpiry = (a, b) => String(a.expires_at || '').localeCompare(String(b.expires_at || ''));
  yourTurn.sort(byExpiry);
  return { yourTurn, waiting, results, hidden };
}

/** Short outcome for a finished duel: { key, text }. */
export function outcomeOf(d) {
  if (d?.status === 'done') {
    if (d.result === 'won') return { key: 'won', text: d.forfeit ? 'Won · they did not play' : 'Won' };
    if (d.result === 'draw') return { key: 'draw', text: 'Draw' };
    return { key: 'lost', text: d.forfeit ? 'Missed · time ran out' : 'Lost' };
  }
  if (d?.status === 'declined') return { key: 'off', text: 'Declined' };
  if (d?.status === 'cancelled') return { key: 'off', text: 'Cancelled' };
  if (d?.status === 'expired') return { key: 'off', text: 'Expired' };
  return { key: 'off', text: '' };
}

function dot(online) {
  return `<span class="dl-dot${online ? ' is-on' : ''}" aria-hidden="true"></span>`;
}

/** The people picker: a list of radio rows. */
export function buildPeopleHtml(people, selectedId = null, urls = new Map()) {
  const list = Array.isArray(people) ? people : [];
  if (!list.length) return '<p class="dl-empty">Nobody matches. Try another filter.</p>';
  return `<ul class="dl-people" role="radiogroup" aria-label="Who to challenge">${list.map((p) => {
    const on = p.id === selectedId;
    const tags = [
      p.friend ? '<span class="dl-tag is-friend">Friend</span>' : '',
      p.busy && p.available ? '<span class="dl-tag">Duel open</span>' : '',
    ].join('');
    const sub = !p.available ? esc(p.reason) : p.online ? 'Online now' : 'Offline';
    return `<li><button type="button" role="radio" aria-checked="${on}" class="dl-person${on ? ' is-on' : ''}${p.available ? '' : ' is-off'}" data-person="${esc(p.id)}">`
      + `<span class="dl-av">${avatarHtml(urls.get(p.avatar_path) || null, p.name, 32)}${dot(p.online)}</span>`
      + `<span class="dl-who"><b>${esc(p.name)}</b><small>${sub}</small></span>${tags}</button></li>`;
  }).join('')}</ul>`;
}

/** Practice, length and the send buttons for the chosen person. */
export function buildSendHtml(person, plan, { categories = [], seconds = 60, categoryId = '', left = 0, limit = 3 } = {}) {
  if (!person) return '<p class="dl-hint">Pick a classmate or friend above.</p>';
  const cats = Array.isArray(categories) ? categories : [];
  const live = plan.mode === 'live';
  const laterFields = plan.laterOk
    ? '<div class="dl-fields">'
      + `<label>Practice<select name="category">${cats.map((c) => `<option value="${esc(c.id)}"${String(c.id) === String(categoryId) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`
      + `<fieldset class="dl-len"><legend>Length</legend>${DUEL_LENGTHS.map((l) => `<label><input type="radio" name="seconds" value="${l.seconds}"${Number(seconds) === l.seconds ? ' checked' : ''}/><span>${l.label}</span></label>`).join('')}</fieldset>`
      + '</div>'
    : '';
  const buttons = [];
  if (live) buttons.push(`<button type="button" class="btn btn-primary" data-send="live">⚡ Live challenge ${esc(person.name)}</button>`);
  if (plan.laterOk && cats.length) {
    buttons.push(`<button type="button" class="btn ${live ? 'btn-outline' : 'btn-primary'}" data-send="later">📨 ${live ? 'Send a play-later challenge' : `Send challenge to ${esc(person.name)}`}</button>`);
  }
  const liveNote = live ? '<p class="dl-hint">Live races are 1 minute, on a practice type picked for your level.</p>' : '';
  return `<p class="dl-plan${plan.mode ? '' : ' is-off'}">${dot(person.online)} ${esc(plan.note)}</p>`
    + liveNote
    + (plan.laterOk && live ? '<p class="dl-hint">Or send a play-later challenge to play in your own time:</p>' : '')
    + laterFields
    + (buttons.length ? `<div class="dl-send">${buttons.join('')}</div>` : '')
    + `<p class="dl-hint">You can send ${formatXp(Math.max(0, left))} of ${formatXp(limit)} play-later challenges today. Same questions for both; correct answers win, time only breaks a tie.</p>`;
}

function rowHead(d, urls) {
  return `${avatarHtml(urls.get(d.other_avatar) || null, d.other_name, 30)}`
    + `<span class="dl-row-main"><b>${esc(d.other_name || 'Classmate')}</b>`
    + `<small>${esc(d.category_name || 'Basics')} · ${minutes(d.seconds)}</small></span>`;
}

/** "Your turn": one row per duel waiting for me. */
export function buildYourTurnHtml(list, urls = new Map()) {
  if (!list?.length) {
    return '<div class="dl-empty-state"><span aria-hidden="true">🎉</span><p><b>You are all caught up.</b> No challenges are waiting for you. Send one below or start a live duel.</p></div>';
  }
  return `<ul class="dl-rows">${list.map((d) => {
    const mine = d.role === 'challenger';
    const line = d.other_done ? 'They have played: your turn!' : (mine ? 'You challenged them: play your round' : 'Challenged you');
    const decline = !d.other_done
      ? `<button type="button" class="btn btn-ghost btn-sm" data-duel-cancel="${esc(d.id)}">${mine ? 'Cancel' : 'Decline'}</button>`
      : '';
    return `<li class="dl-row is-turn">${rowHead(d, urls)}`
      + `<span class="dl-row-meta"><small>${esc(line)}</small><small>Until ${esc(shortDay(d.expires_at))}</small></span>`
      + `<span class="dl-row-act"><a class="btn btn-primary btn-sm" href="${esc(duelPlayHref(d))}">⚔️ Play</a>${decline}</span></li>`;
  }).join('')}</ul>`;
}

/** "Waiting for them": duels I have played. */
export function buildWaitingHtml(list, urls = new Map(), showAll = false) {
  if (!list?.length) return '<p class="dl-empty">Nothing waiting. Challenges you have played show up here until they play.</p>';
  const shown = showAll ? list : list.slice(0, RECENT_LIMIT);
  const rows = shown.map((d) => {
    const status = d.my_done ? (d.other_done ? 'Working out the result…' : `Until ${shortDay(d.expires_at)}`) : 'Your round is running';
    return `<li class="dl-row">${rowHead(d, urls)}`
      + `<span class="dl-row-meta"><small>You <b class="num">${duelScore(d.my_correct, d.my_total)}</b></small><small>${esc(status)}</small></span></li>`;
  }).join('');
  const more = !showAll && list.length > RECENT_LIMIT ? `<button type="button" class="btn btn-ghost btn-sm dl-more" data-see-all="waiting">See all ${formatXp(list.length)}</button>` : '';
  return `<ul class="dl-rows">${rows}</ul>${more}`;
}

/** "Recent results": finished duels, newest first. */
export function buildResultsHtml(list, urls = new Map(), { showAll = false, hidden = 0, showHidden = false } = {}) {
  const toggle = hidden
    ? `<label class="dl-toggle"><input type="checkbox" data-show-hidden${showHidden ? ' checked' : ''}/> Show cancelled and expired (${formatXp(hidden)})</label>`
    : '';
  if (!list?.length) return `<p class="dl-empty">No results yet. Your first duel result will show up here.</p>${toggle}`;
  const shown = showAll ? list : list.slice(0, RECENT_LIMIT);
  const rows = shown.map((d) => {
    const o = outcomeOf(d);
    const score = d.status === 'done'
      ? `<small>You <b class="num">${duelScore(d.my_correct, d.my_total)}</b> · Them <b class="num">${duelScore(d.other_correct, d.other_total)}</b></small>`
      : '<small>Not played</small>';
    return `<li class="dl-row is-${o.key}">${rowHead(d, urls)}`
      + `<span class="dl-row-meta">${score}<small>${esc(shortDay(d.created_at))}</small></span>`
      + `<span class="dl-pill is-${o.key}">${esc(o.text)}</span></li>`;
  }).join('');
  const more = !showAll && list.length > RECENT_LIMIT ? `<button type="button" class="btn btn-ghost btn-sm dl-more" data-see-all="results">See all ${formatXp(list.length)}</button>` : '';
  return `<ul class="dl-rows">${rows}</ul>${more}${toggle}`;
}

export { duelNotificationItems } from './duelNotifications.js';
