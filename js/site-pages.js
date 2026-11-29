// Trendz Abacus public sub-pages: Limca book viewer and WhatsApp enquiry forms.
// Works signed out; nothing is stored or sent by this page itself.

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
