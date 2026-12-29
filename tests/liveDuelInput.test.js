/**
 * Live duel answer box (regression: "one player can't type").
 *
 * The box used to unlock only when the page saw the 5-second countdown end. A
 * page that opened after the start (slow phone, late match notice, refresh) never
 * saw it, so the question showed and the clock ran but typing did nothing.
 * The box now follows raceInputState() from the server times on every tick.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildLiveDuelQuestions } from '../api/_liveDuels.js';
import { LIVE_DUEL_RESYNC_MS, LIVE_DUEL_WRONG_WAIT_MS, answerRefusalMessage, checkLiveAnswer, gradeLiveAnswer, liveAnswerReady, liveDuelMixName, liveQuestionAnswer, raceInputState } from '../shared/liveDuel.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const START = 1_000_000;
const END = START + 60_000;
const base = { startMs: START, endMs: END, hasQuestions: true, index: 0, total: 40 };

describe('raceInputState', () => {
  it('keeps the box shut during the countdown', () => {
    assert.deepEqual(raceInputState({ ...base, nowMs: START - 3000 }), { phase: 'countdown', enabled: false, resync: false });
  });

  it('opens the box for a page that first looks after the start (late join)', () => {
    // No countdown was ever seen: 46 s in, as in the reported screenshot.
    const v = raceInputState({ ...base, nowMs: START + 46_000 });
    assert.equal(v.phase, 'play');
    assert.equal(v.enabled, true);
    assert.equal(v.resync, false);
  });

  it('opens the box right at the start', () => {
    assert.equal(raceInputState({ ...base, nowMs: START }).enabled, true);
  });

  it('asks for the state again when questions are missing after the start', () => {
    const v = raceInputState({ ...base, nowMs: START + LIVE_DUEL_RESYNC_MS, hasQuestions: false, total: 0 });
    assert.deepEqual(v, { phase: 'play', enabled: false, resync: true });
  });

  it('shuts the box when every question is answered or the time is up', () => {
    assert.equal(raceInputState({ ...base, nowMs: START + 5000, index: 40 }).enabled, false);
    assert.deepEqual(raceInputState({ ...base, nowMs: END }), { phase: 'over', enabled: false, resync: false });
  });

  it('resyncs when the times are missing instead of guessing', () => {
    assert.equal(raceInputState({ nowMs: START, startMs: NaN, endMs: NaN }).resync, true);
  });
});

describe('answer refusals are shown', () => {
  it('has words for every refusal the player should see', () => {
    for (const code of ['TOO_FAST', 'WAIT', 'BAD_ANSWER', 'NOT_STARTED', 'NOT_FOUND', undefined, 'SOMETHING_NEW']) {
      assert.equal(typeof answerRefusalMessage(code), 'string', String(code));
    }
  });

  it('stays quiet for refusals the page fixes itself', () => {
    for (const code of ['OUT_OF_ORDER', 'TIME_UP', 'POOL_DONE']) assert.equal(answerRefusalMessage(code), null);
  });
});

describe('answers send themselves', () => {
  it('works out every question exactly like the server does', () => {
    for (let tier = 1; tier <= 5; tier += 1) {
      for (let seed = 1; seed <= 40; seed += 1) {
        const { questions, expected } = buildLiveDuelQuestions(liveDuelMixName(tier), seed);
        assert.deepEqual(questions.map(liveQuestionAnswer), expected);
      }
    }
    assert.equal(gradeLiveAnswer('5', liveQuestionAnswer({ type: 'new kind' })), false);
  });

  it('waits for the last digit', () => {
    assert.equal(liveAnswerReady('4', 2), false);
    assert.equal(liveAnswerReady('42', 2), true);
    assert.equal(liveAnswerReady(' 1,2 ', 3), false, 'spaces and commas are not digits');
    assert.equal(liveAnswerReady('0', 1), true);
    assert.equal(liveAnswerReady('42', undefined), false, 'unknown length: nothing is sent');
  });

  it('keeps a wrong answer waiting for a second', () => {
    const at = { startMs: START, endMs: END, index: 3, attempted: 3, lastWrongMs: START + 9000 };
    assert.equal(checkLiveAnswer({ ...at, nowMs: START + 9000 + LIVE_DUEL_WRONG_WAIT_MS - 1 }).code, 'WAIT');
    assert.equal(checkLiveAnswer({ ...at, nowMs: START + 9000 + LIVE_DUEL_WRONG_WAIT_MS }).ok, true);
  });
});

describe('the race screen', () => {
  const src = fs.readFileSync(path.join(root, 'js/liveDuel.js'), 'utf8');

  it('derives the box from raceInputState, not from seeing the countdown end', () => {
    assert.match(src, /raceInputState\(/);
    assert.doesNotMatch(src, /if \(!\$\('ld-countdown'\)\.hidden\)/);
  });

  it('never drops a failed answer silently', () => {
    assert.doesNotMatch(src, /if \(!data\) return;\s*if \(data\.ok\)/);
    assert.match(src, /answerRefusalMessage\(/);
  });

  it('catches up when the page comes back online or into view', () => {
    assert.match(src, /addEventListener\('online'/);
    assert.match(src, /addEventListener\('visibilitychange'/);
  });
});
