# Cloudflare test copy

A trial of the same website on Cloudflare Workers, to help the owner decide whether to move. The live site stays on Vercel. Nothing in `cloudflare/` is used by Vercel, and this copy changes nothing in Vercel, the live database or the domain.

## How it works
- `cloudflare/build.js` builds the pages into `dist-cloudflare/` (Vercel uses `dist/`) and writes the browser-cache rules from `vercel.json`, so both hosts follow one list. It also asks search engines not to list the copy.
- `cloudflare/worker.js` answers `/` and `/api/*`. Cloudflare serves every other file itself.
- `cloudflare/vercelAdapter.js` lets the functions in `api/` run unchanged. A new file in `api/` must be added to `worker.js` (`tests/cloudflare.test.js` checks this).
- `cloudflare/wrangler.jsonc` is the Cloudflare configuration.

## Safety
- **Never the live database:** the build and every server request stop if the Supabase address is the live project (`validateStagingIsolation`).
- **No scheduled jobs:** otherwise the nightly backup and the weekly report would run twice. Do not add the email or Google keys to the test copy.

## Put it online
Use Node 22. Wrangler (Cloudflare's tool) is run with `npx` and is not a dependency of the project.

1. Set `VITE_SUPABASE_URL`, `SUPABASE_URL` (the same staging address) and `VITE_SUPABASE_ANON_KEY` (the staging public key).
2. `node cloudflare/build.js`
3. `npx wrangler@4 deploy -c cloudflare/wrangler.jsonc --var "SUPABASE_URL:$SUPABASE_URL" --var "VITE_SUPABASE_URL:$SUPABASE_URL" --var "SUPABASE_ANON_KEY:$VITE_SUPABASE_ANON_KEY"`
4. `npx wrangler@4 secret put SUPABASE_SERVICE_ROLE_KEY -c cloudflare/wrangler.jsonc` and paste the staging service key when asked. Never put it in a file or on the command line.

To remove the copy: `npx wrangler@4 delete -c cloudflare/wrangler.jsonc`.

## What differs from Vercel
- **Jr.MCWC workbook sync (`/api/jmcwc-drive-sync`)** saves files in a folder on the server. Cloudflare has no such folder, so it fails there.
- **Free plan:** 10 ms of processor time and 50 outside calls per request. Heavier requests (reports, Jr.MCWC papers, backups) may need the paid plan. Check the real figures in the Cloudflare dashboard.
- **Before a real move:** scheduled jobs, email and Google keys, the live database, the Supabase sign-in addresses, the domain, and the fixed `trendz-tracker.vercel.app` addresses in the public pages and fee emails.

## Trial results (2026-12-24)
Measured on the online copy with the staging database, from one computer on Jio in India.
- **Speed:** the home page file took 1.09 s from Cloudflare and 0.31 s from Vercel (middle of 10 loads). Jio sent the traffic through Marseille instead of Mumbai. Airtel and other phones were not measured.
- **Processor time:** 11 of 35 recorded signed-in requests went over the free plan's 10 ms. The typical request used 6 ms and the highest 39 ms (Jr.MCWC). None was stopped, but Cloudflare may stop such requests, so a real move should use the paid plan.
- **Worked:** student sign-in and home, saving a Basics round and an Elements round, starting Memoriad rounds, creating and marking a custom Jr.MCWC paper, and the Progress and Weekly Test pages.
- **Not tested online:** taking a weekly test, teacher and owner pages, live duels, photo uploads, emails, the Google backup, and the install/offline feature.
