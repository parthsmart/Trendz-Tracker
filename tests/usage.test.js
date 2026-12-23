/** Anonymous visit counts: js/usage.js (browser) and api/_usage.js (server). */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usagePayload, visitGroup } from '../js/usage.js';
import { countedPage, SITE_PAGES } from '../shared/sitePages.js';
import { getPostHogConfig, handleUsage, toUsageEvent } from '../api/_usage.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const VISIT = '0b6f7f52-3f6e-4d59-9a39-0f4c5a0d1e2f';
const ENV = { POSTHOG_HOST: 'https://us.i.posthog.com', POSTHOG_PROJECT_TOKEN: 'phc_test' };

function fakeRes() {
  return {
    code: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
}
const post = (body, headers = {}) => ({
  method: 'POST', body, headers: { origin: 'https://site.test', host: 'site.test', ...headers },
});
const good = { page: '/pages/student.html', who: 'student', device: 'phone', visit: VISIT };

describe('what the browser reports', () => {
  it('holds only page, group, device and the tab number', () => {
    const p = usagePayload({
      pathname: '/pages/student.html',
      profile: { id: 'u1', role: 'student', full_name: 'Aarav', student_code: 'BAR_01' },
      narrow: true,
      visit: VISIT,
    });
    assert.deepEqual(p, good);
  });

  it('skips pages that are not listed, and groups people', () => {
    assert.equal(usagePayload({ pathname: '/pages/fees.html', visit: VISIT }), null);
    assert.equal(usagePayload({ pathname: '/pages/student.html', visit: '' }), null);
    assert.equal(visitGroup(null), 'visitor');
    assert.equal(visitGroup({ role: 'centre_head' }), 'staff');
    assert.equal(countedPage('/pages/student-detail.html?id=abc#x'), '/pages/student-detail.html');
    assert.equal(countedPage('/pages/store'), '/pages/store.html');
    assert.equal(countedPage('constructor'), '');
  });

  it('every listed page exists', () => {
    for (const p of Object.keys(SITE_PAGES)) assert.ok(fs.existsSync(path.join(root, p)), p);
  });
});

describe('/api/usage', () => {
  const run = async (req, env = ENV) => {
    const calls = [];
    const res = fakeRes();
    await handleUsage(req, res, { env, fetchImpl: async (url, init) => { calls.push({ url, body: JSON.parse(init.body), headers: init.headers }); return { ok: true }; } });
    return { res, calls };
  };

  it('passes on only the listed fields, without the visitor address', async () => {
    const { res, calls } = await run(post(
      { ...good, name: 'Aarav', student_code: 'BAR_01' },
      { 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Phone' },
    ));
    assert.equal(res.code, 204);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://us.i.posthog.com/batch/');
    assert.deepEqual(calls[0].body.batch, [{
      event: 'trendz_page_viewed',
      distinct_id: VISIT,
      properties: { page: '/pages/student.html', who: 'student', device: 'phone', $process_person_profile: false, $geoip_disable: true },
    }]);
    assert.doesNotMatch(JSON.stringify(calls), /203\.0\.113\.9|Aarav|BAR_01|Phone"/);
  });

  it('sends nothing when PostHog is not set up, from another site, or for odd input', async () => {
    assert.equal((await run(post(good), {})).calls.length, 0);
    assert.equal((await run(post(good, { origin: 'https://evil.test' }))).calls.length, 0);
    assert.equal((await run(post(good, { origin: '' }))).calls.length, 0);
    for (const bad of [null, 'x', { ...good, page: '/pages/fees.html' }, { ...good, who: 'Aarav' }, { ...good, device: 'tv' }, { ...good, visit: 'BAR_01' }]) {
      assert.equal(toUsageEvent(bad), null);
    }
  });

  it('answers 204 even when PostHog is down', async () => {
    const res = fakeRes();
    await handleUsage(post(good), res, { env: ENV, fetchImpl: async () => { throw new Error('down'); } });
    assert.equal(res.code, 204);
  });
});

describe('wiring', () => {
  it('uses a rewrite, not a new serverless function, and starts switched off', () => {
    const { rewrites } = JSON.parse(read('vercel.json'));
    assert.ok(rewrites.some((r) => r.source === '/api/usage' && r.destination === '/api/config?usage=1'));
    assert.ok(fs.readdirSync(path.join(root, 'api')).filter((f) => !f.startsWith('_')).length <= 12);
    assert.match(read('js/usage.js'), /VITE_USAGE_COUNTS === '1'/);
    assert.doesNotMatch(read('js/usage.js'), /https?:\/\//);
    assert.equal(getPostHogConfig({}).canSend, false);
    assert.equal(getPostHogConfig({ ...ENV, POSTHOG_HOST: 'http://x' }).canSend, false);
  });
});
