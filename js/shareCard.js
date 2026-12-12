/**
 * Trendz Tracker - share cards and certificate images (js/shareCard.js)
 *
 * Pure helpers (tested with node --test tests/achievementSharing.test.js) plus canvas
 * drawing that runs only in the browser. No libraries: plain <canvas>.
 *
 * Privacy (Parth, 2026-12-12): a public share card shows the student's FIRST NAME and
 * centre only. The full name appears only on the certificate.
 *
 * Moments come from the achievement_share_info RPC (migration 62):
 *   { id: 'badge:<key>' | 'award:<id>' | 'level:<level>', kind, key, category, title,
 *     icon, detail, at, big, cheers }
 */

const IST = 'Asia/Kolkata';
const BRAND_NAVY = '#1A2952';
export const LOGO_SRC = '/brand/trendz-edutech-logo.png';
export const CERTIFICATE_KINDS = Object.freeze(['rank', 'award', 'league', 'level']);

const RARITY_TEXT = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
const RARITY_COLOURS = {
  common: ['#475569', '#94A3B8'],
  rare: ['#1D4ED8', '#60A5FA'],
  epic: ['#6D28D9', '#C084FC'],
  legendary: ['#B45309', '#FCD34D'],
};

function siteHost() {
  try {
    const host = globalThis.location?.host || '';
    return host && !/^(localhost|127\.)/.test(host) ? host : 'trendz-tracker.vercel.app';
  } catch {
    return 'trendz-tracker.vercel.app';
  }
}

export function firstNameOf(info) {
  const first = String(info?.first_name || '').trim()
    || String(info?.full_name || '').trim().split(/\s+/)[0] || '';
  return first || 'A Trendz star';
}

export function formatDay(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

function longDay(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

/** Does this moment come with a certificate (big win)? */
export function isCertificateMoment(m) {
  if (!m) return false;
  if (m.kind === 'level_up' || m.kind === 'award') return true;
  return CERTIFICATE_KINDS.includes(m.category);
}

/** Kicker line on the share card. */
function kickerFor(m) {
  if (m?.kind === 'level_up') return 'LEVEL UP!';
  if (m?.kind === 'award') return 'TOP OF THE CLASS';
  if (m?.category === 'rank') return 'NEW RANK';
  if (m?.category === 'streak') return 'STREAK';
  if (m?.category === 'improvement') return 'NEW RECORD';
  return 'BADGE UNLOCKED';
}

/** Model for the public share card. First name + centre only. */
export function shareCardModel(info, moment, { site = siteHost() } = {}) {
  return {
    kind: 'moment',
    big: isCertificateMoment(moment),
    name: firstNameOf(info),
    centre: String(info?.centre_name || '').trim(),
    kicker: kickerFor(moment),
    icon: moment?.icon || '🏅',
    title: String(moment?.title || 'Achievement'),
    detail: String(moment?.detail || ''),
    date: formatDay(moment?.at),
    site,
  };
}

/** Model for a collectible card share. */
export function collectibleShareModel(info, card, { site = siteHost() } = {}) {
  const rarity = RARITY_TEXT[card?.rarity] ? card.rarity : 'common';
  return {
    kind: 'card',
    big: rarity === 'legendary' || rarity === 'epic',
    name: firstNameOf(info),
    centre: String(info?.centre_name || '').trim(),
    kicker: `${RARITY_TEXT[rarity].toUpperCase()} CARD COLLECTED`,
    icon: '🃏',
    title: String(card?.name || 'Card'),
    detail: String(card?.subtitle || ''),
    number: Number(card?.number) || 0,
    cardKey: String(card?.key || ''),
    rarity,
    date: formatDay(new Date()),
    site,
  };
}

/** Model for the certificate (full name). */
export function certificateModelFromMoment(info, moment) {
  return {
    name: String(info?.full_name || '').trim() || firstNameOf(info),
    centre: String(info?.centre_name || '').trim(),
    title: String(moment?.title || ''),
    icon: moment?.icon || '🏅',
    detail: String(moment?.detail || ''),
    level: String(info?.level || ''),
    date: longDay(moment?.at),
  };
}

/** Old links were /pages/certificate.html?badge=<key>. */
export function momentFromLegacyBadge(info, badgeKey) {
  const list = Array.isArray(info?.moments) ? info.moments : [];
  const key = String(badgeKey || '');
  if (key === 'star_month' || key === 'week_champion') {
    const kind = key === 'star_month' ? 'month' : 'week';
    return list.find((m) => m.kind === 'award' && m.key === kind) || null;
  }
  return list.find((m) => m.id === `badge:${key}`) || null;
}

export function shareText(model) {
  const who = model?.name || 'I';
  const what = model?.kind === 'card' ? `collected the ${model.title} card` : `earned "${model.title}"`;
  const where = model?.centre ? ` at ${model.centre}` : '';
  return `${who} ${what}${where} with Trendz Abacus! 🧮✨ ${model?.site ? `https://${model.site}` : ''}`.trim();
}

export function shareFileName(model, prefix = 'achievement') {
  const slug = String(model?.title || 'trendz').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'trendz';
  return `trendz-${prefix}-${slug}.png`;
}

/** Greedy word wrap. measure(text) returns a width. */
export function wrapLines(text, maxWidth, measure) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && measure(next) > maxWidth) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// ---------------------------------------------------------------------------
// Browser-only drawing
// ---------------------------------------------------------------------------
const imageCache = new Map();
export function loadImage(src) {
  if (imageCache.has(src)) return imageCache.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  imageCache.set(src, p);
  return p;
}

function svgImage(svg) {
  const withNs = svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(withNs)}`);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWrapped(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const lines = wrapLines(text, maxWidth, (s) => ctx.measureText(s).width).slice(0, maxLines);
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight));
  return lines.length * lineHeight;
}

const SANS = '"Bricolage Grotesque", "Inter", "Segoe UI", system-ui, sans-serif';
const BODY = '"Inter", "Segoe UI", system-ui, sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function paletteFor(model) {
  if (model.kind === 'card') return RARITY_COLOURS[model.rarity] || RARITY_COLOURS.common;
  return model.big ? ['#92400E', '#F59E0B'] : [BRAND_NAVY, '#2563EB'];
}

/** Draws the 1080x1350 (4:5) share card. Resolves when the logo / art is drawn. */
export async function drawShareCard(canvas, model) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const [c1, c2] = paletteFor(model);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, c1);
  bg.addColorStop(1, c2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Sun rays behind the medal.
  const cx = W / 2;
  const cy = 520;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  for (let i = 0; i < 18; i += 1) {
    ctx.rotate((Math.PI * 2) / 18);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-60, -900);
    ctx.lineTo(60, -900);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Confetti dots (fixed pattern so every card looks the same).
  const dots = ['#FDE68A', '#F9A8D4', '#A7F3D0', '#BFDBFE', '#FFFFFF'];
  for (let i = 0; i < 46; i += 1) {
    const x = (i * 197) % W;
    const y = 160 + ((i * 331) % 760);
    ctx.fillStyle = dots[i % dots.length];
    ctx.globalAlpha = 0.55;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(i);
    ctx.fillRect(-7, -3, 14, 6);
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // Logo on a white pill.
  const logo = await loadImage(LOGO_SRC);
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, cx - 165, 50, 330, 152, 28);
  ctx.fill();
  if (logo) ctx.drawImage(logo, cx - 135, 60, 270, 270 * (195 / 400));
  else {
    ctx.fillStyle = BRAND_NAVY;
    ctx.font = `800 52px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText('Trendz', cx, 134);
  }

  // Medal or collectible card.
  if (model.kind === 'card') {
    const cw = 330;
    const ch = 430;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 40;
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, cx - cw / 2, cy - ch / 2, cw, ch, 26);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 10;
    ctx.strokeStyle = c2;
    roundRect(ctx, cx - cw / 2 + 5, cy - ch / 2 + 5, cw - 10, ch - 10, 22);
    ctx.stroke();
    try {
      const { cardArtSvg } = await import('../shared/avatarArt.js');
      const art = await svgImage(cardArtSvg(model.cardKey, model.title));
      if (art) ctx.drawImage(art, cx - 130, cy - 170, 260, 260);
    } catch { /* art is optional */ }
    ctx.fillStyle = BRAND_NAVY;
    ctx.textAlign = 'center';
    ctx.font = `700 28px ${BODY}`;
    ctx.fillText(`#${String(model.number).padStart(2, '0')} · ${RARITY_TEXT[model.rarity]}`, cx, cy + 150);
  } else {
    const glow = ctx.createRadialGradient(cx, cy, 40, cx, cy, 260);
    glow.addColorStop(0, 'rgba(255,255,255,0.55)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 260, 0, Math.PI * 2);
    ctx.fill();
    const ring = ctx.createLinearGradient(cx - 180, cy - 180, cx + 180, cy + 180);
    ring.addColorStop(0, '#FDE68A');
    ring.addColorStop(0.5, '#F59E0B');
    ring.addColorStop(1, '#FEF3C7');
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(cx, cy, 185, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, 160, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `190px ${EMOJI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(model.icon, cx, cy + 10);
    ctx.textBaseline = 'alphabetic';
  }

  // Text block.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FDE68A';
  ctx.font = `800 40px ${SANS}`;
  ctx.fillText(model.kicker, cx, 840);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 80px ${SANS}`;
  let y = 930;
  y += drawWrapped(ctx, model.title, cx, y, W - 140, 88, 2);
  ctx.font = `500 36px ${BODY}`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  if (model.detail) y += drawWrapped(ctx, model.detail, cx, y + 4, W - 200, 46, 2);
  ctx.font = `700 46px ${SANS}`;
  ctx.fillStyle = '#FFFFFF';
  const who = model.centre ? `${model.name} · ${model.centre}` : model.name;
  ctx.fillText(who, cx, Math.max(y + 60, 1150));

  // Footer strip.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, H - 110, W, 110);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `600 32px ${BODY}`;
  ctx.textAlign = 'left';
  ctx.fillText('🧮 Trendz Abacus', 50, H - 44);
  ctx.textAlign = 'right';
  ctx.fillText(model.date ? `${model.date} · ${model.site}` : model.site, W - 50, H - 44);
  ctx.textAlign = 'left';
  return canvas;
}

/** Draws the landscape certificate (A4 proportions, 2000x1414). */
export async function drawCertificate(canvas, model) {
  const W = 2000;
  const H = 1414;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const cx = W / 2;
  const gold = '#B7791F';

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#FFFDF5');
  bg.addColorStop(1, '#FDF3D8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Corner flourishes.
  ctx.fillStyle = 'rgba(183,121,31,0.10)';
  [[0, 0], [W, 0], [0, H], [W, H]].forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 300, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.strokeStyle = BRAND_NAVY;
  ctx.lineWidth = 14;
  ctx.strokeRect(50, 50, W - 100, H - 100);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 4;
  ctx.strokeRect(80, 80, W - 160, H - 160);

  const logo = await loadImage(LOGO_SRC);
  if (logo) ctx.drawImage(logo, cx - 160, 120, 320, 320 * (195 / 400));

  ctx.textAlign = 'center';
  ctx.fillStyle = gold;
  ctx.font = `700 40px ${BODY}`;
  ctx.fillText('C E R T I F I C A T E   O F   A C H I E V E M E N T', cx, 350);
  ctx.fillStyle = '#475569';
  ctx.font = `italic 38px Georgia, "Times New Roman", serif`;
  ctx.fillText('This certificate is proudly presented to', cx, 440);

  ctx.fillStyle = BRAND_NAVY;
  ctx.font = `700 110px Georgia, "Times New Roman", serif`;
  ctx.fillText(model.name, cx, 580, W - 300);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 520, 615);
  ctx.lineTo(cx + 520, 615);
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = `italic 38px Georgia, "Times New Roman", serif`;
  ctx.fillText('for earning', cx, 690);

  ctx.font = `110px ${EMOJI}`;
  ctx.fillText(model.icon, cx, 830);
  ctx.fillStyle = BRAND_NAVY;
  ctx.font = `800 84px ${SANS}`;
  ctx.fillText(model.title, cx, 950, W - 300);
  ctx.fillStyle = '#334155';
  ctx.font = `500 38px ${BODY}`;
  if (model.detail) drawWrapped(ctx, model.detail, cx, 1020, W - 500, 50, 2);

  // Seal.
  const sx = W - 300;
  const sy = H - 290;
  ctx.fillStyle = gold;
  ctx.beginPath();
  for (let i = 0; i < 32; i += 1) {
    const r = i % 2 ? 105 : 120;
    const a = (i / 32) * Math.PI * 2;
    ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FDE68A';
  ctx.beginPath();
  ctx.arc(sx, sy, 85, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BRAND_NAVY;
  ctx.font = `800 30px ${SANS}`;
  ctx.fillText('TRENDZ', sx, sy - 8);
  ctx.font = `700 22px ${BODY}`;
  ctx.fillText('ABACUS', sx, sy + 26);

  // Footer: date, level, signature.
  const cols = [
    [420, model.date || ' ', 'Date'],
    [cx - 120, model.level || '—', 'Level'],
    [cx + 320, model.centre || ' ', 'Centre Head'],
  ];
  cols.forEach(([x, value, label], i) => {
    ctx.fillStyle = BRAND_NAVY;
    ctx.font = `700 36px ${BODY}`;
    if (i < 2) ctx.fillText(value, x, H - 250);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 170, H - 225);
    ctx.lineTo(x + 170, H - 225);
    ctx.stroke();
    ctx.fillStyle = '#64748B';
    ctx.font = `500 28px ${BODY}`;
    ctx.fillText(i === 2 && model.centre ? `Centre Head · ${model.centre}` : label, x, H - 185);
  });
  return canvas;
}

export function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Opens the phone's share sheet with the image when the browser can share files,
 * otherwise downloads it. Returns 'shared' | 'downloaded' | 'cancelled'.
 */
export async function shareOrDownload(blob, filename, text) {
  if (!blob) return 'cancelled';
  try {
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text, title: 'Trendz Abacus' });
      return 'shared';
    }
  } catch (err) {
    if (err?.name === 'AbortError') return 'cancelled';
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}
