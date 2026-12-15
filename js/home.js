// Trendz Abacus home page (landing.html). Works signed out: no portal imports.
// The 3D abacus (three.js) is loaded after first paint; until then, and without WebGL, a still picture shows.

const root = document.documentElement;
root.classList.add('js');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- Header: scrolled state and phone menu ---------- */
const header = document.querySelector('[data-header]');
const onScroll = () => header?.classList.toggle('is-scrolled', window.scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

const menuBtn = document.querySelector('[data-menu-toggle]');
const menu = document.querySelector('[data-menu]');
function setMenu(open) {
  if (!menuBtn || !menu) return;
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.querySelector('.sr-only').textContent = open ? 'Close menu' : 'Open menu';
  menu.hidden = !open;
}
menuBtn?.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
menu?.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menuBtn?.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); }
});
window.matchMedia('(min-width: 1081px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });

/* ---------- Hero: 3D abacus and the "make this number" game ---------- */
const host = document.querySelector('[data-abacus-host]');
const valueOut = document.querySelector('[data-abacus-value]');
const hint = document.querySelector('[data-play-hint]');
const challengeBtn = document.querySelector('[data-challenge]');
const clearBtn = document.querySelector('[data-clear]');
const START = 2026;
const TARGETS = [7, 15, 23, 48, 50, 99, 108, 256, 365, 1000, 1729, 4321];
let abacus = null;
let target = null;
let lastTarget = null;
let wins = 0;

const fmt = (n) => n.toLocaleString('en-IN');
function setHint(text, kind = '') {
  if (!hint) return;
  hint.textContent = text;
  hint.className = `play-hint${kind ? ` is-${kind}` : ''}`;
}
function onChange(v) {
  if (valueOut) valueOut.textContent = fmt(v);
  if (target !== null && v === target) {
    wins += 1;
    setHint(`That’s ${fmt(target)}. ${wins > 1 ? `${wins} in a row.` : 'Nicely done.'} Want another?`, 'win');
    if (challengeBtn) challengeBtn.textContent = 'Give me another number';
    target = null;
  }
}
challengeBtn?.addEventListener('click', () => {
  if (!abacus) return;
  const pool = TARGETS.filter((n) => n !== lastTarget && n <= (wins < 2 ? 99 : 9999));
  target = pool[Math.floor(Math.random() * pool.length)];
  lastTarget = target;
  abacus.setNumber(0);
  setHint(`Make ${fmt(target)}. Tap the beads; the ones rod is on the right.`, 'target');
  challengeBtn.textContent = 'Different number';
});
clearBtn?.addEventListener('click', () => {
  if (!abacus) return;
  abacus.setNumber(0);
  if (target === null) setHint('Cleared. Tap a bead to move it.');
});

async function startAbacus() {
  if (!host) return;
  try {
    const { mountAbacus } = await import('./abacus3d.js');
    abacus = mountAbacus(host, { onChange });
  } catch (err) {
    console.warn('3D abacus unavailable', err);
  }
  if (!abacus) {
    // No WebGL: the still picture stays and the game is hidden.
    document.querySelector('.play-card')?.setAttribute('hidden', '');
    return;
  }
  abacus.playIntro(START);
}
// Start after the first paint so the headline and buttons are never held up.
if ('requestIdleCallback' in window) requestIdleCallback(startAbacus, { timeout: 1200 });
else setTimeout(startAbacus, 200);

/* ---------- World stage: slider (scroll-snap, arrows, drag, keys) ---------- */
const rail = document.querySelector('[data-rail]');
if (rail) {
  const prev = document.querySelector('[data-rail-prev]');
  const next = document.querySelector('[data-rail-next]');
  const bar = document.querySelector('[data-rail-progress]');
  const cards = [...rail.children];
  const step = () => (cards[1]?.offsetLeft ?? 0) - (cards[0]?.offsetLeft ?? 0) || rail.clientWidth * 0.8;
  const behavior = () => (reduceMotion.matches ? 'auto' : 'smooth');
  prev?.addEventListener('click', () => rail.scrollBy({ left: -step(), behavior: behavior() }));
  next?.addEventListener('click', () => rail.scrollBy({ left: step(), behavior: behavior() }));
  rail.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); rail.scrollBy({ left: step(), behavior: behavior() }); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); rail.scrollBy({ left: -step(), behavior: behavior() }); }
  });
  const update = () => {
    const max = rail.scrollWidth - rail.clientWidth;
    const p = max > 0 ? rail.scrollLeft / max : 0;
    const shown = Math.min(1, rail.clientWidth / rail.scrollWidth);
    if (bar) { bar.style.width = `${shown * 100}%`; bar.style.transform = `translateX(${(p * (1 - shown) / shown) * 100}%)`; }
    if (prev) prev.disabled = rail.scrollLeft < 4;
    if (next) next.disabled = rail.scrollLeft > max - 4;
  };
  rail.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();

  // Mouse drag (touch already scrolls natively).
  let drag = null;
  rail.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('a, button')) return;
    drag = { x: e.clientX, left: rail.scrollLeft, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 5) { drag.moved = true; rail.classList.add('is-dragging'); }
    if (drag.moved) rail.scrollLeft = drag.left - dx;
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    rail.classList.remove('is-dragging');
    if (moved) {
      // Settle on the nearest trip.
      const i = Math.round(rail.scrollLeft / step());
      rail.scrollTo({ left: i * step(), behavior: behavior() });
    }
  });
  rail.addEventListener('dragstart', (e) => e.preventDefault());
}

/* ---------- Click-to-load YouTube players ---------- */
document.querySelectorAll('[data-video]').forEach((frame) => {
  frame.querySelector('.video-play')?.addEventListener('click', () => {
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(frame.dataset.video)}?autoplay=1&rel=0&modestbranding=1`;
    iframe.title = frame.dataset.title || 'YouTube video';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.replaceChildren(iframe);
    iframe.focus();
  });
});
