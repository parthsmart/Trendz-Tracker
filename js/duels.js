/**
 * Trendz Tracker - Duels page (js/duels.js, pages/duels.html)
 *
 * One flow: Play now, Challenge someone (classmates and friends with online dots),
 * Your turn, Waiting for them, Recent results. Pure HTML builders are in
 * js/duelsView.js. Online dots come from the duel-lobby presence hub
 * (js/duelPresence.js), so they change while the page is open.
 *
 * Sending:
 *   online and live duels on  -> live_invite (they get the pop-up; we open the race)
 *   otherwise                 -> duel_create, a play-later duel with the chosen
 *                                practice and length; it shows in their notifications.
 * The server checks centre, level, blocks and the daily limit every time.
 */

import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { getSupabase } from './supabaseClient.js';
import { isSupabaseConfigured } from './config.js';
import { ensureXpStyles } from './xpRewards.js';
import { ensureAvatarStyles, signAvatarUrls } from './avatars.js';
import { celebrate } from './motion.js';
import { getDuelHub } from './duelPresence.js';
import { isFeatureVisible } from './featureFlags.js';
import { clearNotificationsCache } from './notificationBadge.js';
import {
  buildPeople,
  buildPeopleHtml,
  buildResultsHtml,
  buildSendHtml,
  buildWaitingHtml,
  buildYourTurnHtml,
  filterPeople,
  sectionFromHash,
  sendPlan,
  splitDuels,
} from './duelsView.js';

const $ = (id) => document.getElementById(id);

const st = {
  viewer: null,
  options: null, // duel_options()
  social: null, // social_home()
  duels: [], // my_duels()
  online: new Set(),
  urls: new Map(),
  people: [],
  filter: 'all',
  query: '',
  selected: null,
  categoryId: '',
  seconds: 60,
  showAll: { waiting: false, results: false },
  showHidden: false,
  sending: false,
};

async function rpc(name, args = {}) {
  try {
    const supabase = await getSupabase();
    if (!supabase) return { data: null, error: 'The database is not connected.' };
    const { data, error } = await supabase.rpc(name, args);
    if (error) return { data: null, error: error.message || 'Something went wrong.' };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err?.message || 'Something went wrong.' };
  }
}

async function drillApi(body) {
  if (!isSupabaseConfigured()) throw new Error('Duels need the online database.');
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  const resp = await fetch('/api/drill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || 'Something went wrong.');
  return json;
}

function flags() {
  return {
    liveOn: isFeatureVisible('live_duels', st.viewer),
    duelsOn: isFeatureVisible('duels', st.viewer),
  };
}

function left() {
  const o = st.options || {};
  return Math.max(0, Number(o.daily_limit ?? 3) - Number(o.created_today ?? 0));
}

/* ------------------------------------------------------------ Picker */

function rebuildPeople() {
  const friendsOn = isFeatureVisible('friends_feed', st.viewer) && st.social?.ok !== false && st.social?.enabled?.friends !== false;
  st.people = buildPeople({
    opponents: st.options?.opponents || [],
    friends: friendsOn ? st.social?.friends || [] : [],
    blockedIds: (st.social?.blocked || []).map((b) => b.id),
    onlineIds: [...st.online],
    myId: st.viewer?.id,
  });
}

function selectedPerson() {
  return st.people.find((p) => p.id === st.selected) || null;
}

function paintPicker() {
  const list = filterPeople(st.people, st.filter, st.query);
  $('dl-people').innerHTML = st.options
    ? (st.people.length ? buildPeopleHtml(list, st.selected, st.urls) : '<p class="dl-empty">There is nobody at your level in your centre to duel yet. Try a live duel or a ghost race above.</p>')
    : '<p class="dl-empty">Could not load your classmates. Refresh to try again.</p>';
  paintSend();
}

function paintSend() {
  const person = selectedPerson();
  const plan = sendPlan(person, { ...flags(), left: left() });
  const cats = st.options?.categories || [];
  if (!st.categoryId && cats.length) st.categoryId = String(cats[0].id);
  $('dl-send').innerHTML = buildSendHtml(person, plan, {
    categories: cats,
    seconds: st.seconds,
    categoryId: st.categoryId,
    left: left(),
    limit: Number(st.options?.daily_limit ?? 3),
  });
}

/* ------------------------------------------------------------- Lists */

function paintLists() {
  const { yourTurn, waiting, results, hidden } = splitDuels(st.duels, { showHidden: st.showHidden });
  $('dl-turn').innerHTML = buildYourTurnHtml(yourTurn, st.urls);
  $('dl-wait').innerHTML = buildWaitingHtml(waiting, st.urls, st.showAll.waiting);
  $('dl-results').innerHTML = buildResultsHtml(results, st.urls, { showAll: st.showAll.results, hidden, showHidden: st.showHidden });
  $('dl-turn-count').textContent = yourTurn.length ? String(yourTurn.length) : '';
  $('dl-wait-count').textContent = waiting.length ? String(waiting.length) : '';
  $('dl-results-count').textContent = results.length ? String(results.length) : '';
}

async function loadAll() {
  const [options, social, duels] = await Promise.all([
    rpc('duel_options'),
    isFeatureVisible('friends_feed', st.viewer) ? rpc('social_home') : Promise.resolve({ data: null }),
    rpc('my_duels'),
  ]);
  st.options = options.error ? null : options.data || null;
  st.social = social.data || null;
  st.duels = Array.isArray(duels.data) ? duels.data : [];
  if (duels.error) $('dl-turn').innerHTML = '<p class="dl-empty">Could not load your duels. Refresh to try again.</p>';
  rebuildPeople();
  const paths = [...st.people.map((p) => p.avatar_path), ...st.duels.map((d) => d.other_avatar)].filter(Boolean);
  st.urls = await signAvatarUrls([...new Set(paths)]).catch(() => new Map());
  paintPicker();
  if (!duels.error) paintLists();
}

async function reloadDuels() {
  const [options, duels] = await Promise.all([rpc('duel_options'), rpc('my_duels')]);
  if (!options.error) st.options = options.data || st.options;
  if (!duels.error) st.duels = Array.isArray(duels.data) ? duels.data : st.duels;
  const missing = st.duels.map((d) => d.other_avatar).filter((p) => p && !st.urls.has(p));
  if (missing.length) {
    const more = await signAvatarUrls(missing).catch(() => new Map());
    for (const [k, v] of more) st.urls.set(k, v);
  }
  rebuildPeople();
  paintPicker();
  paintLists();
  clearNotificationsCache();
}

/* ------------------------------------------------------------ Events */

async function send(kind, button) {
  const person = selectedPerson();
  if (!person || st.sending) return;
  st.sending = true;
  button.disabled = true;
  try {
    if (kind === 'live') {
      const res = await drillApi({ action: 'live_invite', opponent_id: person.id });
      showToast('success', `Challenge sent! ${person.name} gets a pop-up to accept.`);
      if (res?.duel_id) {
        window.location.href = `/pages/live-duel.html?duel=${encodeURIComponent(res.duel_id)}`;
        return;
      }
    } else {
      await drillApi({ action: 'duel_create', opponent_id: person.id, category_id: st.categoryId, seconds: st.seconds });
      showToast('success', `Challenge sent to ${person.name}! Play your round whenever you are ready.`);
      celebrate('small', button);
      st.selected = null;
      await reloadDuels();
      openSection('your-turn');
    }
  } catch (err) {
    showToast('error', err.message);
  } finally {
    st.sending = false;
    if (button.isConnected) button.disabled = false;
  }
}

function setupEvents() {
  document.querySelector('.dl-filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    st.filter = b.dataset.filter;
    for (const c of document.querySelectorAll('.dl-filters [data-filter]')) {
      const on = c === b;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', String(on));
    }
    paintPicker();
  });
  $('dl-search').addEventListener('input', (e) => {
    st.query = e.target.value;
    paintPicker();
  });
  $('dl-people').addEventListener('click', (e) => {
    const b = e.target.closest('[data-person]');
    if (!b) return;
    st.selected = st.selected === b.dataset.person ? null : b.dataset.person;
    paintPicker();
    if (st.selected && window.matchMedia?.('(max-width: 720px)').matches) $('dl-send').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('dl-send').addEventListener('change', (e) => {
    if (e.target.name === 'category') st.categoryId = e.target.value;
    if (e.target.name === 'seconds') st.seconds = Number(e.target.value) || 60;
  });
  $('dl-send').addEventListener('submit', (e) => e.preventDefault());
  $('dl-send').addEventListener('click', (e) => {
    const b = e.target.closest('[data-send]');
    if (b) send(b.dataset.send, b);
  });
  $('dl-student').addEventListener('click', async (e) => {
    const more = e.target.closest('[data-see-all]');
    if (more) {
      st.showAll[more.dataset.seeAll] = true;
      paintLists();
      return;
    }
    const cancel = e.target.closest('[data-duel-cancel]');
    if (!cancel) return;
    cancel.disabled = true;
    try {
      const res = await drillApi({ action: 'duel_cancel', duel_id: cancel.dataset.duelCancel });
      showToast('success', res?.status === 'declined' ? 'Challenge declined.' : 'Challenge cancelled.');
      await reloadDuels();
    } catch (err) {
      showToast('error', err.message);
      cancel.disabled = false;
    }
  });
  $('dl-student').addEventListener('change', (e) => {
    if (!e.target.matches('[data-show-hidden]')) return;
    st.showHidden = e.target.checked;
    paintLists();
  });
  window.addEventListener('hashchange', () => openSection(sectionFromHash(window.location.hash)));
}

/** Opens a folded section from a link (#waiting, #results) and scrolls to it. */
function openSection(key) {
  if (!key) return;
  const el = $(key);
  if (!el || el.hidden) return;
  if (el.tagName === 'DETAILS') el.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function watchPresence() {
  const hub = await getDuelHub(st.viewer);
  if (!hub) return;
  hub.onPresence((ids) => {
    st.online = new Set(ids);
    rebuildPeople();
    paintPicker();
  });
  // A live challenge answered elsewhere, or a new duel: refresh the lists.
  for (const ev of ['invite', 'cancelled', 'responded']) hub.on(ev, () => reloadDuels());
}

async function initDuelsPage() {
  const viewer = await requireAuth(['student', 'teacher', 'admin']);
  if (!viewer) return;
  st.viewer = viewer;
  ensureXpStyles(document);
  ensureAvatarStyles(document);
  // Every game switched off: no empty "Play now" card.
  if (!['live_duels', 'ghost_race', 'battle_royale', 'tournaments'].some((k) => isFeatureVisible(k, viewer))) $('play').hidden = true;
  if (viewer.role !== 'student') {
    $('dl-student').hidden = true;
    $('dl-staff').hidden = false;
    return;
  }
  setupEvents();
  await loadAll();
  openSection(sectionFromHash(window.location.hash));
  watchPresence().catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reloadDuels();
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initDuelsPage);
}
