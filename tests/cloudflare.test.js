/** Cloudflare test copy (cloudflare/): it must follow vercel.json and run the same functions. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { applyRewrite, buildHeadersFile, expandSource, findRedirect } from '../cloudflare/routes.js';
import { runVercelHandler } from '../cloudflare/vercelAdapter.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const vercel = JSON.parse(read('vercel.json'));
const at = (path) => new URL(path, 'https://copy.example');
const run = (handler, path = '/api/x', init = {}) => {
  const request = new Request(at(path), init);
  return runVercelHandler(handler, request, new URL(request.url));
};

describe('Cloudflare copy: page rules', () => {
  it('opens the home page like Vercel', () => {
    assert.equal(findRedirect(at('/'), vercel.redirects), '/landing.html');
    assert.equal(findRedirect(at('/?a=1'), vercel.redirects), '/landing.html?a=1');
    assert.equal(findRedirect(at('/?source=pwa'), vercel.redirects), null);
    assert.equal(findRedirect(at('/?returnTo=%2Fpages%2Fstudent.html'), vercel.redirects), null);
  });

  it('applies every rewrite and keeps the query', () => {
    for (const { source, destination } of vercel.rewrites) {
      const url = applyRewrite(at(`${source}?keep=1`), vercel.rewrites);
      assert.ok((url.pathname + url.search).startsWith(destination), source);
      assert.equal(url.searchParams.get('keep'), '1');
    }
    assert.equal(applyRewrite(at('/api/drill'), vercel.rewrites).pathname, '/api/drill');
  });

  it('turns every header rule into Cloudflare paths, one Cache-Control each', () => {
    assert.deepEqual(expandSource('/(landing|site)/(.*)'), ['/landing/*', '/site/*']);
    assert.throws(() => expandSource('/:path*'), /Unsupported/);
    const paths = buildHeadersFile(vercel.headers).split('\n').filter((l) => l.startsWith('/'));
    assert.ok(paths.includes('/fonts/*') && paths.includes('/manifest.webmanifest') && paths.includes('/sw.js'));
    assert.equal(new Set(paths).size, paths.length, 'two rules for one path would be joined by Cloudflare');
    assert.ok(!paths.includes('/*'));
  });
});

describe('Cloudflare copy: functions', () => {
  it('includes every function in api/', () => {
    const worker = read('cloudflare/worker.js');
    const files = fs.readdirSync(new URL('../api', import.meta.url)).filter((f) => f.endsWith('.js') && !f.startsWith('_'));
    for (const f of files) assert.ok(worker.includes(`'../api/${f}'`), `${f} is missing from cloudflare/worker.js`);
  });

  it('has no scheduled jobs and refuses the live database', () => {
    assert.doesNotMatch(read('cloudflare/wrangler.jsonc'), /"(triggers|crons)"/);
    for (const f of ['worker.js', 'build.js']) assert.match(read(`cloudflare/${f}`), /validateStagingIsolation\(/);
  });

  it('gives a function the request Vercel would', async () => {
    let seen;
    const res = await run(
      (req, r) => {
        seen = req;
        r.setHeader('Cache-Control', 'no-store');
        return r.status(201).json({ ok: true });
      },
      '/api/x?a=1&b=2&b=3',
      { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer t' }, body: '{"n":1}' },
    );
    assert.deepEqual(seen.body, { n: 1 });
    assert.deepEqual(seen.query, { a: '1', b: ['2', '3'] });
    assert.equal(seen.headers.authorization, 'Bearer t');
    assert.equal(seen.headers.host, 'copy.example');
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.deepEqual(await res.json(), { ok: true });
  });

  it('handles empty answers, bad JSON and errors', async () => {
    assert.equal((await run((_, r) => r.status(204).end())).status, 204);
    const post = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' };
    assert.equal((await run(() => assert.fail('must not run'), '/api/x', post)).status, 400);
    const boom = await run(() => {
      throw Object.assign(new Error('No'), { statusCode: 403 });
    });
    assert.equal(boom.status, 403);
    assert.deepEqual(await boom.json(), { error: 'No' });
  });
});
