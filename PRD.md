# Product Requirements Document (PRD) — Trendz Tracker

## 1. Overview
**Trendz Tracker** is a multi-centre mental-math, Abacus, Memoriad, and JMCWC (Junior Mental Calculation World Championship) training, assessment, and analytics platform. It serves students, teachers, and centre administrators with timed drills, weekly tests, live duels, daily tasks, attendance/fee tracking, and gamified leaderboards.

## 2. Target Users & Roles
- **Student**: Practices Abacus, Flash Anzan, Basics, Elements, Memoriad, JMCWC papers, and live/1v1 duels; tracks personal records, streaks, XP, badges, and weekly reports.
- **Teacher**: Manages assigned classes/students, reviews homework and practice records, conducts live classes, and monitors student progress.
- **Admin / Centre Admin**: Creates student/teacher accounts, manages centre-scoped cohorts, fee settings, announcements, weekly tests, feature flags, and full backups/restores.

## 3. Core Functional Requirements
- **FR-1 (Authentication & Access Control)**: Student ID (`STU101` → `stu101@trendz.local`), teacher, and admin login via Supabase Auth with role-based route guards (`js/guard.js`) and PostgreSQL Row Level Security (RLS).
- **FR-2 (Practice & Competition Simulators)**:
  - **Abacus & Basics/Elements Drills**: Timed drills (`api/drill.js`, `js/drillPlayer.js`) with personal-best tracking.
  - **Memoriad & JMCWC Simulators**: Blueprint-driven paper generation, custom difficulty, auto-grading, and answer-slot persistence (`api/memoriad.js`, `api/jmcwc.js`, `api/_jmcwcGenerate.js`, `api/_jmcwcGrade.js`).
  - **Flash Anzan & Rush**: Configurable speed/digit-count visual flash training (`js/flash.js`).
- **FR-3 (Live Duels, Royale & Tournaments)**: Real-time/async duels (`api/_duels.js`, `api/_liveDuels.js`, `api/_royale.js`, `api/_tournaments.js`) with fair-play checks (`api/_fairPlay.js`).
- **FR-4 (Weekly Tests & Reporting)**: Atomic weekly test submission, centre-scoped leaderboards, attendance, fee tracking/QR, and scheduled/on-demand weekly/monthly reports (`api/weekly-test.js`, `api/weekly-report.js`).
- **FR-5 (Operations & Resilience)**: Full backup/export (`api/backup.js`, `api/_fullBackup.js`), feature flags (`api/_featureFlags.js`), and offline-friendly `DemoDB` fallback when Supabase keys are unset.

## 4. Non-Functional Requirements
- **Security**: Strict Postgres RLS (`is_admin()` `SECURITY DEFINER`), server-side JWT verification (`verifyAdminCaller`) for privileged endpoints, and isolated `SUPABASE_SERVICE_ROLE_KEY`.
- **Testing**: Automated Node.js test suite (`node --test tests/*.test.js`) including in-memory Postgres parity tests via `@electric-sql/pglite`.
- **Deployment**: Vite static/hybrid build (`vite.config.ts`) + Express local dev server (`server.ts`) + Vercel Serverless Functions (`api/`, `vercel.json`).
