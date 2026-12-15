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
window.matchMedia('(min-width: 1121px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });

/* ---------- Dateline: today's date, written the way a school copy does ---------- */
const today = document.querySelector('[data-today]');
if (today) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  today.textContent = `${pad(d.getDate())}·${pad(d.getMonth() + 1)}·${d.getFullYear()}`;
}

/* ---------- Hero: the column sum and the 3D abacus ---------- */
const host = document.querySelector('[data-abacus-host]');
const valueOut = document.querySelector('[data-abacus-value]');
const hint = document.querySelector('[data-play-hint]');
const sumForm = document.querySelector('[data-sum]');
const sumCol = document.querySelector('[data-sum-col]');
const sumSay = document.querySelector('[data-sum-say]');
const answer = document.querySelector('[data-sum-answer]');
const remark = document.querySelector('[data-remark]');
const newSumBtn = document.querySelector('[data-sum-new]');
const START = 2026;
const PRAISE = ['Very good!', 'Excellent!', 'Well done!', 'Super!', 'Full marks!'];
let abacus = null;
let rows = [47, 85, 36];
let rights = 0;

const fmt = (n) => n.toLocaleString('en-IN');
const rand = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const total = () => rows.reduce((a, b) => a + b, 0);

function onChange(v) {
  if (valueOut) valueOut.textContent = fmt(v);
}

function say(text, kind) {
  if (!remark) return;
  remark.textContent = text;
  remark.className = `remark hand${kind ? ` is-${kind}` : ''}`;
  // Restart the "writing" animation each time.
  void remark.offsetWidth;
  remark.classList.add('is-in');
}

function showSum() {
  if (sumCol) {
    sumCol.replaceChildren(...rows.map((n, i) => {
      const s = document.createElement('span');
      s.textContent = i ? `+ ${n}` : String(n);
      return s;
    }));
  }
  if (sumSay) sumSay.textContent = rows.join(' plus ');
}

function newSum() {
  // Gets a little harder after each right answer: two-digit rows, then three-digit.
  const big = rights >= 2;
  const count = rights >= 4 ? 4 : 3;
  const next = Array.from({ length: count }, () => (big ? rand(101, 899) : rand(12, 98)));
  rows = next;
  showSum();
  sumForm?.classList.remove('is-right', 'is-wrong');
  if (answer) { answer.value = ''; answer.removeAttribute('aria-invalid'); }
  if (remark) { remark.textContent = ''; remark.className = 'remark hand'; }
  if (newSumBtn) newSumBtn.textContent = 'New sum';
}

sumForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!answer) return;
  const raw = answer.value.replace(/[^0-9]/g, '');
  if (!raw) { say('Write your total in the box first.'); answer.focus(); return; }
  const want = total();
  const right = Number(raw) === want;
  sumForm.classList.toggle('is-right', right);
  sumForm.classList.toggle('is-wrong', !right);
  answer.setAttribute('aria-invalid', String(!right));
  if (right) {
    rights += 1;
    say(`${PRAISE[(rights - 1) % PRAISE.length]} The abacus shows ${fmt(want)} too.`, 'right');
    if (newSumBtn) newSumBtn.textContent = 'Try a harder one';
  } else {
    say(`Nearly. It is ${fmt(want)}. Count it on the abacus.`, 'wrong');
  }
  abacus?.setNumber(want);
  if (!abacus) onChange(want);
});
answer?.addEventListener('input', () => {
  if (sumForm?.classList.contains('is-right') || sumForm?.classList.contains('is-wrong')) {
    sumForm.classList.remove('is-right', 'is-wrong');
    answer.removeAttribute('aria-invalid');
  }
});
newSumBtn?.addEventListener('click', () => { newSum(); answer?.focus(); });

async function startAbacus() {
  if (!host) return;
  try {
    const { mountAbacus } = await import('./abacus3d.js');
    abacus = mountAbacus(host, { onChange });
  } catch (err) {
    console.warn('3D abacus unavailable', err);
  }
  if (!abacus) {
    // No WebGL: the still picture stays; the sum still works and the reading updates.
    hint?.setAttribute('hidden', '');
    return;
  }
  abacus.playIntro(START);
}
// Start after the first paint so the headline and the sum are never held up.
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
  frame.querySelector('.tape-play')?.addEventListener('click', () => {
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(frame.dataset.video)}?autoplay=1&rel=0&modestbranding=1`;
    iframe.title = frame.dataset.title || 'YouTube video';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.querySelector('.tape-play').replaceWith(iframe);
    iframe.focus();
  });
});
