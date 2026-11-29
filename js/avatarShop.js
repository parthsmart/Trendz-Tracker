/**
 * Trendz Tracker - Store "Avatar shop" tab (js/avatarShop.js)
 *
 * Students build an avatar from layered SVG parts and buy extras with coins: frames,
 * duel runners and victory poses, abacus skins, sound packs and pets. Skin tones,
 * starter styles, hijab, turban and patka are always free. Coins come only from
 * practice; every purchase is checked and saved by the database (avatar_buy).
 * Some items cannot be bought at all: they are earned (a streak, a tournament win,
 * a boss) or come back only in a themed season.
 * The XP prize shop on the same page (js/arena.js) is unchanged.
 */

import { requireAuth } from './guard.js';
import { showToast } from './toast.js';
import { buyAvatarItem, loadAvatarState, loadStoreExtras, saveAvatarLook, storeEquip } from './avatarStore.js';
import { previewSoundPack } from './feedback.js';
import { BANNERS, DEFAULT_LOOK, RARITY_LABELS, SKIN_TONES, avatarSvg, itemPreviewSvg, nameColorStyle, normalizeLook } from '../shared/avatarArt.js';
import { EMOTE_PACKS, EXTRA_SLOTS, STORE_FX_CSS, fxHtml } from '../shared/storeArt.js';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmt = (n) => Number(n || 0).toLocaleString('en-IN');

const SLOT_LABELS = {
  skin: 'Skin', hair: 'Hair', hair_color: 'Hair colour', headwear: 'Head', headwear_color: 'Head colour',
  outfit: 'Outfit', outfit_color: 'Outfit colour', accessory: 'Extras', background: 'Background', frame: 'Frame',
  name_color: 'Name colour', banner: 'Banner', pet: 'Pets', runner: 'Race runner', victory: 'Victory pose',
  entrance: 'Entrance', emote_pack: 'Emote packs', abacus_skin: 'Abacus skin', sound_pack: 'Correct-answer sound',
};

/** Shelves along the top. `slots` are the chips inside a shelf. */
const SHELVES = [
  { key: 'featured', label: '⭐ Featured' },
  { key: 'avatar', label: '🙂 Avatar', slots: ['skin', 'hair', 'hair_color', 'headwear', 'headwear_color', 'outfit', 'outfit_color', 'accessory'] },
  { key: 'frames', label: '🖼️ Frames', slots: ['frame', 'background', 'banner', 'name_color'] },
  { key: 'titles', label: '🏅 Titles' },
  { key: 'duel', label: '⚔️ Duel', slots: ['runner', 'victory', 'entrance', 'emote_pack'], extras: true },
  { key: 'abacus', label: '🧮 Abacus', slots: ['abacus_skin', 'sound_pack'], extras: true },
  { key: 'pets', label: '🐾 Pets', slots: ['pet'], extras: true },
  { key: 'earned', label: '🏆 Earned' },
];
const LOOK_SLOTS = new Set(['skin', 'hair', 'hair_color', 'headwear', 'headwear_color', 'outfit', 'outfit_color', 'accessory', 'background', 'frame']);
const SEASON_NAMES = { space: 'Space', ocean: 'Ocean', jungle: 'Jungle', arctic: 'Arctic', desert: 'Desert', volcano: 'Volcano' };

const s = { student: false, data: null, draft: null, shelf: 'featured', slot: {}, busy: false, pick: null, loaded: false };

function showPane(name) {
  const tab = name === 'avatar' ? 'avatar' : 'prizes';
  for (const t of ['prizes', 'avatar']) {
    const btn = $(`store-tab-${t}`);
    btn?.setAttribute('aria-selected', String(t === tab));
    btn?.classList.toggle('is-active', t === tab);
    const pane = $(`store-pane-${t}`);
    if (pane) pane.hidden = t !== tab;
  }
  const want = tab === 'avatar' ? '#avatar' : '#prizes';
  if (window.location.hash !== want) history.replaceState(null, '', want);
  if (tab === 'avatar' && !s.loaded) {
    s.loaded = true;
    load();
  }
}

async function load() {
  const box = $('av-shop');
  try {
    s.data = await loadAvatarState(null);
    s.draft = normalizeLook(s.data.style?.look || DEFAULT_LOOK);
    if (!s.data.featured?.keys?.length) s.shelf = 'avatar';
    render();
    if (s.student) loadStoreExtras();
  } catch (err) {
    if (box) box.innerHTML = `<p class="ar-dim">${esc(err?.message || 'The avatar shop could not load right now.')}</p>`;
  }
}

const allItems = () => s.data?.items || [];
const itemsFor = (slot) => allItems().filter((i) => i.slot === slot);
const valueOf = (key) => key.split('.')[1];
const isExtra = (slot) => EXTRA_SLOTS.includes(slot) || slot === 'emote_pack';
const priceOf = (it) => (Number.isFinite(it.price) ? it.price : it.cost);
const seasonLocked = (it) => !!it.season && !it.owned && it.season !== s.data?.season_theme;
const shelves = () => SHELVES.filter((sh) => !sh.extras || s.data?.extras_enabled !== false);
const curShelf = () => shelves().find((x) => x.key === s.shelf) || shelves()[0];
const curSlot = (sh) => (sh.slots ? (sh.slots.includes(s.slot[sh.key]) ? s.slot[sh.key] : sh.slots[0]) : null);

function isOn(item) {
  const v = valueOf(item.key);
  const st = s.data?.style || {};
  if (item.slot === 'accessory') return s.draft.accessories.includes(v);
  if (item.slot === 'name_color') return (st.name_color || 'default') === v;
  if (item.slot === 'banner') return (st.banner || 'plain') === v;
  if (item.slot === 'emote_pack') return item.owned;
  if (EXTRA_SLOTS.includes(item.slot)) return (st.extras || {})[item.slot] === v;
  return s.draft[item.slot] === v;
}

/** The look with one part tried on (not saved, not bought). */
function tryOn(look, item) {
  if (!item || !LOOK_SLOTS.has(item.slot)) return look;
  const v = valueOf(item.key);
  if (item.slot === 'accessory') {
    const acc = look.accessories.includes(v) ? look.accessories : [...look.accessories.slice(-1), v];
    return { ...look, accessories: acc };
  }
  const out = { ...look, [item.slot]: v };
  if (item.slot === 'headwear_color' && out.headwear === 'none') out.headwear = 'turban';
  return out;
}

function thumb(item) {
  const v = valueOf(item.key);
  if (item.slot === 'name_color') return `<span class="avs-name" style="${nameColorStyle(v)}">Aa</span>`;
  if (item.slot === 'banner') return `<span class="avs-banner" style="background:${BANNERS[v]}"></span>`;
  if (item.slot === 'accessory') return avatarSvg(tryOn(s.draft, item), { label: item.name });
  return itemPreviewSvg(item.key, s.draft);
}

function priceHtml(it) {
  if (it.owned) return it.cost === 0 && !it.unlock ? '<span class="avs-price free">Free</span>' : '<span class="avs-price own">✓ Owned</span>';
  if (it.unlock) return '<span class="avs-price earn">🏆 Earn it</span>';
  if (seasonLocked(it)) return `<span class="avs-price earn">🔒 ${esc(SEASON_NAMES[it.season] || 'Season')}</span>`;
  if (it.featured && priceOf(it) < it.cost) return `<span class="avs-price"><s>${fmt(it.cost)}</s> 🪙 ${fmt(priceOf(it))}</span>`;
  return `<span class="avs-price">🪙 ${fmt(it.cost)}</span>`;
}

function itemBtn(it) {
  const r = it.rarity || 'common';
  const picked = s.pick?.key === it.key;
  return `<button type="button" class="avs-item r-${r} ${isOn(it) ? 'is-on' : ''} ${picked ? 'is-pick' : ''} ${it.owned ? '' : 'is-locked'}" data-item="${esc(it.key)}" aria-pressed="${isOn(it)}">
    ${it.featured && !it.owned ? '<span class="avs-ribbon">-20%</span>' : ''}
    <span class="avs-th">${thumb(it)}</span><span class="avs-nm">${esc(it.name)}</span>
    <span class="avs-rar">${esc(RARITY_LABELS[r] || r)}</span>${priceHtml(it)}</button>`;
}

function gridHtml(sh) {
  if (sh.key === 'featured') {
    const keys = s.data.featured?.keys || [];
    const list = keys.map((k) => allItems().find((i) => i.key === k)).filter(Boolean);
    const season = s.data.season_theme ? allItems().filter((i) => i.season === s.data.season_theme) : [];
    return list.map(itemBtn).join('') + season.map(itemBtn).join('');
  }
  if (sh.key === 'earned') return allItems().filter((i) => i.unlock || i.season).map(itemBtn).join('');
  const slot = curSlot(sh);
  if (slot === 'skin') {
    return SKIN_TONES.map((hex, i) => `<button type="button" class="avs-item r-common ${s.draft.skin === i ? 'is-on' : ''}" data-skin="${i}" aria-pressed="${s.draft.skin === i}">
      <span class="avs-th">${avatarSvg({ ...s.draft, skin: i }, { label: `Skin tone ${i + 1}` })}</span><span class="avs-nm">Tone ${i + 1}</span><span class="avs-price free">Free</span></button>`).join('');
  }
  const noneAcc = slot === 'accessory' ? `<button type="button" class="avs-item r-common ${s.draft.accessories.length ? '' : 'is-on'}" data-acc-none="1"><span class="avs-th">${avatarSvg({ ...s.draft, accessories: [] }, { label: 'No extras' })}</span><span class="avs-nm">None</span><span class="avs-price free">Free</span></button>` : '';
  return noneAcc + itemsFor(slot).map(itemBtn).join('');
}

function titlesHtml() {
  const titles = s.data.titles || [];
  const n = titles.filter((t) => t.earned).length;
  return `<p class="ar-dim avs-small">Titles cannot be bought: you earn them by practising. You have ${n} of ${titles.length}. Pick one to show on <a href="/pages/profile.html">your profile</a>.</p>
    <ul class="avs-titles">${titles.map((t) => `<li class="${t.earned ? 'is-earned' : ''}"><b>${t.earned ? '🏅' : '🔒'} ${esc(t.name)}</b><span>${esc(t.how || '')}</span></li>`).join('')}</ul>`;
}

function shelfNote(sh, slot) {
  if (sh.key === 'featured') return `<p class="ar-dim avs-small">New picks every Monday, 20% off this week only.${s.data.season_theme ? ` Season items for the ${esc(SEASON_NAMES[s.data.season_theme] || '')} season are here too.` : ''}</p>`;
  if (sh.key === 'earned') return '<p class="ar-dim avs-small">These cannot be bought with coins. Earn them with streaks, wins and records, or catch them in a themed season.</p>';
  if (slot === 'accessory') return '<p class="ar-dim avs-small">Pick up to 2 extras.</p>';
  if (slot === 'name_color' || slot === 'banner') return `<p class="ar-dim avs-small">${SLOT_LABELS[slot]}s you own can be picked on <a href="/pages/profile.html">your profile</a>.</p>`;
  if (slot === 'emote_pack') return '<p class="ar-dim avs-small">Packs add friendly emotes to live duels as soon as you own them.</p>';
  if (slot === 'sound_pack') return '<p class="ar-dim avs-small">Changes the sound for a correct answer. It only plays when sound is on in your settings.</p>';
  if (slot === 'abacus_skin') return '<p class="ar-dim avs-small">Changes the colours of the virtual abacus.</p>';
  return '';
}

function previewHtml() {
  const st = s.data.style || {};
  const it = s.pick;
  const dirty = !st.token || JSON.stringify(normalizeLook(st.look)) !== JSON.stringify(s.draft);
  if (it && isExtra(it.slot)) {
    return `<div class="avs-big avs-big-extra" id="avs-stage">${itemPreviewSvg(it.key, s.draft)}</div>${detailHtml(it)}`;
  }
  if (it && (it.slot === 'banner' || it.slot === 'name_color')) {
    const banner = it.slot === 'banner' ? valueOf(it.key) : st.banner || 'plain';
    const color = it.slot === 'name_color' ? valueOf(it.key) : st.name_color || 'default';
    return `<div class="avs-card-mock" style="background:${BANNERS[banner] || '#F8FAFC'}">
        <span class="avs-card-av">${avatarSvg(s.draft, { label: 'You' })}</span>
        <b class="avs-card-name" style="${nameColorStyle(color)}">${esc(s.name || 'Your name')}</b></div>${detailHtml(it)}`;
  }
  const look = tryOn(s.draft, it && !it.owned ? it : null);
  const saveRow = s.student ? `<button type="button" class="btn btn-primary btn-sm" id="avs-save" ${dirty ? '' : 'disabled'}>${st.token ? (dirty ? 'Save my avatar' : 'Saved') : 'Save and show my avatar'}</button>
      <p class="ar-dim avs-small">${st.mode === 'avatar' ? 'Your avatar shows on leaderboards and duels.' : 'Saving shows your avatar instead of your photo. Switch back any time on your profile.'}</p>` : '<p class="ar-dim avs-small">Students build their avatars here.</p>';
  return `<div class="avs-big">${avatarSvg(look, { label: 'Your avatar preview' })}</div>${it ? detailHtml(it) : ''}${saveRow}`;
}

function detailHtml(it) {
  const bal = s.data.coins?.balance || 0;
  const r = it.rarity || 'common';
  const head = `<p class="avs-detail-h"><b>${esc(it.name)}</b> <span class="avs-chip r-${r}">${esc(RARITY_LABELS[r] || r)}</span></p>`;
  const v = valueOf(it.key);
  const tryBtn = it.slot === 'victory' || it.slot === 'entrance' ? '<button type="button" class="btn btn-outline btn-sm" data-play-fx="1">▶ See it</button>'
    : it.slot === 'sound_pack' ? '<button type="button" class="btn btn-outline btn-sm" data-play-sound="1">🔊 Listen</button>'
      : it.slot === 'emote_pack' ? `<span class="avs-emotes">${Object.values(EMOTE_PACKS[v] || {}).join(' ')}</span>` : '';
  let action = '';
  if (it.owned) {
    if (EXTRA_SLOTS.includes(it.slot) && s.student) {
      const on = isOn(it);
      action = `<button type="button" class="btn btn-primary btn-sm" data-equip="${esc(it.slot)}" data-value="${on ? 'none' : esc(v)}">${on ? 'Take it off' : 'Use it'}</button>`;
    } else if (it.slot === 'emote_pack') action = '<span class="avs-small avs-ok">✓ Ready in live duels</span>';
    else action = '<span class="avs-small avs-ok">✓ You own this</span>';
  } else if (it.unlock) {
    action = `<p class="avs-small avs-how">🏆 Earn it: ${esc(it.how || 'Keep practising to unlock this.')}</p>`;
  } else if (seasonLocked(it)) {
    action = `<p class="avs-small avs-how">🔒 Only in a ${esc(SEASON_NAMES[it.season] || '')} season. It comes back when that season returns.</p>`;
  } else {
    const price = priceOf(it);
    const short = bal < price;
    action = `<p class="avs-small">${it.featured && price < it.cost ? `<s>${fmt(it.cost)}</s> ` : ''}🪙 <b>${fmt(price)}</b> coins${short ? ` · you need ${fmt(price - bal)} more. Keep practising!` : ''}</p>
      <button type="button" class="btn btn-primary btn-sm" data-buy="${esc(it.key)}" ${short || !s.student ? 'disabled' : ''}>Buy for ${fmt(price)} coins</button>`;
  }
  return `<div class="avs-detail">${head}<div class="avs-detail-row">${tryBtn}${action}</div>
    <button type="button" class="avs-link" data-pick-clear="1">Close</button></div>`;
}

function render() {
  const box = $('av-shop');
  if (!box || !s.data) return;
  const sh = curShelf();
  s.shelf = sh.key;
  const slot = curSlot(sh);
  box.innerHTML = `
    <div class="avs-top">
      <div><b class="avs-coins">🪙 <span class="num">${fmt(s.data.coins?.balance)}</span> coins</b>
      <p class="ar-dim">You earn 1 coin for every 10 XP from practice${s.data.coins?.since ? ` (from ${esc(new Date(s.data.coins.since).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))})` : ''}, plus coins from chests on <a href="/pages/profile.html">your profile</a>. Coins can never be bought with money.</p></div>
    </div>
    <div class="avs-shelves" role="tablist" aria-label="Store shelves">${shelves().map((x) => `<button type="button" role="tab" class="ar-tab ${x.key === sh.key ? 'is-active' : ''}" aria-selected="${x.key === sh.key}" data-shelf="${x.key}">${x.label}</button>`).join('')}</div>
    <div class="avs-layout">
      <aside class="avs-preview" id="avs-preview">${previewHtml()}</aside>
      <div class="avs-main">
        ${sh.slots && sh.slots.length > 1 ? `<div class="avs-slots" aria-label="${esc(sh.label)} parts">${sh.slots.map((k) => `<button type="button" class="avs-chip-btn ${k === slot ? 'is-active' : ''}" aria-pressed="${k === slot}" data-slot="${k}">${SLOT_LABELS[k]}</button>`).join('')}</div>` : ''}
        ${shelfNote(sh, slot)}
        ${sh.key === 'titles' ? titlesHtml() : `<div class="avs-grid" id="avs-grid">${gridHtml(sh) || '<p class="ar-dim">Nothing here yet.</p>'}</div>`}
      </div>
    </div>`;
  // Phones scroll the shelf row sideways: keep the open shelf in sight.
  const row = box.querySelector('.avs-shelves');
  const on = row?.querySelector('.is-active');
  if (row && on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
}

function applyItem(it) {
  const v = valueOf(it.key);
  if (it.slot === 'accessory') {
    const acc = s.draft.accessories;
    s.draft.accessories = acc.includes(v) ? acc.filter((a) => a !== v) : [...acc, v].slice(-2);
  } else if (LOOK_SLOTS.has(it.slot)) {
    s.draft = tryOn(s.draft, it);
  }
}

async function reload() {
  const draft = s.draft;
  s.data = await loadAvatarState(null);
  s.draft = draft;
  if (s.pick) s.pick = allItems().find((i) => i.key === s.pick.key) || null;
}

function playFx(it) {
  const stage = $('avs-stage');
  const html = stage && fxHtml(it.slot, valueOf(it.key), { count: 22 });
  if (!html) return;
  stage.querySelector('.sfx')?.remove();
  stage.insertAdjacentHTML('beforeend', html);
  setTimeout(() => stage.querySelector('.sfx')?.remove(), 1600);
}

async function withBusy(btn, fn) {
  s.busy = true;
  if (btn) btn.disabled = true;
  try {
    await fn();
  } catch (err) {
    showToast('error', err?.message || 'That did not work. Try again.');
    if (btn) btn.disabled = false;
  } finally {
    s.busy = false;
  }
}

async function onClick(e) {
  const box = $('av-shop');
  if (!box || s.busy) return;
  const t = e.target;
  const shelf = t.closest('[data-shelf]');
  if (shelf) { s.shelf = shelf.dataset.shelf; s.pick = null; render(); return; }
  const slotBtn = t.closest('[data-slot]');
  if (slotBtn) { s.slot[s.shelf] = slotBtn.dataset.slot; s.pick = null; render(); return; }
  const skin = t.closest('[data-skin]');
  if (skin) { s.draft.skin = Number(skin.dataset.skin); render(); return; }
  if (t.closest('[data-acc-none]')) { s.draft.accessories = []; render(); return; }
  if (t.closest('[data-pick-clear]')) { s.pick = null; render(); return; }
  if (t.closest('[data-play-fx]') && s.pick) { playFx(s.pick); return; }
  if (t.closest('[data-play-sound]') && s.pick) {
    if (!previewSoundPack(valueOf(s.pick.key))) showToast('info', 'Sound is off. Turn it on in your settings to hear it.');
    return;
  }
  const buy = t.closest('[data-buy]');
  if (buy) {
    await withBusy(buy, async () => {
      const it = s.pick;
      const r = await buyAvatarItem(buy.dataset.buy);
      showToast('success', r.already ? 'You already own this.' : `Bought ${it?.name || 'item'}!`);
      await reload();
      if (it && LOOK_SLOTS.has(it.slot)) { applyItem(it); s.pick = null; }
      render();
    });
    return;
  }
  const eq = t.closest('[data-equip]');
  if (eq) {
    await withBusy(eq, async () => {
      const value = eq.dataset.value;
      await storeEquip(eq.dataset.equip, value === 'none' ? null : value);
      showToast('success', value === 'none' ? 'Taken off' : `Now using ${s.pick?.name || 'it'}`);
      await reload();
      loadStoreExtras();
      render();
    });
    return;
  }
  const btn = t.closest('[data-item]');
  if (btn) {
    const it = allItems().find((i) => i.key === btn.dataset.item);
    if (!it) return;
    if (it.owned && LOOK_SLOTS.has(it.slot)) { s.pick = null; applyItem(it); render(); return; }
    s.pick = it;
    render();
    if (window.matchMedia?.('(max-width: 720px)').matches) $('avs-preview')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if ((it.slot === 'victory' || it.slot === 'entrance')) playFx(it);
    return;
  }
  const save = t.closest('#avs-save');
  if (save) {
    await withBusy(save, async () => {
      await saveAvatarLook(s.draft, s.data.style?.token ? null : 'avatar');
      showToast('success', 'Avatar saved');
      s.data = await loadAvatarState(null);
      s.draft = normalizeLook(s.data.style?.look || s.draft);
      render();
    });
  }
}

function ensureShopStyles() {
  if ($('avs-style')) return;
  const st = document.createElement('style');
  st.id = 'avs-style';
  st.textContent = `${STORE_FX_CSS}
  .avs-top { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  .avs-top p { margin: 4px 0 0; }
  .avs-coins { font-size: 20px; }
  .avs-shelves { position: relative; display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; margin-bottom: 12px; scrollbar-width: thin; }
  .avs-shelves .ar-tab { padding: 7px 12px; font-size: 14px; white-space: nowrap; flex: 0 0 auto; }
  .avs-layout { display: grid; grid-template-columns: 230px 1fr; gap: 20px; align-items: start; }
  .avs-preview { position: sticky; top: 12px; display: grid; gap: 10px; justify-items: center; text-align: center; }
  .avs-big { width: 200px; height: 200px; position: relative; }
  .avs-big svg { width: 100%; height: 100%; display: block; }
  .avs-big-extra { background: #F8FAFC; border-radius: 20px; padding: 16px; box-sizing: border-box; }
  .avs-small { font-size: 13px; margin: 0; }
  .avs-card-mock { width: 100%; min-height: 120px; border-radius: 16px; border: 1px solid #E5E7EB; display: grid; justify-items: center; align-content: center; gap: 6px; padding: 12px; box-sizing: border-box; }
  .avs-card-av { width: 64px; height: 64px; display: block; }
  .avs-card-av svg { width: 100%; height: 100%; }
  .avs-card-name { font-size: 22px; font-weight: 900; }
  .avs-slots { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .avs-chip-btn { border: 1px solid var(--border-hairline, #E5E7EB); background: #fff; border-radius: 999px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; color: inherit; }
  .avs-chip-btn.is-active { background: var(--primary, #2563EB); border-color: var(--primary, #2563EB); color: #fff; }
  .avs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); gap: 10px; margin-top: 8px; }
  .avs-item { position: relative; border: 2px solid var(--border-hairline, #E5E7EB); border-top-width: 4px; background: #fff; border-radius: 14px; padding: 8px 6px; display: grid; gap: 3px; justify-items: center; cursor: pointer; font: inherit; color: inherit; }
  .avs-item.r-common { border-top-color: #CBD5E1; }
  .avs-item.r-rare { border-top-color: #3B82F6; }
  .avs-item.r-epic { border-top-color: #A855F7; }
  .avs-item.r-legendary { border-top-color: #F59E0B; background: linear-gradient(180deg, #FFFBEB, #fff 45%); }
  .avs-item:hover { border-color: #93C5FD; }
  .avs-item.is-on { border-color: var(--primary, #2563EB); box-shadow: 0 0 0 3px #DBEAFE; }
  .avs-item.is-pick { box-shadow: 0 0 0 3px #FDE68A; }
  .avs-item.is-locked .avs-th { opacity: .8; }
  .avs-ribbon { position: absolute; top: 6px; right: 6px; background: #DC2626; color: #fff; font-size: 11px; font-weight: 800; border-radius: 6px; padding: 1px 5px; }
  .avs-th { width: 72px; height: 72px; display: grid; place-items: center; }
  .avs-th svg { width: 100%; height: 100%; }
  .avs-nm { font-weight: 600; font-size: 13px; text-align: center; line-height: 1.2; }
  .avs-rar { font-size: 11px; color: #64748B; text-transform: uppercase; letter-spacing: .04em; }
  .r-legendary .avs-rar { color: #B45309; font-weight: 700; }
  .r-epic .avs-rar { color: #7E22CE; }
  .r-rare .avs-rar { color: #1D4ED8; }
  .avs-price { font-size: 12px; font-weight: 700; color: #92400E; }
  .avs-price s { color: #94A3B8; font-weight: 500; }
  .avs-price.free { color: #15803D; }
  .avs-price.own { color: #2563EB; }
  .avs-price.earn { color: #7C3AED; }
  .avs-name { font-size: 34px; font-weight: 900; }
  .avs-banner { width: 72px; height: 44px; border-radius: 8px; display: block; border: 1px solid #E5E7EB; }
  .avs-detail { width: 100%; border: 2px solid #FCD34D; background: #FFFBEB; border-radius: 12px; padding: 10px 12px; box-sizing: border-box; text-align: left; display: grid; gap: 8px; }
  .avs-detail-h { margin: 0; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .avs-detail-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .avs-chip { font-size: 11px; font-weight: 700; border-radius: 999px; padding: 1px 8px; background: #E2E8F0; }
  .avs-chip.r-rare { background: #DBEAFE; color: #1D4ED8; }
  .avs-chip.r-epic { background: #F3E8FF; color: #7E22CE; }
  .avs-chip.r-legendary { background: #FEF3C7; color: #B45309; }
  .avs-how { color: #5B21B6; }
  .avs-ok { color: #15803D; font-weight: 700; }
  .avs-emotes { font-size: 22px; letter-spacing: 4px; }
  .avs-link { background: none; border: 0; color: #64748B; font: inherit; font-size: 12px; cursor: pointer; justify-self: start; padding: 0; text-decoration: underline; }
  .avs-titles { list-style: none; padding: 0; margin: 8px 0 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
  .avs-titles li { border: 1px solid #E5E7EB; border-radius: 12px; padding: 8px 10px; display: grid; gap: 2px; opacity: .75; }
  .avs-titles li.is-earned { opacity: 1; border-color: #FCD34D; background: #FFFBEB; }
  .avs-titles span { font-size: 12px; color: #64748B; }
  .store-tabs { margin: 0 0 12px; }
  @media (max-width: 720px) {
    .avs-layout { grid-template-columns: 1fr; }
    .avs-preview { position: static; grid-template-columns: 110px 1fr; justify-items: start; text-align: left; align-items: center; }
    .avs-preview > .avs-big { width: 110px; height: 110px; grid-row: span 3; }
    .avs-big-extra { padding: 8px; }
    .avs-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .avs-th { width: 60px; height: 60px; }
    .avs-item { padding: 6px 4px; }
  }`;
  document.head.appendChild(st);
}

async function initAvatarShop() {
  if (!$('store-pane-avatar')) return;
  ensureShopStyles();
  $('store-tab-prizes')?.addEventListener('click', () => showPane('prizes'));
  $('store-tab-avatar')?.addEventListener('click', () => showPane('avatar'));
  $('av-shop')?.addEventListener('click', onClick);
  window.addEventListener('hashchange', () => showPane(window.location.hash.slice(1)));
  const viewer = await requireAuth(['student', 'teacher', 'admin']);
  if (!viewer) return;
  s.student = viewer.role === 'student';
  s.name = String(viewer.full_name || viewer.name || '').split(' ')[0];
  showPane(window.location.hash.slice(1));
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initAvatarShop);
}
