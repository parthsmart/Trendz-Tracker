/**
 * Trendz Tracker on Cloudflare Workers (test copy). Vercel does not use this folder.
 * Page files are served by Cloudflare directly; only "/" and /api/* reach this code.
 */

import vercel from '../vercel.json';
import backup from '../api/backup.js';
import config from '../api/config.js';
import createStudent from '../api/create-student.js';
import drill from '../api/drill.js';
import jmcwc from '../api/jmcwc.js';
import liveClass from '../api/live-class.js';
import manageTeacher from '../api/manage-teacher.js';
import memoriad from '../api/memoriad.js';
import resetPassword from '../api/reset-password.js';
import supabaseProxy from '../api/supabase-proxy.js';
import weeklyReport from '../api/weekly-report.js';
import weeklyTest from '../api/weekly-test.js';
import { validateStagingIsolation } from '../api/_configHelper.js';
import { applyRewrite, findRedirect } from './routes.js';
import { runVercelHandler } from './vercelAdapter.js';

export const HANDLERS = {
  backup,
  config,
  'create-student': createStudent,
  drill,
  jmcwc,
  'live-class': liveClass,
  'manage-teacher': manageTeacher,
  memoriad,
  'reset-password': resetPassword,
  'supabase-proxy': supabaseProxy,
  'weekly-report': weeklyReport,
  'weekly-test': weeklyTest,
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/') {
      const target = findRedirect(url, vercel.redirects);
      if (target) return new Response(null, { status: 307, headers: { location: target } });
      return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }

    if (url.pathname.startsWith('/api/')) {
      const target = applyRewrite(url, vercel.rewrites);
      const name = target.pathname.slice('/api/'.length).replace(/\.js$/, '');
      if (Object.hasOwn(HANDLERS, name)) {
        try {
          // A test copy must never touch the live database.
          validateStagingIsolation(env);
        } catch (err) {
          return Response.json({ error: err.message }, { status: 503 });
        }
        return runVercelHandler(HANDLERS[name], request, target);
      }
    }

    return new Response('Page not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  },
};
