/**
 * Trendz Tracker - staff "Achievements" card (js/achievementAlerts.js)
 *
 * Mounts itself into #ach-alerts on the teacher, centre head and owner Home pages.
 * Lists the new achievements of the viewer's own students (staff_achievement_alerts,
 * migration 62): teacher -> assigned students, head / vice head -> their centre,
 * owner / director -> every centre. "👏 Cheer" tells the student (they see 👏 on
 * their wins), "Mark all seen" clears the count. Hidden when the
 * achievement_alerts switch is off for the viewer.
 */

import { getSupabase } from './supabaseClient.js';
import { alertRowModel, alertsSummaryText } from './achievementAlertsView.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const SHOW = 6;

const ago = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const demoState = {
  enabled: true,
  unread: 2,
  items: [
    { id: 3, student_id: 'usr-101', name: 'Aarav Sharma', code: 'BAR_01', level: 'Level 3', kind: 'award', title: 'Star of the Month', icon: '⭐', detail: 'Most XP in Level 3 in November 2026.', big: true, at: ago(2), seen: false, cheered: false },
    { id: 2, student_id: 'usr-102', name: 'Diya Jain', code: 'BAR_02', level: 'Level 1', kind: 'badge', title: 'One-week streak', icon: '📅', detail: 'Reach a 7-day streak.', big: false, at: ago(20), seen: false, cheered: false },
    { id: 1, student_id: 'usr-101', name: 'Aarav Sharma', code: 'BAR_01', level: 'Level 3', kind: 'level_up', title: 'Reached Level 3', icon: '🎓', detail: 'Moved up from Level 2 to Level 3.', big: true, at: ago(80), seen: true, cheered: true },
  ],
};

async function rpc(name, args) {
  const supabase = await getSupabase().catch(() => null);
  if (!supabase) return { demo: true };
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return { data };
}

async function load() {
  const r = await rpc('staff_achievement_alerts', { p_limit: 40 });
  return r.demo ? demoState : r.data;
}

async function mark(ids, cheer) {
  const r = await rpc('staff_achievement_alert_mark', { p_ids: ids, p_cheer: cheer });
  if (r.demo) {
    demoState.items.forEach((i) => {
      if (!ids || ids.includes(i.id)) { i.seen = true; if (cheer) i.cheered = true; }
    });
    demoState.unread = demoState.items.filter((i) => !i.seen).length;
  }
}

function ensureStyles() {
  if (document.getElementById('ach-styles')) return;
  const s = document.createElement('style');
  s.id = 'ach-styles';
  s.textContent = `
  .ach-list { list-style: none; margin: 0; padding: 4px 0; }
  .ach-row { display: flex; align-items: center; gap: 12px; padding: 10px 18px; border-bottom: 1px solid var(--border-hairline, #e5e7eb); }
  .ach-row:last-child { border-bottom: 0; }
  .ach-row.is-new { background: linear-gradient(90deg, #FFFBEB, transparent 70%); }
  .ach-ic { font-size: 28px; width: 40px; text-align: center; flex: none; }
  .ach-row.is-big .ach-ic { filter: drop-shadow(0 2px 6px rgba(245, 158, 11, .6)); }
  .ach-main { flex: 1; min-width: 0; }
  .ach-main b { display: block; font-size: 14px; }
  .ach-main b a { color: inherit; text-decoration: none; }
  .ach-main span { display: block; font-size: 12px; color: var(--text-muted, #64748b); }
  .ach-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #EF4444; margin-right: 6px; vertical-align: middle; }
  .ach-cheer { flex: none; border: 1px solid #F59E0B; background: #FFFBEB; color: #92400E; border-radius: 999px; padding: 4px 10px; font-weight: 700; font-size: 12px; cursor: pointer; }
  .ach-cheer[disabled] { border-color: #A7F3D0; background: #ECFDF5; color: #047857; cursor: default; }
  .ach-count { display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 999px; background: #EF4444; color: #fff; font-size: 12px; font-weight: 800; margin-left: 6px; }
  .ach-more { display: block; width: 100%; padding: 10px; border: 0; background: none; color: var(--primary, #2563EB); font-weight: 700; cursor: pointer; }
  html[data-motion="full"] .ach-row.is-new .ach-ic { animation: ach-bounce 1.4s ease-in-out 2; }
  html[data-motion="full"] .ach-cheer:not([disabled]):active { transform: scale(.92); }
  html[data-motion="full"] .ach-count { animation: ach-pulse 1.6s ease-in-out infinite; }
  @keyframes ach-bounce { 0%, 100% { transform: none } 30% { transform: translateY(-6px) rotate(-8deg) scale(1.1) } 60% { transform: rotate(6deg) } }
  @keyframes ach-pulse { 50% { transform: scale(1.12) } }
  @media (max-width: 520px) { .ach-row { padding: 10px 12px; gap: 10px; } }
  `;
  document.head.appendChild(s);
}

function rowHtml(item) {
  const r = alertRowModel(item);
  const nameLink = r.profileHref && !String(item.student_id).startsWith('usr-')
    ? `<a href="${esc(r.profileHref)}">${esc(r.headline)}</a>` : esc(r.headline);
  return `<li class="ach-row${r.isNew ? ' is-new' : ''}${r.big ? ' is-big' : ''}">
    <span class="ach-ic" aria-hidden="true">${esc(r.icon)}</span>
    <div class="ach-main"><b>${r.isNew ? '<span class="ach-dot" aria-label="New"></span>' : ''}${nameLink}</b>
      <span>${esc(r.detail)}${r.detail ? ' · ' : ''}${esc(r.when)}</span></div>
    <button type="button" class="ach-cheer" data-cheer="${esc(r.id)}" ${r.cheered ? 'disabled' : ''}>${r.cheered ? '👏 Cheered' : '👏 Cheer'}</button>
  </li>`;
}

export async function mountAchievementAlerts(host = document.getElementById('ach-alerts')) {
  if (!host) return;
  let data;
  try {
    data = await load();
  } catch (err) {
    console.warn('Achievement alerts could not load:', err);
    host.hidden = true;
    return;
  }
  if (!data?.enabled) { host.hidden = true; return; }
  ensureStyles();
  let expanded = false;
  const render = () => {
    const items = data.items || [];
    const shown = expanded ? items : items.slice(0, SHOW);
    host.hidden = false;
    host.innerHTML = `<section class="card pn-card" aria-labelledby="ach-title">
      <header class="pn-card-h">
        <div><h2 id="ach-title">🎉 Achievements${data.unread ? `<span class="ach-count">${data.unread}</span>` : ''}</h2>
          <p>Your students' new badges, level-ups and awards. ${esc(alertsSummaryText(data))}</p></div>
        ${data.unread ? '<button type="button" class="btn btn-ghost btn-sm" data-ach-all>Mark all seen</button>' : ''}
      </header>
      ${items.length ? `<ul class="ach-list">${shown.map(rowHtml).join('')}</ul>` : '<div class="empty-state" style="padding:16px">No new achievements yet. They show up here as soon as a student earns one.</div>'}
      ${items.length > SHOW && !expanded ? `<button type="button" class="ach-more" data-ach-more>Show all ${items.length}</button>` : ''}
    </section>`;
  };
  const refresh = async () => { data = await load(); render(); };
  render();
  host.addEventListener('click', async (e) => {
    const cheer = e.target.closest('[data-cheer]');
    try {
      if (cheer && !cheer.disabled) {
        cheer.disabled = true;
        await mark([Number(cheer.dataset.cheer)], true);
        await refresh();
        const { celebrate } = await import('./motion.js');
        celebrate('small', host.querySelector(`[data-cheer="${cheer.dataset.cheer}"]`) || host);
      } else if (e.target.closest('[data-ach-all]')) {
        await mark(null, false);
        await refresh();
      } else if (e.target.closest('[data-ach-more]')) {
        expanded = true;
        render();
      }
    } catch (err) {
      console.warn('Achievement alert update failed:', err);
      const { showToast } = await import('./toast.js');
      showToast('error', 'Could not update. Please try again.');
      await refresh().catch(() => {});
    }
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => { mountAchievementAlerts(); });
}
