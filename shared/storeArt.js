/**
 * Trendz Tracker - store extras art and data (shared/storeArt.js)
 *
 * Original drawings and settings for the store shelves that are not avatar parts:
 * pets, duel runners, victory and entrance effects, duel emote packs, virtual abacus
 * skins and correct-answer sound packs. Pure data and string builders (no DOM), so
 * the browser and node tests both import it. The database decides what a student
 * owns and has equipped (student_style.extras); this file only draws.
 */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const svg = (body, label, box = '0 0 64 64') => `<svg viewBox="${box}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(label)}">${body}</svg>`;
const eyes = (x1, x2, y, r = 2.4) => `<circle cx="${x1}" cy="${y}" r="${r}" fill="#1F2430"/><circle cx="${x2}" cy="${y}" r="${r}" fill="#1F2430"/><circle cx="${x1 + 0.8}" cy="${y - 0.8}" r=".8" fill="#fff"/><circle cx="${x2 + 0.8}" cy="${y - 0.8}" r=".8" fill="#fff"/>`;

/* ----------------------------------------------------------------- Pets */
const PET_ART = {
  hamster: () => `<ellipse cx="32" cy="40" rx="20" ry="17" fill="#E8B07A"/><ellipse cx="32" cy="44" rx="12" ry="10" fill="#FBE3C5"/><circle cx="18" cy="24" r="6" fill="#E8B07A"/><circle cx="46" cy="24" r="6" fill="#E8B07A"/><circle cx="18" cy="24" r="3" fill="#F7A8B8"/><circle cx="46" cy="24" r="3" fill="#F7A8B8"/>${eyes(25, 39, 34)}<ellipse cx="32" cy="39" rx="2" ry="1.4" fill="#C2410C"/><circle cx="20" cy="40" r="3.5" fill="#F7A8B8" opacity=".6"/><circle cx="44" cy="40" r="3.5" fill="#F7A8B8" opacity=".6"/><rect x="28" y="46" width="8" height="8" rx="2" fill="#22C55E"/><path d="M30 50 h4 M32 48 v4" stroke="#fff" stroke-width="1.4"/>`,
  turtle: () => `<ellipse cx="32" cy="44" rx="22" ry="12" fill="#16A34A"/><path d="M12 44 C12 28 52 28 52 44Z" fill="#15803D"/>${[20, 28, 36, 44].map((x) => `<line x1="${x}" y1="32" x2="${x}" y2="44" stroke="#8A5A2B" stroke-width="1.2"/><ellipse cx="${x}" cy="${x % 8 ? 36 : 40}" rx="3" ry="2.2" fill="#F59E0B"/>`).join('')}<rect x="12" y="38.5" width="40" height="2" fill="#8A5A2B"/><circle cx="56" cy="40" r="7" fill="#4ADE80"/>${eyes(55, 59, 38, 1.6)}<ellipse cx="16" cy="54" rx="4" ry="3" fill="#4ADE80"/><ellipse cx="46" cy="54" rx="4" ry="3" fill="#4ADE80"/>`,
  cat: () => `<path d="M50 50 C60 46 60 34 54 32" fill="none" stroke="#94A3B8" stroke-width="5" stroke-linecap="round"/><ellipse cx="32" cy="46" rx="16" ry="13" fill="#94A3B8"/><circle cx="32" cy="26" r="13" fill="#A3AFC2"/><path d="M21 20 L20 8 L29 15Z M43 20 L44 8 L35 15Z" fill="#A3AFC2"/><path d="M22 17 L21.5 11 L26 15Z M42 17 L42.5 11 L38 15Z" fill="#F7A8B8"/>${eyes(27, 37, 25)}<path d="M30 30 L32 32 L34 30" fill="none" stroke="#475569" stroke-width="1.2"/><text x="32" y="52" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="12" fill="#fff">π</text>`,
  pup: () => `<ellipse cx="32" cy="46" rx="16" ry="12" fill="#D6A267"/><circle cx="32" cy="27" r="14" fill="#E2B57E"/><ellipse cx="18" cy="28" rx="5" ry="10" fill="#8A5A2B" transform="rotate(15 18 28)"/><ellipse cx="46" cy="28" rx="5" ry="10" fill="#8A5A2B" transform="rotate(-15 46 28)"/>${eyes(27, 37, 25)}<ellipse cx="32" cy="32" rx="3" ry="2.2" fill="#1F2430"/><path d="M29 35 Q32 38 35 35" fill="none" stroke="#7A2E2E" stroke-width="1.4"/><path d="M22 40 Q32 44 42 40" fill="none" stroke="#2F80ED" stroke-width="3"/><rect x="28" y="41" width="8" height="10" rx="1.5" fill="#334155"/><rect x="29.5" y="42.5" width="5" height="2.4" fill="#A7F3D0"/>`,
  penguin: () => `<ellipse cx="32" cy="36" rx="18" ry="24" fill="#1F2937"/><ellipse cx="32" cy="40" rx="12" ry="18" fill="#F8FAFC"/>${eyes(27, 37, 26)}<path d="M29 31 L32 35 L35 31Z" fill="#F59E0B"/><ellipse cx="25" cy="59" rx="5" ry="2.4" fill="#F59E0B"/><ellipse cx="39" cy="59" rx="5" ry="2.4" fill="#F59E0B"/><ellipse cx="14" cy="40" rx="4" ry="10" fill="#1F2937" transform="rotate(15 14 40)"/><ellipse cx="50" cy="40" rx="4" ry="10" fill="#1F2937" transform="rotate(-15 50 40)"/>`,
  phoenix: () => `<path d="M30 40 C20 50 10 56 4 58 C12 50 14 46 18 44 C10 46 6 44 2 42 C12 40 20 38 26 34Z" fill="#F97316"/><path d="M28 40 C22 48 16 54 10 58 C18 54 24 50 30 44Z" fill="#FACC15"/><ellipse cx="36" cy="34" rx="12" ry="10" fill="#EA580C"/><path d="M30 30 C34 18 46 16 54 22 C46 22 42 26 40 32Z" fill="#FB923C"/><circle cx="46" cy="26" r="7" fill="#F97316"/>${eyes(45, 49, 25, 1.6)}<path d="M52 27 L58 28 L52 30Z" fill="#FACC15"/><path d="M44 19 L42 12 L46 17 L48 10 L49 18Z" fill="#FACC15"/><text x="34" y="38" text-anchor="middle" font-family="Arial Black,Arial" font-size="8" fill="#FEF3C7">9</text>`,
  beetle: () => `<ellipse cx="32" cy="38" rx="17" ry="20" fill="#7C3AED"/><path d="M32 18 L32 58" stroke="#4C1D95" stroke-width="2"/><ellipse cx="26" cy="32" rx="4" ry="6" fill="#C4B5FD" opacity=".55"/><circle cx="32" cy="16" r="8" fill="#4C1D95"/>${eyes(29, 35, 15, 1.6)}<path d="M26 10 L22 4 M38 10 L42 4" stroke="#4C1D95" stroke-width="2" stroke-linecap="round"/><path d="M15 32 L7 28 M15 40 L6 40 M15 48 L7 52 M49 32 L57 28 M49 40 L58 40 M49 48 L57 52" stroke="#4C1D95" stroke-width="2.2" stroke-linecap="round"/><path d="M26 6 L28 2 L32 5 L36 2 L38 6Z" fill="#F2B630"/>`,
};

/* --------------------------------------------------------- Duel runners */
// Small sprites for the live-duel progress bar (default: the running figure emoji).
const RUNNER_ART = {
  bead: () => `<ellipse cx="16" cy="16" rx="13" ry="9" fill="#E0884B" stroke="#8F3F10" stroke-width="1.5"/><ellipse cx="12" cy="12" rx="4" ry="2" fill="#FFD3A6"/><rect x="15" y="3" width="2" height="26" fill="#6B4423"/>`,
  plane: () => `<path d="M2 16 L30 4 L20 28 L15 19Z" fill="#F8FAFC" stroke="#64748B" stroke-width="1.2" stroke-linejoin="round"/><path d="M15 19 L30 4" stroke="#64748B" stroke-width="1"/>`,
  rocket: () => `<g transform="rotate(90 16 16)"><path d="M16 2 C22 8 22 20 20 24 L12 24 C10 20 10 8 16 2Z" fill="#E5E7EB" stroke="#64748B"/><circle cx="16" cy="12" r="3" fill="#38BDF8"/><path d="M12 24 L8 28 L12 20Z M20 24 L24 28 L20 20Z" fill="#EF4444"/><path d="M13 24 L16 31 L19 24Z" fill="#F59E0B"/></g>`,
  racecar: () => `<path d="M3 20 L7 12 L20 11 L27 16 L30 20 L30 23 L3 23Z" fill="#EF4444"/><path d="M9 13 L18 12 L22 16 L9 16Z" fill="#BFDBFE"/><circle cx="9" cy="24" r="4" fill="#1F2937"/><circle cx="24" cy="24" r="4" fill="#1F2937"/><text x="16" y="21" text-anchor="middle" font-family="Arial Black,Arial" font-size="5" fill="#fff">1</text>`,
  comet: () => `<path d="M2 10 L18 14 L2 22 L10 16Z" fill="#A5F3FC" opacity=".8"/><circle cx="22" cy="16" r="8" fill="#60A5FA"/><circle cx="20" cy="13" r="2.5" fill="#E0F2FE"/>`,
  lightning: () => `<path d="M18 2 L6 18 L14 18 L10 30 L26 12 L17 12 L22 2Z" fill="#FACC15" stroke="#CA8A04" stroke-width="1.4" stroke-linejoin="round"/>`,
  flame: () => `<path d="M16 30 C6 28 4 18 10 10 C10 16 14 16 14 12 C14 6 18 4 20 2 C20 10 28 12 26 22 C25 27 21 30 16 30Z" fill="#F97316"/><path d="M16 28 C11 27 10 22 13 18 C14 21 17 21 17 18 C19 20 22 22 20 26 C19 27 18 28 16 28Z" fill="#FACC15"/>`,
};

/* ------------------------------------------------- Victory and entrance */
// Each effect: an icon for the shop and a list of particles for the animation.
// The page adds the CSS (storeFxCss) once; motion is skipped for reduced motion.
const VICTORY = {
  confetti: { icon: '🎉', bits: ['#F43F5E', '#22C55E', '#3B82F6', '#F59E0B', '#A855F7'], shape: 'square' },
  fireworks: { icon: '🎆', bits: ['#F59E0B', '#F43F5E', '#38BDF8', '#FDE68A'], shape: 'spark' },
  beads: { icon: '🧮', bits: ['#E0884B', '#2F80ED', '#EC4899', '#22C55E'], shape: 'bead' },
  trophy: { icon: '🏆', bits: ['#F2B630', '#FDE68A'], shape: 'star', hero: '🏆' },
  crown: { icon: '👑', bits: ['#F2B630', '#FFF7C2', '#E0A11B'], shape: 'star', hero: '👑' },
  spotlight: { icon: '🌟', bits: ['#FEF3C7', '#FDE68A', '#FFFFFF'], shape: 'ray', hero: '🌟' },
};
const ENTRANCE = {
  spark: { icon: '✨', bits: ['#FDE68A', '#FFFFFF', '#F59E0B'], shape: 'spark' },
  whoosh: { icon: '💨', bits: ['#BAE6FD', '#E0F2FE', '#7DD3FC'], shape: 'streak' },
  portal: { icon: '🌀', bits: ['#A855F7', '#22D3EE', '#F0ABFC'], shape: 'ring' },
  thunder: { icon: '⚡', bits: ['#FACC15', '#FEF9C3', '#60A5FA'], shape: 'bolt' },
};

/* --------------------------------------------------- Duel emote packs */
// Preset emotes only (no free text). The 6 base emotes are in shared/liveDuel.js;
// these keys must match live_duel_emote_pack() in the database.
export const EMOTE_PACKS = Object.freeze({
  cheer: Object.freeze({ star: '🌟', rocket: '🚀', hundred: '💯' }),
  brainy: Object.freeze({ brain: '🧠', abacus: '🧮', zap: '⚡' }),
  sporty: Object.freeze({ trophy: '🏆', target: '🎯', strong: '💪' }),
});

/* ------------------------------------------------- Virtual abacus skins */
export const ABACUS_SKINS = Object.freeze({
  wood: { frame: '#8a5a2b', face: '#f6ead7', rod: '#6b4a2a', off: ['#e8913d', '#b8561b', '#8f3f10'], on: ['#ffd36a', '#e09a12', '#a86b00'] },
  candy: { frame: '#EC4899', face: '#FFF1F7', rod: '#F9A8D4', off: ['#FBCFE8', '#F472B6', '#BE185D'], on: ['#BBF7D0', '#4ADE80', '#15803D'] },
  neon: { frame: '#0F172A', face: '#111827', rod: '#22D3EE', off: ['#C084FC', '#9333EA', '#581C87'], on: ['#67E8F9', '#06B6D4', '#0E7490'], glow: '#22D3EE' },
  crystal: { frame: '#93C5FD', face: '#F0F9FF', rod: '#BAE6FD', off: ['#FFFFFF', '#BAE6FD', '#7DD3FC'], on: ['#FFFFFF', '#C4B5FD', '#8B5CF6'] },
  gold: { frame: '#A16207', face: '#FFFBEB', rod: '#CA8A04', off: ['#FDE68A', '#EAB308', '#A16207'], on: ['#FFFFFF', '#FDE047', '#CA8A04'] },
  galaxy: { frame: '#1E1B4B', face: '#0B1026', rod: '#A78BFA', off: ['#F0ABFC', '#7C3AED', '#3B0764'], on: ['#FDE68A', '#F59E0B', '#B45309'], glow: '#A78BFA' },
});

/* ------------------------------------------- Correct-answer sound packs */
// Notes: [startSec, freq, durSec, wave, gain]. Replaces only the "correct" cue, and only
// when the student's own sound settings already allow sound (js/feedback.js).
export const SOUND_PACKS = Object.freeze({
  classic: null,
  chime: [[0, 1046.5, 0.18, 'sine', 0.45], [0.06, 1568, 0.22, 'sine', 0.3]],
  arcade: [[0, 987.77, 0.06, 'square', 0.18], [0.06, 1318.51, 0.14, 'square', 0.18]],
  marimba: [[0, 523.25, 0.12, 'triangle', 0.55], [0.08, 783.99, 0.16, 'triangle', 0.45]],
  star: [[0, 1318.51, 0.06, 'sine', 0.35], [0.05, 1567.98, 0.06, 'sine', 0.3], [0.1, 2093, 0.16, 'sine', 0.25]],
});

/* ------------------------------------------------------------- Exports */
export const EXTRA_SLOTS = Object.freeze(['pet', 'runner', 'victory', 'entrance', 'abacus_skin', 'sound_pack']);
/** The free starting choice for each slot (null = nothing shown). */
export const EXTRA_DEFAULTS = Object.freeze({ pet: null, runner: null, victory: null, entrance: null, abacus_skin: 'wood', sound_pack: 'classic' });

export const STORE_ART_VALUES = {
  pet: Object.keys(PET_ART),
  runner: Object.keys(RUNNER_ART),
  victory: Object.keys(VICTORY),
  entrance: Object.keys(ENTRANCE),
  emote_pack: Object.keys(EMOTE_PACKS),
  abacus_skin: Object.keys(ABACUS_SKINS),
  sound_pack: Object.keys(SOUND_PACKS),
};

export function petSvg(key, label = 'Pet') {
  return PET_ART[key] ? svg(PET_ART[key](), label) : '';
}

/** Runner sprite for the duel bar, or '' for the default emoji. */
export function runnerSvg(key, label = 'Runner') {
  return RUNNER_ART[key] ? svg(RUNNER_ART[key](), label, '0 0 32 32') : '';
}

function abacusThumb(key) {
  const k = ABACUS_SKINS[key] || ABACUS_SKINS.wood;
  let s = `<rect x="4" y="8" width="56" height="48" rx="6" fill="${k.frame}"/><rect x="9" y="13" width="46" height="38" rx="3" fill="${k.face}"/><rect x="9" y="25" width="46" height="3" fill="${k.frame}"/>`;
  [17, 27, 37, 47].forEach((x, i) => {
    s += `<line x1="${x}" y1="13" x2="${x}" y2="51" stroke="${k.rod}" stroke-width="1.6"/>`;
    s += `<ellipse cx="${x}" cy="${i % 2 ? 21 : 18}" rx="4.6" ry="3" fill="${i % 2 ? k.on[1] : k.off[1]}"/>`;
    for (let b = 0; b < 3; b++) s += `<ellipse cx="${x}" cy="${33 + b * 6 + (b < i % 3 ? -2 : 0)}" rx="4.6" ry="2.6" fill="${b < i % 3 ? k.on[1] : k.off[1]}"/>`;
  });
  return s;
}

function bigIcon(ch, bg) {
  return `<circle cx="32" cy="32" r="28" fill="${bg}"/><text x="32" y="42" text-anchor="middle" font-size="28">${ch}</text>`;
}

/** Shop thumbnail for any extras item key ('pet.cat', 'runner.rocket', ...). */
export function extraThumbSvg(itemKey, label = itemKey) {
  const [slot, value] = String(itemKey).split('.');
  if (slot === 'pet') return petSvg(value, label);
  if (slot === 'runner') return svg(`<rect x="2" y="26" width="60" height="12" rx="6" fill="#E5E7EB"/><rect x="2" y="26" width="40" height="12" rx="6" fill="#60A5FA"/><g transform="translate(30 16)">${RUNNER_ART[value] ? RUNNER_ART[value]() : ''}</g>`, label);
  if (slot === 'victory') return svg(bigIcon(VICTORY[value]?.icon || '🎉', '#FEF3C7'), label);
  if (slot === 'entrance') return svg(bigIcon(ENTRANCE[value]?.icon || '✨', '#E0F2FE'), label);
  if (slot === 'emote_pack') {
    const icons = Object.values(EMOTE_PACKS[value] || {});
    return svg(`<rect x="2" y="12" width="60" height="40" rx="12" fill="#EEF2FF"/>${icons.map((ic, i) => `<text x="${14 + i * 18}" y="40" text-anchor="middle" font-size="16">${ic}</text>`).join('')}`, label);
  }
  if (slot === 'abacus_skin') return svg(abacusThumb(value), label);
  if (slot === 'sound_pack') {
    const notes = SOUND_PACKS[value] || [[0, 660], [0.07, 880]];
    return svg(`<rect x="2" y="8" width="60" height="48" rx="12" fill="#ECFDF5"/><path d="M14 26 h6 l8 -7 v26 l-8 -7 h-6Z" fill="#10B981"/>${notes.map((n, i) => `<rect x="${34 + i * 8}" y="${44 - Math.min(26, n[1] / 80)}" width="5" height="${Math.min(26, n[1] / 80)}" rx="2" fill="#34D399"/>`).join('')}`, label);
  }
  return '';
}

/** CSS for one abacus skin, scoped to `.ab-frame[data-skin="key"]`. */
export function abacusSkinCss(key) {
  const k = ABACUS_SKINS[key];
  if (!k || key === 'wood') return '';
  // :root lifts it above the dark-theme frame colours in css/practiceGames.css.
  const sel = `:root .ab-frame[data-skin="${key}"]`;
  const grad = (c) => `radial-gradient(ellipse at 50% 35%, ${c[0]} 0%, ${c[1]} 70%, ${c[2]} 100%)`;
  return `${sel}{border-color:${k.frame};background:${k.face};${k.glow ? `box-shadow:0 0 18px ${k.glow}66;` : ''}}`
    + `${sel} .ab-rod::before{background:${k.rod}}${sel} .ab-beam{background:${k.frame}}${sel} .ab-beam::after{background:${k.face}}`
    + `${sel} .ab-bead{background:${grad(k.off)}}${sel} .ab-bead.is-on{background:${grad(k.on)}${k.glow ? `;box-shadow:0 0 8px ${k.glow}` : ''}}`;
}

/** Particle burst HTML for a victory or entrance effect (null when unknown). */
export function fxHtml(kind, key, { count = 18 } = {}) {
  const fx = (kind === 'victory' ? VICTORY : ENTRANCE)[key];
  if (!fx) return null;
  let bits = '';
  for (let i = 0; i < count; i++) {
    const a = Math.round((i / count) * 360);
    const d = 40 + ((i * 37) % 50);
    const c = fx.bits[i % fx.bits.length];
    bits += `<i class="sfx-bit sfx-${fx.shape}" style="--a:${a}deg;--d:${d}px;--c:${c};--t:${(i % 5) * 60}ms"></i>`;
  }
  return `<span class="sfx sfx-${kind}" aria-hidden="true">${fx.hero ? `<b class="sfx-hero">${fx.hero}</b>` : ''}${bits}</span>`;
}

/** Shared CSS for fxHtml(); add once per page. */
export const STORE_FX_CSS = `
.sfx{position:absolute;inset:0;pointer-events:none;display:grid;place-items:center;overflow:visible;z-index:5}
.sfx-bit{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;background:var(--c);opacity:0;animation:sfx-fly 1.1s ease-out var(--t) forwards}
.sfx-square{border-radius:2px}.sfx-spark{border-radius:50%;width:6px;height:6px;box-shadow:0 0 6px var(--c)}
.sfx-bead{border-radius:50%/40%;width:12px;height:8px}.sfx-star{clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);width:12px;height:12px}
.sfx-ray{width:3px;height:26px;border-radius:2px}.sfx-streak{width:26px;height:3px;border-radius:2px}
.sfx-ring{border-radius:50%;background:none;border:2px solid var(--c);width:14px;height:14px}
.sfx-bolt{clip-path:polygon(55% 0,20% 55%,45% 55%,35% 100%,80% 40%,55% 40%);width:12px;height:18px}
.sfx-hero{font-size:44px;animation:sfx-pop .9s cubic-bezier(.2,1.6,.4,1) both}
@keyframes sfx-fly{0%{opacity:1;transform:rotate(var(--a)) translateY(0) scale(.6)}80%{opacity:1}100%{opacity:0;transform:rotate(var(--a)) translateY(calc(var(--d) * -1)) scale(1)}}
@keyframes sfx-pop{0%{transform:scale(0) translateY(20px)}100%{transform:scale(1) translateY(0)}}
@media (prefers-reduced-motion: reduce){.sfx-bit{animation:none;opacity:0}.sfx-hero{animation:none}}
`;
