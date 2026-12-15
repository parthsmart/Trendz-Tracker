// Trendz Abacus inner public pages (achievements, about, franchise): top bar, videos and the photo viewer.
// Works signed out: no portal imports. Journey timeline, Limca books and WhatsApp forms are in site-pages.js.

import { wireVideos } from './notebookShell.js';

wireVideos('.video-play');

/* ---------- Photo viewer: any .g-open button opens its picture full size ---------- */
const lightbox = document.querySelector('[data-lightbox]');
const lbImg = lightbox?.querySelector('[data-lb-img]');
const lbCap = lightbox?.querySelector('[data-lb-cap]');
const photoButtons = [...document.querySelectorAll('.g-open')];
let lbIndex = 0;
let lbReturnFocus = null;

function showPhoto(i) {
  lbIndex = (i + photoButtons.length) % photoButtons.length;
  const btn = photoButtons[lbIndex];
  const thumb = btn.querySelector('img');
  lbImg.src = btn.dataset.full || thumb.currentSrc || thumb.src;
  lbImg.alt = thumb.alt;
  lbCap.innerHTML = btn.closest('figure')?.querySelector('figcaption')?.innerHTML || '';
}
photoButtons.forEach((btn, i) => btn.addEventListener('click', () => {
  if (!lightbox?.showModal) return;
  lbReturnFocus = btn;
  showPhoto(i);
  lightbox.showModal();
}));
lightbox?.querySelector('[data-lb-prev]')?.addEventListener('click', () => showPhoto(lbIndex - 1));
lightbox?.querySelector('[data-lb-next]')?.addEventListener('click', () => showPhoto(lbIndex + 1));
lightbox?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') showPhoto(lbIndex - 1);
  if (e.key === 'ArrowRight') showPhoto(lbIndex + 1);
});
lightbox?.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });
lightbox?.addEventListener('close', () => lbReturnFocus?.focus({ preventScroll: true }));
let touchX = null;
lightbox?.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
lightbox?.addEventListener('touchend', (e) => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) showPhoto(lbIndex + (dx < 0 ? 1 : -1));
  touchX = null;
});
