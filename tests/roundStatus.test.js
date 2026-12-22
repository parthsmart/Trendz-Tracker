/**
 * "In a round" status for live duel presence (js/roundStatus.js, js/duelPresence.js).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { roundChangeFor, setInRound, isInRound, onRoundChange, watchRoundRequests } from '../js/roundStatus.js';
import { busyIdsFrom, onlineIdsFrom } from '../js/duelPresence.js';
import { buildOnlinePlayersHtml } from '../js/liveDuelView.js';

const post = (body) => ({ method: 'POST', body: JSON.stringify(body) });

describe('round status', () => {
  it('starts on practice, test and Memoriad starts and ends on submit', () => {
    assert.equal(roundChangeFor('/api/drill', post({ action: 'start', kind: 'basics' })), 'start');
    assert.equal(roundChangeFor('https://x.app/api/drill?x=1', post({ action: 'rush_start' })), 'start');
    assert.equal(roundChangeFor('/api/memoriad', post({ action: 'start' })), 'start');
    assert.equal(roundChangeFor('/api/weekly-test', post({ action: 'submit' })), 'end');
    assert.equal(roundChangeFor('/api/drill', post({ action: 'rush_submit' })), 'end');
  });

  it('ignores live duel actions, other APIs, GETs and odd bodies', () => {
    assert.equal(roundChangeFor('/api/drill', post({ action: 'live_queue' })), null);
    assert.equal(roundChangeFor('/api/social', post({ action: 'start' })), null);
    assert.equal(roundChangeFor('/api/drill', { method: 'GET' }), null);
    assert.equal(roundChangeFor('/api/drill', { method: 'POST', body: 'not json' }), null);
    assert.equal(roundChangeFor(undefined, undefined), null);
  });

  it('tells listeners only when it changes', () => {
    const seen = [];
    const off = onRoundChange((v) => seen.push(v));
    setInRound(true);
    setInRound(true);
    setInRound(false);
    off();
    assert.deepEqual(seen, [true, false]);
    assert.equal(isInRound(), false);
  });

  it('watches fetch without changing the request or response', async () => {
    const calls = [];
    const win = { fetch: async (input, init) => { calls.push([input, init]); return { ok: true, tag: 'res' }; } };
    watchRoundRequests(win);
    const init = post({ action: 'start' });
    const res = await win.fetch('/api/drill', init);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(res.tag, 'res');
    assert.deepEqual(calls, [['/api/drill', init]]);
    assert.equal(isInRound(), true);
    await win.fetch('/api/drill', post({ action: 'submit' }));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(isInRound(), false);
  });
});

describe('busy students in Online now', () => {
  it('reads busy ids from presence, never me', () => {
    const state = { a: [{ busy: true }], b: [{ busy: false }], me: [{ busy: true }], c: [{}, { busy: true }] };
    assert.deepEqual(busyIdsFrom(state, 'me'), ['a', 'c']);
    assert.deepEqual(onlineIdsFrom(state, 'me'), ['a', 'b', 'c']);
  });

  it('shows "In a round" without the category, and no Challenge button', () => {
    const html = buildOnlinePlayersHtml([
      { id: 'x', display_name: 'Asha', level: 'Level 2', rating: 1010, classmate: true, busy: true },
      { id: 'y', display_name: 'Ravi', level: 'Level 4', rating: 990, classmate: false, centre_name: 'Kota' },
    ]);
    assert.match(html, /In a round/);
    assert.equal((html.match(/data-challenge=/g) || []).length, 1);
    assert.match(html, /data-challenge="y"/);
    assert.match(html, /Level 4/);
  });
});
