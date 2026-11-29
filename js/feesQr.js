/**
 * Trendz Tracker - UPI QR code as inline SVG, made in the browser (js/feesQr.js)
 * Uses qrcode-generator (MIT). Nothing is sent anywhere.
 */

import qrcode from 'qrcode-generator';

/** Scalable SVG markup of a QR code for `text` (error correction M). */
export function qrSvg(text, { margin = 2 } = {}) {
  const qr = qrcode(0, 'M');
  qr.addData(String(text));
  qr.make();
  return qr
    .createSvgTag({ cellSize: 4, margin, scalable: true })
    .replace('<svg ', '<svg role="img" aria-label="UPI QR code" ');
}
