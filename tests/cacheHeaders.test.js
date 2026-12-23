/** vercel.json cache rules: when several rules match a path, Vercel uses the last one. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { headers } = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

function cacheFor(path) {
  let value = null;
  for (const rule of headers) {
    if (!new RegExp(`^${rule.source.replace(/\.(?!\*)/g, '\\.')}$`).test(path)) continue;
    value = rule.headers.find((h) => h.key === 'Cache-Control')?.value ?? value;
  }
  return value;
}

test('pages, the service worker and the API are always checked for a new version', () => {
  for (const p of ['/pages/student.html', '/index.html', '/landing.html', '/sw.js', '/api/drill']) {
    assert.equal(cacheFor(p), 'public, max-age=0, must-revalidate', p);
  }
});

test('fonts and built files are kept for a year; pictures and icons for a day', () => {
  for (const p of ['/fonts/inter-latin.woff2', '/assets/student-abc123.js']) assert.match(cacheFor(p), /max-age=31536000, immutable/, p);
  for (const p of ['/landing/img/abacus-3d-poster.webp', '/site/img/journey/a.webp', '/brand/trendz-edutech-logo.webp', '/icons/icon-192.png', '/apple-touch-icon.png', '/favicon.svg', '/theme-boot.js', '/manifest.webmanifest']) {
    assert.match(cacheFor(p), /max-age=86400, stale-while-revalidate=604800/, p);
  }
});
