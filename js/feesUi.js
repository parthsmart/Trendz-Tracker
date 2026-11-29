/**
 * Trendz Tracker - UPI fees: shared page styles and escaping (js/feesUi.js)
 */

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);
}

export const FEE_STYLE = `
.fee-card { margin-bottom: var(--space-4); }
.fee-status { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.fee-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; font-weight: 700; font-size: var(--text-sm); border: 1px solid transparent; }
.fee-chip-paid { background: var(--color-success-subtle); color: var(--color-success-text); border-color: var(--color-success-border); }
.fee-chip-pending { background: var(--color-warning-subtle); color: var(--color-warning-text); border-color: var(--color-warning-border); }
.fee-chip-rejected { background: var(--color-danger-subtle); color: var(--color-danger-text); border-color: var(--color-danger-border); }
.fee-chip-due { background: var(--color-primary-subtle); color: var(--color-primary-text); border-color: var(--border-subtle); }
.fee-amount { font-size: 1.75rem; font-weight: 800; font-variant-numeric: tabular-nums; }
.fee-pay { display: grid; grid-template-columns: minmax(0, 220px) 1fr; gap: 20px; align-items: center; }
.fee-qr { background: #fff; border-radius: 12px; padding: 8px; border: 1px solid var(--border-hairline); width: 100%; max-width: 220px; aspect-ratio: 1; }
.fee-qr svg { width: 100%; height: 100%; display: block; }
.fee-payee { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.fee-upi { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-family: var(--font-mono); font-size: var(--text-sm); word-break: break-all; }
.fee-note { font-size: var(--text-sm); color: var(--text-muted); margin: 0; }
.fee-form { display: grid; gap: 14px; }
.fee-form .form-group { margin: 0; }
.fee-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.fee-field-error { color: var(--color-danger-text); font-size: var(--text-xs); min-height: 1em; margin-top: 4px; }
.fee-history { list-style: none; margin: 0; padding: 0; }
.fee-history li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border-hairline); font-size: var(--text-sm); flex-wrap: wrap; }
.fee-history li:first-child { border-top: 0; }
.fee-btn-pay { display: inline-flex; justify-content: center; align-items: center; gap: 8px; min-height: 44px; font-size: var(--text-base); }
@media (max-width: 560px) {
  .fee-pay { grid-template-columns: 1fr; justify-items: center; text-align: center; }
  .fee-payee { align-items: center; width: 100%; }
  .fee-upi { justify-content: center; }
  .fee-row2 { grid-template-columns: 1fr; }
  .fee-btn-pay { width: 100%; }
}
`;

