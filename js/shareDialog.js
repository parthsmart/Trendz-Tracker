/**
 * Trendz Tracker - "Share your win" dialog (js/shareDialog.js)
 *
 * openShareDialog({ model, certificateHref }) shows the branded share card with a
 * game-like reveal (the card flips in, a shine sweeps across, confetti), then offers
 * Share (phone share sheet) and Save image. Big wins also get a Certificate button.
 *
 * loadShareInfo() reads achievement_share_info (migration 62) once per page, so the
 * card has the student's first name and centre. Demo mode gets a small stand-in.
 */

import { getSupabase } from './supabaseClient.js';
import { celebrate, getMotionLevel } from './motion.js';
import {
  canvasToBlob,
  downloadBlob,
  drawShareCard,
  shareFileName,
  shareOrDownload,
  shareText,
} from './shareCard.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

let infoPromise = null;
const DEMO_INFO = {
  enabled: true,
  own: true,
  first_name: 'Demo',
  full_name: 'Demo Student',
  centre_name: 'Baran Centre',
  level: 'Level 3',
  moments: [
    { id: 'award:demo', kind: 'award', key: 'month', category: 'award', title: 'Star of the Month', icon: '⭐', detail: 'Most XP in Level 3 · November 2026', at: '2026-12-01T00:00:00Z', big: true, cheers: 2 },
    { id: 'level:Level 3', kind: 'level_up', key: 'Level 3', category: 'level', title: 'Reached Level 3', icon: '🎓', detail: 'Moved up from Level 2 to Level 3.', at: '2026-11-20T10:00:00Z', big: true, cheers: 1 },
    { id: 'badge:streak_7', kind: 'badge', key: 'streak_7', category: 'streak', title: 'One-week streak', icon: '📅', detail: 'Reach a 7-day streak.', at: '2026-11-18T10:00:00Z', big: false, cheers: 0 },
    { id: 'badge:perfect_first', kind: 'badge', key: 'perfect_first', category: 'accuracy', title: 'Perfect!', icon: '🎯', detail: 'Get every answer right in a round of 10 or more.', at: '2026-11-10T10:00:00Z', big: false, cheers: 0 },
  ],
};

/** achievement_share_info for a student (null = me). Resolves null when off or failing. */
export function loadShareInfo(studentId = null, { force = false } = {}) {
  if (!studentId && infoPromise && !force) return infoPromise;
  const p = (async () => {
    let supabase = null;
    try { supabase = await getSupabase(); } catch { supabase = null; }
    if (!supabase) return DEMO_INFO;
    try {
      const { data, error } = await supabase.rpc('achievement_share_info', studentId ? { p_student: studentId } : {});
      if (error || !data?.enabled) return null;
      return data;
    } catch {
      return null;
    }
  })();
  if (!studentId) infoPromise = p;
  return p;
}

function ensureStyles(doc = document) {
  if (doc.getElementById('sh-styles')) return;
  const style = doc.createElement('style');
  style.id = 'sh-styles';
  style.textContent = `
  .sh-overlay { position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center; padding: 16px;
    background: rgba(15, 23, 42, .72); backdrop-filter: blur(3px); animation: sh-fade .25s ease-out; }
  .sh-box { width: min(420px, 100%); max-height: 100%; overflow: auto; text-align: center; color: #fff; }
  .sh-kicker { font-weight: 800; letter-spacing: .08em; font-size: 13px; color: #FDE68A; margin: 0 0 10px;
    animation: sh-pop .5s .15s both cubic-bezier(.2,1.6,.4,1); }
  .sh-stage { position: relative; perspective: 900px; margin: 0 auto 14px; width: min(320px, 82vw); }
  .sh-card { position: relative; border-radius: 22px; overflow: hidden; box-shadow: 0 18px 50px rgba(0,0,0,.45);
    transform-origin: 50% 60%; animation: sh-flip .8s cubic-bezier(.2,1.3,.4,1) both; }
  .sh-card canvas { display: block; width: 100%; height: auto; }
  .sh-card::after { content: ''; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(115deg, transparent 30%, rgba(255,255,255,.55) 45%, transparent 60%);
    transform: translateX(-120%); animation: sh-shine 1.6s .8s ease-in-out 2; }
  .sh-glow { position: absolute; inset: -30px; border-radius: 50%; z-index: -1;
    background: radial-gradient(circle, rgba(253,230,138,.55), transparent 65%); animation: sh-pulse 2.2s ease-in-out infinite; }
  .sh-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; animation: sh-rise .4s .6s both ease-out; }
  .sh-actions .btn { min-width: 120px; }
  .sh-btn-share { background: linear-gradient(135deg, #F59E0B, #EF4444); color: #fff; border: 0; font-weight: 800; }
  .sh-note { font-size: 12px; opacity: .8; margin: 10px 0 0; }
  .sh-close { margin-top: 10px; background: none; border: 0; color: #fff; text-decoration: underline; cursor: pointer; font: inherit; }
  @keyframes sh-fade { from { opacity: 0 } }
  @keyframes sh-flip { 0% { transform: rotateY(90deg) scale(.6); opacity: 0 } 60% { transform: rotateY(-12deg) scale(1.04); opacity: 1 } 100% { transform: none } }
  @keyframes sh-shine { to { transform: translateX(120%) } }
  @keyframes sh-pulse { 50% { transform: scale(1.08); opacity: .7 } }
  @keyframes sh-pop { 0% { transform: scale(.3); opacity: 0 } 100% { transform: none; opacity: 1 } }
  @keyframes sh-rise { from { transform: translateY(14px); opacity: 0 } }
  .sh-still * { animation: none !important; }
  @media (prefers-reduced-motion: reduce) { .sh-overlay *, .sh-overlay { animation: none !important; } }

  /* Share buttons and wins strip used on the profile */
  .sh-mini { display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; padding: 3px 10px; border-radius: 999px;
    border: 1px solid #F59E0B; background: #FFFBEB; color: #92400E; font-size: 12px; font-weight: 700; cursor: pointer; }
  .sh-mini:hover { background: #FEF3C7; }
  .sh-wins { display: flex; gap: 12px; overflow-x: auto; padding: 6px 2px 10px; scroll-snap-type: x mandatory; }
  .sh-win { flex: 0 0 150px; scroll-snap-align: start; border-radius: 18px; padding: 14px 10px 12px; text-align: center; color: #fff;
    background: linear-gradient(150deg, #1A2952, #2563EB); position: relative; overflow: hidden;
    animation: sh-pop .5s both cubic-bezier(.2,1.6,.4,1); animation-delay: calc(var(--i, 0) * 80ms); }
  .sh-win.is-big { background: linear-gradient(150deg, #92400E, #F59E0B); }
  .sh-win::after { content: ''; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(115deg, transparent 35%, rgba(255,255,255,.35) 50%, transparent 65%);
    transform: translateX(-130%); animation: sh-shine 3s calc(1s + var(--i, 0) * 300ms) ease-in-out infinite; }
  .sh-win-ic { font-size: 44px; display: block; filter: drop-shadow(0 4px 8px rgba(0,0,0,.3)); animation: sh-bob 2.6s ease-in-out infinite; }
  .sh-win b { display: block; font-size: 14px; margin: 6px 0 2px; line-height: 1.2; }
  .sh-win small { display: block; font-size: 11px; opacity: .85; }
  .sh-win .sh-cheer { position: absolute; top: 6px; right: 8px; font-size: 11px; background: rgba(0,0,0,.25); border-radius: 999px; padding: 1px 6px; }
  .sh-win-btns { display: flex; gap: 6px; justify-content: center; margin-top: 8px; flex-wrap: wrap; }
  .sh-win-btns button, .sh-win-btns a { font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 9px; border: 0; cursor: pointer;
    background: #fff; color: #1A2952; text-decoration: none; }
  @keyframes sh-bob { 50% { transform: translateY(-5px) rotate(-4deg) } }
  @media (prefers-reduced-motion: reduce) { .sh-win, .sh-win::after, .sh-win-ic { animation: none !important; } }
  `;
  doc.head.appendChild(style);
}

export { ensureStyles as ensureShareStyles };

/**
 * Opens the dialog. model: from shareCardModel / collectibleShareModel.
 * certificateHref: link to the certificate page for big wins (optional).
 */
export async function openShareDialog({ model, certificateHref = '', celebrateIt = true } = {}) {
  if (!model || typeof document === 'undefined') return;
  ensureStyles();
  document.querySelector('.sh-overlay')?.remove();
  const still = getMotionLevel?.() === 'off';
  const overlay = document.createElement('div');
  overlay.className = `sh-overlay${still ? ' sh-still' : ''}`;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `Share: ${model.title}`);
  const canShareFiles = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function';
  overlay.innerHTML = `
    <div class="sh-box">
      <p class="sh-kicker">${model.kind === 'card' ? '🃏 Show off your card!' : '🎉 Share your win!'}</p>
      <div class="sh-stage"><div class="sh-glow" aria-hidden="true"></div><div class="sh-card"><canvas aria-label="Share card for ${esc(model.title)}"></canvas></div></div>
      <div class="sh-actions">
        <button type="button" class="btn sh-btn-share" data-sh="share">📲 ${canShareFiles ? 'Share' : 'Share / save'}</button>
        <button type="button" class="btn btn-outline" data-sh="save" style="background:#fff">⬇️ Save image</button>
        ${certificateHref ? `<a class="btn btn-outline" style="background:#fff" href="${esc(certificateHref)}">🎓 Certificate</a>` : ''}
      </div>
      <p class="sh-note">Only your first name and centre are on the picture.</p>
      <button type="button" class="sh-close" data-sh="close">Close</button>
    </div>`;
  document.body.appendChild(overlay);
  const canvas = overlay.querySelector('canvas');
  const drawn = drawShareCard(canvas, model).catch((err) => { console.warn('Share card failed:', err); return null; });
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', async (e) => {
    if (e.target === overlay) { close(); return; }
    const act = e.target.closest('[data-sh]')?.dataset.sh;
    if (!act) return;
    if (act === 'close') { close(); return; }
    await drawn;
    const blob = await canvasToBlob(canvas);
    const name = shareFileName(model, model.kind === 'card' ? 'card' : 'achievement');
    if (act === 'save') downloadBlob(blob, name);
    else await shareOrDownload(blob, name, shareText(model));
  });
  overlay.querySelector('[data-sh="share"]')?.focus();
  if (celebrateIt) setTimeout(() => celebrate(model.big ? 'big' : 'small', overlay.querySelector('.sh-card')), still ? 0 : 450);
}
