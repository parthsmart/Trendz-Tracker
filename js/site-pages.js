// Trendz Abacus public sub-pages: Limca book viewer and WhatsApp enquiry forms.
// Works signed out; nothing is stored or sent by this page itself.

import { countPageView } from './usage.js';

countPageView();

const WHATSAPP_NUMBER = '919001453902';

/* Limca book covers open the lightbox on that year's first Trendz page. */
document.querySelectorAll('[data-limca]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const pages = document.querySelector(`[data-limca-pages="${btn.dataset.limca}"]`);
    pages?.querySelector('.g-open')?.click();
  });
});

/* Forms compose a WhatsApp message; the visitor checks it and sends it themself. */
document.querySelectorAll('[data-wa-form]').forEach((form) => {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const lines = [`*${form.dataset.waTitle || 'Enquiry'}* (from the Trendz website)`];
    for (const [key, value] of new FormData(form)) {
      const v = String(value).trim();
      if (v) lines.push(`${key}: ${v}`);
    }
    const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener');
  });
});

/* ---------- Journey timeline: scroll-filled line, lit dots, reveals ---------- */
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const journey = document.querySelector('[data-journey]');
if (journey) {
  const items = [...journey.querySelectorAll('.jr-item')];
  const fill = journey.querySelector('[data-journey-fill]');

  if (reduceMotion || !('IntersectionObserver' in window)) {
    items.forEach((it) => it.classList.add('is-in', 'is-lit'));
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.15 });
    items.forEach((it) => io.observe(it));

    // The orange line follows a point 60% down the screen; dots it passes light up.
    let ticking = false;
    const update = () => {
      ticking = false;
      const box = journey.getBoundingClientRect();
      const mark = window.innerHeight * 0.6;
      const p = Math.min(1, Math.max(0, (mark - box.top) / box.height));
      fill?.style.setProperty('--p', p.toFixed(4));
      items.forEach((it) => {
        const dot = it.querySelector('.jr-dot').getBoundingClientRect();
        it.classList.toggle('is-lit', dot.top + dot.height / 2 <= mark);
      });
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
  }

  // "Next up:" line cycles through what is coming.
  const rot = journey.querySelector('[data-rotator]');
  const words = rot ? [...rot.children] : [];
  if (rot && words.length > 1 && !reduceMotion) {
    let i = 0;
    rot.classList.add('is-live');
    words[0].classList.add('is-on');
    setInterval(() => {
      if (document.hidden) return;
      const prev = words[i];
      i = (i + 1) % words.length;
      prev.classList.remove('is-on'); prev.classList.add('is-out');
      words[i].classList.remove('is-out'); words[i].classList.add('is-on');
      setTimeout(() => prev.classList.remove('is-out'), 520);
    }, 2400);
  }
}

/* ---------- Stats band counts up once it is on screen ---------- */
const counters = document.querySelectorAll('[data-count]');
if (counters.length && !reduceMotion && 'IntersectionObserver' in window) {
  const fmt = new Intl.NumberFormat('en-IN');
  const run = (el) => {
    const target = Number(el.dataset.count);
    const suffix = el.dataset.suffix || '';
    const start = performance.now();
    const dur = 1400;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt.format(Math.round(target * eased)) + (t === 1 ? suffix : '');
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const cio = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { run(en.target); cio.unobserve(en.target); } });
  }, { threshold: 0.6 });
  counters.forEach((el) => cio.observe(el));
}

/* ---------- Moments marquee: duplicate each row once so it loops seamlessly ---------- */
document.querySelectorAll('[data-marquee]').forEach((track) => {
  if (reduceMotion) return;
  [...track.children].forEach((li) => {
    const copy = li.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    const btn = copy.querySelector('button');
    if (btn) {
      btn.tabIndex = -1;
      // Clones open the same photo as their original in the lightbox.
      btn.addEventListener('click', (e) => { e.preventDefault(); li.querySelector('button')?.click(); });
      btn.classList.remove('g-open');
    }
    track.appendChild(copy);
  });
  track.style.setProperty('--dur', `${track.children.length * 4}s`);
  track.classList.add('is-moving');
});
