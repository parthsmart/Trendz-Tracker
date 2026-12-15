// Shared top bar for the public "maths notebook" pages (home, achievements, about, franchise).
// Works signed out: no portal imports.

document.documentElement.classList.add('js');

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
window.matchMedia('(min-width: 941px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });

// The dateline in the page's top corner shows today's date, written the way a school copy does.
document.querySelectorAll('[data-today]').forEach((el) => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  el.textContent = `${pad(d.getDate())}·${pad(d.getMonth() + 1)}·${d.getFullYear()}`;
});

/** Click-to-load YouTube: swaps the play button inside each [data-video] for the player. */
export function wireVideos(buttonSelector) {
  document.querySelectorAll('[data-video]').forEach((frame) => {
    const btn = frame.querySelector(buttonSelector);
    btn?.addEventListener('click', () => {
      const iframe = document.createElement('iframe');
      iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(frame.dataset.video)}?autoplay=1&rel=0&modestbranding=1`;
      iframe.title = frame.dataset.title || 'YouTube video';
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      btn.replaceWith(iframe);
      iframe.focus();
    });
  });
}
