/**
 * Trendz Tracker - feature switches in the browser (js/featureFlags.js)
 *
 * One helper for every page:
 *   await loadFeatureFlags()           once per page (requireAuth does it for you)
 *   isFeatureVisible(key, profile)     synchronous after that
 *   data-feature="key" on any element  hidden while the feature is hidden for the viewer;
 *                                      the owner sees owner-only blocks with a "Preview" tag
 *                                      and beta blocks with a "Beta" tag
 * Links to a page of a hidden feature are hidden too, wherever they are.
 *
 * The switches live in public.feature_flags (owner page: /pages/feature-switches.html).
 * They are cached in sessionStorage. For a minute they are used as they are; after that
 * the page still opens at once with the last known switches while fresh ones load, and a
 * switch that changed is applied as soon as they arrive. The registry defaults in
 * shared/featureFlags.js apply if they cannot load.
 * The database and API also refuse writes to features that are off, so this is only
 * the visible half.
 */

import {
  FEATURE_REGISTRY,
  featureForPath,
  featureInfo,
  featureState,
  hiddenKeys,
  isAssignedLink,
  isOwnerProfile,
  isPreviewFor,
  isVisibleFor,
  normalizeFlags,
  setFeatureSnapshot,
} from '../shared/featureFlags.js';
import { isSupabaseConfigured } from './config.js';

const CACHE_KEY = 'tt:feature-flags:v1';
export const DEMO_KEY = 'tt:demo-feature-flags';
const DEMO_BETA_KEY = 'tt:demo-feature-beta';
const FRESH_MS = 60 * 1000;
/** Older than this, the page waits for the switches again. */
const USABLE_MS = 30 * 60 * 1000;
const LOAD_TIMEOUT_MS = 2500;

let current = null; // { key: state }
let rows = null; // last rows from feature_flags_list (with labels)
let inflight = null;
let onChanged = null; // re-applies the switches on the open page

function storage(kind) {
  try {
    return globalThis[kind] || null;
  } catch {
    return null;
  }
}

function readCache() {
  try {
    const raw = storage('sessionStorage')?.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.flags !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(flags) {
  try {
    storage('sessionStorage')?.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), flags }));
  } catch {
    /* private mode */
  }
}

function adopt(flags) {
  current = normalizeFlags(flags);
  setFeatureSnapshot(current);
  return current;
}

// Navigation drawn before the fetch (cached student pages) already uses the last known switches.
const early = readCache();
if (early) adopt(early.flags);

export function readDemoFlags() {
  try {
    return JSON.parse(storage('localStorage')?.getItem(DEMO_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

async function fetchRows() {
  if (!isSupabaseConfigured()) {
    const demo = readDemoFlags();
    return FEATURE_REGISTRY.map((f, i) => ({ key: f.key, label: f.label, group_name: f.group, description: '', sort_order: i, state: demo[f.key] || f.default }));
  }
  const { getSupabase } = await import('./supabaseClient.js');
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The database is not connected.');
  const { data, error } = await supabase.rpc('feature_flags_list');
  if (error) throw new Error(error.message || 'Could not load feature switches.');
  return Array.isArray(data) ? data : [];
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * Loads the switches (cached for a minute). Never throws: on failure the last known
 * switches, or the registry defaults, are used.
 * @param {{ force?: boolean }} [opts]
 */
export async function loadFeatureFlags({ force = false } = {}) {
  const cached = readCache();
  if (!force && cached && Date.now() - Number(cached.at || 0) < FRESH_MS) {
    return adopt(cached.flags);
  }
  if (!inflight) {
    inflight = withTimeout(fetchRows(), LOAD_TIMEOUT_MS)
      .then((list) => {
        rows = list;
        const flags = normalizeFlags(list);
        writeCache(flags);
        const before = JSON.stringify(current);
        const now = adopt(flags);
        if (JSON.stringify(now) !== before) onChanged?.();
        return now;
      })
      .catch(() => adopt(cached?.flags || current || null))
      .finally(() => {
        inflight = null;
      });
  }
  // Known switches: open the page now, the refresh above catches up.
  if (!force && cached && Date.now() - Number(cached.at || 0) < USABLE_MS) {
    return adopt(cached.flags);
  }
  return inflight;
}

/** Rows with labels from the last load (owner page). */
export function lastFeatureRows() {
  return rows;
}

/** Forget the cache (after the owner changes a switch, and when the person changes: a beta differs per person). */
export function clearFeatureCache() {
  try {
    storage('sessionStorage')?.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}

export function getFeatureFlags() {
  return current || normalizeFlags(null);
}

/** Synchronous: may this profile see the feature? Uses the loaded or default switches. */
export function isFeatureVisible(key, profile) {
  return isVisibleFor(key, profile, getFeatureFlags());
}

export function isFeaturePreview(key, profile) {
  return isPreviewFor(key, profile, getFeatureFlags());
}

/* --------------------------------------------------------------------------
 * Blocks: data-feature="key"
 * ------------------------------------------------------------------------ */
const cssKey = (k) => String(k).replace(/[^a-z0-9_]/gi, '');

/** CSS that hides hidden features and tags previews. Exported for tests. */
export function featureCss(profile, flags = getFeatureFlags()) {
  const hidden = hiddenKeys(profile, flags).map(cssKey);
  let css = '';
  if (hidden.length) {
    css += `${hidden.map((k) => `[data-feature~="${k}"]`).join(',')}{display:none!important}\n`;
    const links = hidden.flatMap((k) => (featureInfo(k)?.paths || []).flatMap((p) =>
      // Pages that stay open for set work keep their links with parameters.
      (featureInfo(k).assigned ? [`a[href="${p}"]`] : [`a[href="${p}"]`, `a[href^="${p}?"]`])));
    if (links.length) css += `${links.join(',')}{display:none!important}\n`;
  }
  for (const [state, tag] of isOwnerProfile(profile) ? [['owner_only', 'Preview'], ['beta', 'Beta']] : []) {
    const sel = Object.keys(flags).filter((k) => featureState(flags, k) === state).map((k) => `[data-feature~="${cssKey(k)}"]`);
    if (!sel.length) continue;
    css += `${sel.join(',')}{position:relative;outline:2px dashed #f59e0b;outline-offset:2px}\n`;
    css += `${sel.map((s) => `${s}::after`).join(',')}{content:"${tag}";position:absolute;top:-9px;right:8px;z-index:3;padding:1px 7px;border-radius:999px;background:#f59e0b;color:#fff;font:700 10px/1.5 system-ui,sans-serif;letter-spacing:.04em;pointer-events:none}\n`;
  }
  return css;
}

/** Applies data-feature hiding for this viewer; safe to call again after a reload. */
export function applyFeatureBlocks(profile, doc = globalThis.document) {
  if (!doc?.head) return;
  let style = doc.getElementById('tt-feature-flags-css');
  if (!style) {
    style = doc.createElement('style');
    style.id = 'tt-feature-flags-css';
    doc.head.appendChild(style);
  }
  style.textContent = featureCss(profile);
}

/* --------------------------------------------------------------------------
 * Pages
 * ------------------------------------------------------------------------ */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

function homeFor(profile) {
  if (profile?.role === 'student') return '/pages/student.html';
  if (profile?.role === 'teacher') return '/pages/teacher.html';
  if (profile?.role === 'centre_head' || profile?.role === 'vice_centre_head') return '/pages/centre.html';
  return '/pages/admin.html';
}

/** Markup of the friendly page shown instead of a hidden feature. Exported for tests. */
export function comingSoonHtml(key, profile) {
  const label = featureInfo(key)?.label || 'This page';
  const owner = isOwnerProfile(profile);
  return `<section class="card tt-coming-soon" style="max-width:520px;margin:48px auto;padding:32px;text-align:center" aria-labelledby="tt-coming-soon-h">
      <div style="font-size:44px;margin-bottom:8px" aria-hidden="true">🚧</div>
      <h1 id="tt-coming-soon-h" style="font-size:1.35rem;margin:0 0 8px">${esc(label)} is coming soon</h1>
      <p style="color:var(--text-muted);margin:0 0 20px">We're putting the finishing touches on it. Check back soon!</p>
      <a class="btn btn-primary" href="${homeFor(profile)}">Back to home</a>
      ${owner ? `<p style="margin:16px 0 0;font-size:.85rem;color:var(--text-muted)">This is switched off. <a href="/pages/feature-switches.html">Change it in Feature switches</a>.</p>` : ''}
    </section>`;
}

function showPreviewChip(key, doc) {
  if (!doc?.body || doc.getElementById('tt-feature-preview-chip')) return;
  const chip = doc.createElement('a');
  chip.id = 'tt-feature-preview-chip';
  chip.href = '/pages/feature-switches.html';
  const beta = featureState(getFeatureFlags(), key) === 'beta';
  chip.title = `${beta ? 'Only you and the people you picked' : 'Only you'} can see this. Change it in Feature switches.`;
  chip.textContent = `${beta ? 'Beta' : 'Preview'} · ${featureInfo(key)?.label || key} · ${beta ? 'picked people only' : 'owner only'}`;
  chip.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:9000;padding:6px 14px;border-radius:999px;background:#f59e0b;color:#fff;font:700 12px/1.4 system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 12px rgba(0,0,0,.18)';
  doc.body.appendChild(chip);
}

/**
 * Checks the current page's feature. Returns true when the page may run. When the
 * feature is hidden, the page content is replaced by "Coming soon" and false is returned.
 */
export function gateCurrentPage(profile, { pathname = globalThis.location?.pathname, search = globalThis.location?.search, doc = globalThis.document } = {}) {
  const key = featureForPath(pathname);
  if (!key || isAssignedLink(key, search)) return true;
  if (isFeatureVisible(key, profile)) {
    if (isFeaturePreview(key, profile)) showPreviewChip(key, doc);
    return true;
  }
  if (doc) {
    const main = doc.querySelector('main') || doc.body;
    if (main) {
      main.innerHTML = `<div class="container">${comingSoonHtml(key, profile)}</div>`;
    }
    try {
      doc.title = `Coming soon - Trendz Tracker`;
    } catch {
      /* ignore */
    }
  }
  return false;
}

/** Sound cues and music follow the sound_music switch. */
async function applySoundSwitch(profile) {
  if (isFeatureVisible('sound_music', profile)) {
    globalThis.__ttSoundOff = false;
    return;
  }
  globalThis.__ttSoundOff = true;
  try {
    const m = await import('./feedback.js');
    m.stopMusic?.();
  } catch {
    /* ignore */
  }
}

/**
 * Everything a page needs: load switches, hide blocks, gate the page. Used by requireAuth.
 * @returns {Promise<boolean>} false when the page was replaced by "Coming soon".
 */
export async function applyFeatureSwitches(profile) {
  await loadFeatureFlags();
  applyFeatureBlocks(profile);
  applySoundSwitch(profile);
  const allowed = gateCurrentPage(profile);
  onChanged = () => {
    applyFeatureBlocks(profile);
    applySoundSwitch(profile);
    // Switched on since the last look: the page has to start again to run.
    if (gateCurrentPage(profile) && !allowed) globalThis.location?.reload?.();
  };
  return allowed;
}

/* --------------------------------------------------------------------------
 * Owner writes
 * ------------------------------------------------------------------------ */
export async function setFeatureState(key, state) {
  if (!isSupabaseConfigured()) {
    const demo = readDemoFlags();
    const previous = featureState(normalizeFlags(demo), key);
    demo[key] = state;
    storage('localStorage')?.setItem(DEMO_KEY, JSON.stringify(demo));
    clearFeatureCache();
    return { key, state, previous };
  }
  const { getSupabase } = await import('./supabaseClient.js');
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The database is not connected.');
  const { data, error } = await supabase.rpc('feature_flag_set', { p_key: key, p_state: state });
  if (error) throw new Error(error.message || 'Could not save the switch.');
  clearFeatureCache();
  return data;
}

/**
 * Who is picked for each beta: { key: [{ kind: 'centre' | 'student', id, name, detail }] }.
 * Returns null when the database does not know betas yet (migration 82).
 */
export async function loadBetaPicks() {
  let list;
  if (!isSupabaseConfigured()) {
    try {
      list = JSON.parse(storage('localStorage')?.getItem(DEMO_BETA_KEY) || '[]');
    } catch {
      list = [];
    }
  } else {
    const { getSupabase } = await import('./supabaseClient.js');
    const supabase = await getSupabase();
    const { data, error } = (await supabase?.rpc('feature_beta_list')) || { error: true };
    if (error) return null;
    list = data || [];
  }
  const out = {};
  for (const { key, ...pick } of list) (out[key] ||= []).push(pick);
  return out;
}

/** Replaces who is in the beta of `key` and puts the switch on Beta. */
export async function setFeatureBeta(key, picks) {
  if (!isSupabaseConfigured()) {
    const all = await loadBetaPicks();
    all[key] = picks;
    storage('localStorage')?.setItem(DEMO_BETA_KEY, JSON.stringify(
      Object.entries(all).flatMap(([k, list]) => list.map((p) => ({ key: k, ...p })))
    ));
    return setFeatureState(key, 'beta');
  }
  const { getSupabase } = await import('./supabaseClient.js');
  const supabase = await getSupabase();
  if (!supabase) throw new Error('The database is not connected.');
  const ids = (kind) => picks.filter((p) => p.kind === kind).map((p) => p.id);
  const { data, error } = await supabase.rpc('feature_beta_set', { p_key: key, p_students: ids('student'), p_centres: ids('centre') });
  if (error) throw new Error(error.message || 'Could not save the beta.');
  clearFeatureCache();
  return data;
}

export async function loadFeatureAudit(limit = 30) {
  if (!isSupabaseConfigured()) return [];
  const { getSupabase } = await import('./supabaseClient.js');
  const supabase = await getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('feature_flag_audit_recent', { p_limit: limit });
  if (error) return [];
  return Array.isArray(data) ? data : [];
}
