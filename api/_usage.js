/**
 * Anonymous visit counts through PostHog (behind /api/usage, rewritten to /api/config so
 * no extra serverless function is needed).
 *
 * Takes one page count from our own pages and passes it on. Only the listed fields are
 * sent. The visitor's IP address, browser and page address (query string) are never passed
 * on, and PostHog makes no person profile.
 *
 * Environment: POSTHOG_PROJECT_TOKEN and POSTHOG_HOST. Without them nothing is sent.
 */

import { countedPage, VISIT_DEVICES, VISIT_GROUPS } from '../shared/sitePages.js';

export const USAGE_EVENT = 'trendz_page_viewed';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clean = (v) => String(v || '').trim();

export function getPostHogConfig(env = process.env) {
  const host = clean(env.POSTHOG_HOST).replace(/\/+$/, '');
  const okHost = /^https:\/\/[a-z0-9.-]+$/i.test(host) ? host : '';
  const token = clean(env.POSTHOG_PROJECT_TOKEN);
  return { host: okHost, token, canSend: Boolean(okHost && token) };
}

function header(req, name) {
  const h = req?.headers;
  if (!h) return '';
  return (typeof h.get === 'function' ? h.get(name) : h[name]) || '';
}

/** Only pages of this same site may report a visit. */
export function isSameSite(req) {
  const origin = header(req, 'origin');
  const host = header(req, 'x-forwarded-host') || header(req, 'host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The PostHog event for a request body, or null when anything in it is unexpected. */
export function toUsageEvent(body) {
  let b = body;
  if (typeof b === 'string') {
    try {
      b = JSON.parse(b);
    } catch {
      return null;
    }
  }
  if (!b || typeof b !== 'object') return null;
  const page = countedPage(b.page);
  if (!page || !VISIT_GROUPS.includes(b.who) || !VISIT_DEVICES.includes(b.device)) return null;
  if (typeof b.visit !== 'string' || !UUID.test(b.visit)) return null;
  return {
    event: USAGE_EVENT,
    distinct_id: b.visit,
    properties: {
      page,
      who: b.who,
      device: b.device,
      $process_person_profile: false,
      $geoip_disable: true,
    },
  };
}

/** POST /api/usage. Always answers 204: a page never waits for or reacts to a count. */
export async function handleUsage(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const cfg = getPostHogConfig(env);
  const event = cfg.canSend && isSameSite(req) ? toUsageEvent(req.body) : null;
  if (event) {
    try {
      const r = await fetchImpl(`${cfg.host}/batch/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: cfg.token, batch: [event] }),
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) console.warn(`Visit count not accepted: HTTP ${r.status}`);
    } catch (err) {
      console.warn(`Visit count not sent: ${err?.name || 'error'}`);
    }
  }
  return res.status(204).end();
}
