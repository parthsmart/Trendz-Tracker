/**
 * Builds the Cloudflare test copy into dist-cloudflare/ (Vercel's dist/ is not touched).
 * Needs VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and SUPABASE_URL of the STAGING project.
 */

import fs from 'node:fs';
import { build } from 'vite';
import { validateStagingIsolation } from '../api/_configHelper.js';
import { buildHeadersFile } from './routes.js';

validateStagingIsolation(process.env);
if (!process.env.VITE_SUPABASE_ANON_KEY) throw new Error('VITE_SUPABASE_ANON_KEY is missing.');

const outDir = 'dist-cloudflare';
await build({ build: { outDir, emptyOutDir: true } });

const { headers } = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
// Search engines must not list the test copy next to the real site.
fs.writeFileSync(`${outDir}/_headers`, buildHeadersFile(headers, ['/*\n  X-Robots-Tag: noindex']));
console.log(`Cloudflare test copy built in ${outDir}/`);
