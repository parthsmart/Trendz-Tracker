# Low-Level Design (LLD) — Trendz Tracker

## 1. Core Database Entities (`supabase/` & `docs/DATA.md`)
- `profiles`: `id` (UUID PK → `auth.users.id`), `student_code` (unique), `full_name`, `role` (`student | teacher | admin`), `level`, `active`, `leaderboard_visible`.
- `categories`, `round_series`, `category_series`, `student_rounds`: Ordered simulator disciplines (`round`, `basics`, `elements`, `flash`) per series.
- `results` & `daily_tasks`: Student practice attempts, scores, accuracy, timestamps, and daily goals.
- `weekly_tests` & `jmcwc_*` / `memoriad_*`: Competition blueprints, generated papers, answer slots, and graded submissions.
- `duels`, `live_duels`, `tournaments`: Matchmaking, presence, and fair-play verification records.

## 2. Frontend Modules (`js/`, `pages/`, `css/`)
- **Auth & Guards**: `js/auth.js` (ID normalization & session lifecycle), `js/guard.js` (role-based page protection), `js/supabaseClient.js` (with `js/demoDb.js` fallback).
- **Practice & Simulators**: `js/abacus.js`, `js/drillPlayer.js`, `js/flash.js`, `js/memoriadPlay.js`, `js/jmcwcClient.js`, `js/jmcwcPaper.js`.
- **Dashboards & Engagement**: `js/studentHome.js`, `js/admin.js`, `js/leaderboardView.js`, `js/journey.js`, `js/homeGamify.js`, `js/feesPage.js`, `js/attendance.js`.

## 3. Backend Serverless Endpoints (`api/`)
- **Identity & Admin**: `api/create-student.js`, `api/reset-password.js`, `api/manage-teacher.js`, `api/_teacherAdmin.js`.
- **Assessments & Drills**: `api/drill.js`, `api/weekly-test.js`, `api/memoriad.js`, `api/jmcwc.js` (backed by `_jmcwcGenerate.js`, `_jmcwcGrade.js`, `_jmcwcSaveQueue.js`).
- **Realtime & Engagement**: `api/_duels.js`, `api/_liveDuels.js`, `api/_liveClass.js`, `api/_royale.js`, `api/_rush.js`, `api/_fairPlay.js`.
- **Operations & Comms**: `api/backup.js`, `api/_fullBackup.js`, `api/weekly-report.js`, `api/_feeEmail.js`, `api/_reportEmail.js`, `api/_featureFlags.js`.

## 4. Verification (`tests/`)
- Executed via `npm test` (`node --test tests/*.test.js`) and `npm run lint` (`tsc --noEmit`).
- Covers API handlers, PGlite SQL/migration parity, concurrency guards, role authorization, fair-play rules, and UI state modules.
