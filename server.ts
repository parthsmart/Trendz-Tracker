/**
 * Trendz Tracker - Local Development & Full-Stack Server
 * Serves static HTML/CSS/JS and executes /api serverless handlers locally.
 */

import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import createStudentHandler from './api/create-student.js';
import manageTeacherHandler from './api/manage-teacher.js';
import resetPasswordHandler from './api/reset-password.js';
import supabaseProxyHandler from './api/supabase-proxy.js';
import weeklyReportHandler from './api/weekly-report.js';
import backupHandler from './api/backup.js';
import drillHandler from './api/drill.js';
import memoriadHandler from './api/memoriad.js';
import weeklyTestHandler from './api/weekly-test.js';
import jmcwcHandler from './api/jmcwc.js';
import liveClassHandler from './api/live-class.js';
import { handleLecturesRequest } from './api/_lectures.js';
import { handleUsage } from './api/_usage.js';
import { getSupabaseServerConfig, validateStagingIsolation } from './api/_configHelper.js';

const isStaging = process.env.npm_lifecycle_event === 'preview:staging' || process.env.APP_ENV === 'staging';

// In staging mode, strictly load staging env file and NEVER fall back to production .env
if (isStaging) {
  dotenv.config({ path: process.env.DOTENV_CONFIG_PATH || process.env.ENV_FILE || '.env.staging.local' });
} else {
  dotenv.config({ path: process.env.DOTENV_CONFIG_PATH || process.env.ENV_FILE || '.env' });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '25mb' }));

// Public config endpoint (never exposes secret keys, returns 500 if missing)
app.get('/api/config', (req, res) => {
  try {
    const { url, anonKey } = getSupabaseServerConfig();
    res.json({
      supabaseUrl: url,
      supabaseAnonKey: anonKey,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

function safeHandler(fn: (req: express.Request, res: express.Response) => unknown) {
  return (req: express.Request, res: express.Response) => {
    Promise.resolve(fn(req, res)).catch((err) => {
      if (!res.headersSent) {
        const status = Number(err?.statusCode) || 500;
        res.status(status).json({
          error: err?.message || 'An unexpected server error occurred.',
        });
      }
    });
  };
}

// Mount the serverless API routes locally
app.post('/api/create-student', safeHandler(createStudentHandler));
app.post(['/api/manage-teacher', '/api/create-teacher'], safeHandler(manageTeacherHandler));
app.post('/api/reset-password', safeHandler(resetPasswordHandler));
app.all('/api/supabase-proxy', safeHandler(supabaseProxyHandler));
app.all('/api/weekly-report', safeHandler(weeklyReportHandler));
app.all('/api/usage', safeHandler((req, res) => handleUsage(req, res)));
app.all('/api/backup', safeHandler(backupHandler));
app.all('/api/drill', safeHandler(drillHandler));
app.all(['/api/memoriad', '/api/memoriad.js'], safeHandler(memoriadHandler));
app.all(['/api/weekly-test', '/api/weekly-test.js'], safeHandler(weeklyTestHandler));
app.all(['/api/jmcwc', '/api/jmcwc.js'], safeHandler(jmcwcHandler));
app.all(['/api/jmcwc-drive-sync', '/api/jmcwc-drive-sync.js'], safeHandler(jmcwcHandler));
app.all(['/api/live-class', '/api/live-class.js'], safeHandler(liveClassHandler));
app.all(['/api/lectures', '/api/lectures.js'], safeHandler(handleLecturesRequest));

async function startServer() {
  if (isStaging) {
    process.env.STAGING_PREVIEW = 'true';
    const stagingCheck = validateStagingIsolation();
    console.log(`[STAGING ISOLATION] Verified staging project isolation: ${stagingCheck.url}`);
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const distPath = path.join(__dirname, 'dist');

  // Match the Vercel homepage route while preserving installed-app and sign-in return links.
  app.get('/', (req, res, next) => {
    if (req.query.source === 'pwa' || Object.hasOwn(req.query, 'returnTo')) {
      return next();
    }
    return res.redirect(307, req.originalUrl.replace(/^\//, '/landing.html'));
  });

  // In production or staging preview, serve the built static bundle from dist/ directly.
  // This avoids running through Vite development middleware and ensures no /@vite/client injection.
  const serveStaticBundle = isProduction || isStaging;

  if (serveStaticBundle) {
    if (!fs.existsSync(distPath)) {
      throw new Error(`[Server] Static build directory ${distPath} does not exist. Run "npm run build" first.`);
    }
    console.log(`[Server] Serving static production/staging bundle from ${distPath}`);
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      const cleanPath = req.path.replace(/^\/+/, '');
      const filePath = path.join(distPath, cleanPath);
      if (req.path.endsWith('.html') && fs.existsSync(filePath)) {
        return res.sendFile(filePath);
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, host: '0.0.0.0', port: PORT },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const useHttps = process.env.HTTPS === 'true';
  if (useHttps) {
    const https = await import('https');
    const fs = await import('fs');
    const pfxPath = path.resolve(__dirname, 'cert.pfx');
    const pfx = fs.readFileSync(pfxPath);
    const httpsServer = https.createServer({ pfx, passphrase: 'trendz123' }, app);
    httpsServer.listen(PORT, '0.0.0.0', () => {
      console.log(`Trendz Tracker running on https://localhost:${PORT}`);
    });
  } else {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Trendz Tracker running on http://localhost:${PORT}`);
    });
  }
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
