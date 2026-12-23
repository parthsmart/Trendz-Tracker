/** Feature switches: a page opens with the last known switches, and a changed switch is applied when it arrives. */
import test from 'node:test';
import assert from 'node:assert/strict';

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
globalThis.sessionStorage = new MemStorage();
globalThis.localStorage = new MemStorage();
let reloads = 0;
globalThis.location = { pathname: '/pages/friends.html', hostname: 'localhost', search: '', reload: () => { reloads += 1; } };
const main = { innerHTML: 'friends' };
const style = { textContent: '' };
globalThis.document = { title: '', head: { appendChild() {} }, body: main, getElementById: () => style, createElement: () => style, querySelector: () => main };

const { applyFeatureSwitches, loadFeatureFlags, isFeatureVisible, DEMO_KEY } = await import('../js/featureFlags.js');
const { featureForPath } = await import('../shared/featureFlags.js');
const CACHE = 'tt:feature-flags:v1';
const KEY = featureForPath('/pages/friends.html');
const student = { id: 's', role: 'student' };
const known = (state, ageMs) => sessionStorage.setItem(CACHE, JSON.stringify({ at: Date.now() - ageMs, flags: { [KEY]: state } }));
const live = (state) => localStorage.setItem(DEMO_KEY, JSON.stringify({ [KEY]: state }));
const settle = () => new Promise((r) => setTimeout(r, 20));

test('a switch turned off since the last look closes the page as soon as it is known', async () => {
  assert.ok(KEY);
  known('everyone', 5 * 60 * 1000);
  live('off');
  assert.equal(await applyFeatureSwitches(student), true, 'opens at once with the known switches');
  await settle();
  assert.equal(isFeatureVisible(KEY, student), false);
  assert.match(main.innerHTML, /coming soon/);
  assert.equal(reloads, 0);
});

test('a switch turned on since the last look starts the page again, once', async () => {
  known('off', 5 * 60 * 1000);
  live('everyone');
  assert.equal(await applyFeatureSwitches(student), false);
  await settle();
  assert.equal(reloads, 1);
});

test('switches older than half an hour are waited for', async () => {
  known('everyone', 31 * 60 * 1000);
  live('off');
  await loadFeatureFlags();
  assert.equal(isFeatureVisible(KEY, student), false);
});
