import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { uiIcon, iconName, ICON_PATHS, EMOJI_ICONS } from '../js/icons.js';

test('uiIcon turns a known emoji into an inline SVG line icon', () => {
  const svg = uiIcon('🏠');
  assert.match(svg, /^<svg class="ui-icon" data-icon="house"/);
  assert.match(svg, /stroke="currentColor"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.equal(iconName('⚙️'), 'settings');
  assert.equal(iconName('⚙'), 'settings', 'variation selector is optional');
  assert.equal(iconName('🧑‍🏫'), 'presentation', 'ZWJ sequences map too');
  assert.equal(iconName('trophy'), 'trophy', 'icon names work directly');
});

test('unknown glyphs are returned unchanged (reward emoji stay emoji)', () => {
  assert.equal(uiIcon('🥇'), '🥇');
  assert.equal(uiIcon(''), '');
  assert.equal(uiIcon(null), '');
});

test('every emoji maps to an icon that exists', () => {
  for (const [emoji, name] of Object.entries(EMOJI_ICONS)) {
    assert.ok(ICON_PATHS[name], `${emoji} -> ${name} missing`);
    assert.doesNotMatch(ICON_PATHS[name], /<svg/, `${name} must hold only inner shapes`);
  }
});

test('every rail and phone tab icon has a line icon', () => {
  const src = readFileSync(new URL('../js/appRail.js', import.meta.url), 'utf8');
  const icons = [...src.matchAll(/icon: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(icons.length > 30);
  for (const glyph of icons.filter((g) => g !== '•')) assert.ok(iconName(glyph), `no line icon for ${glyph}`);
});

test('page titles carry no emoji', () => {
  for (const page of ['practice', 'progress', 'store', 'arena', 'duels', 'journey', 'student']) {
    const html = readFileSync(new URL(`../pages/${page}.html`, import.meta.url), 'utf8');
    const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)[1];
    assert.doesNotMatch(h1, /\p{Extended_Pictographic}/u, `${page}.html h1`);
  }
});
