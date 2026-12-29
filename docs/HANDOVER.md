# Project Handover & Session Ledger

> **Notice to any developer or assistant reading this**:  
> Read this file **first** before touching any code. Update this file **last** before ending any session.  
> Newest session entries always stay on top.  
> **Guides are part of every change** (owner's rule, 2026-12-23): update the matching files in `docs/guides/` in the same pull request. See rule 9 in `docs/CONSTRAINTS.md`.

---

## Current Status Overview

### Session: 2026-12-30 (Sample data tidied, privacy page updated)

#### Summary
- Tests, demo data and docs now use the same made-up students (`STU501`, "Student 59"). No migration or staging SQL changed.
- Demo Mode has one made-up password for every demo account, `DEMO_PASSWORD` in `js/auth.js`. Guide: basics/19.
- `privacy.html` matches the wording in the Android 1.3 app, and keeps the newer Google and Resend email lines.

### Session: 2026-12-30 (Safer check in the staging scripts; phone video removed)

#### Summary
- 11 `supabase/staging_*.sql` scripts were meant to stop on the live database by looking for one student's name and old ID. IDs changed on 2026-12-12, so that check matched nothing. Nine of them also set their own "this is staging" line, so nothing else would have stopped them.
- They now run only where the staging test account `stg-adm@trendz.local` exists in `auth.users`, and stop everywhere else before changing anything. **Never create that account on production.** ADR-057.
- If staging lacks the account, create it there under Authentication > Users (`supabase/staging_disposable_fixture.sql` lists the test accounts).
- Not covered: `staging_flash_simple_mode`, `staging_live_classes_feature`, `staging_simple_practice` and `staging_student_access_*` never had such a check.
- A phone video is deleted from `.aistudio/` and from `public/assets/aistudio/` (an identical copy that the website published), and `.gitignore` keeps that temporary folder out. It is still in the older Git history.
- Tests: `tests/stagingScriptGuard.test.js` (all 11 scripts). No migration, page or guide change.

### Session: 2026-12-29 (Own tasks only for Grandmaster, counted in the streak)

#### Summary
- Parth: remove own tasks from Graduate and Master, keep them for Grandmaster, and count them for the streak. One finished own task makes the day count, even with teacher's tasks open.
- Migration `84_own_tasks_grandmaster_streak.sql` (rollback in `supabase/rollbacks/`): `can_choose_own_tasks()`, `daily_todo_log.own_done` with a trigger, `streak_day_counts()`, `streak_calc()`. **Apply before releasing the website.** Old own tasks of Graduate and Master students are kept and hidden.
- My Day texts changed in `js/studentHome.js`. Tests: `tests/ownTasksStreak.test.js`, `tests/ownTasks.test.js`. Guides: student/student, teacher/todos, basics/09. ADR-056.

### Session: 2026-12-29 (Docs: old test passwords removed)

#### Summary
- `docs/TESTING.md`, `docs/HANDOVER.md` and `docs/THREAT.md` no longer contain sign-in passwords. This repository is public: name the test account, never its password.
- `js/auth.js` still has the demo passwords, because Demo Mode checks them. That code runs only on `localhost`, `127.0.0.1` and `run.app` (`isDemoAllowedHost()`).
- Documents only: no page, database or guide change.

### Session: 2026-12-29 (My Day: count and streak texts with own tasks)

#### Summary
- Parth's screenshot: a student with only an own task saw "0 of 0 tasks done today", and "Does not affect streak" next to "any practice counts". The chip now reads "Own tasks do not affect streak" (Parth's wording) on days with teacher's tasks.
- `myDayTexts()` in `js/studentHome.js`: the heading counts teacher's and own tasks together ("No tasks today" when there are none). With no teacher's tasks an own task says "Counts toward streak", which is what the database already did.
- The streak rule itself is unchanged. No migration. Tests: `tests/ownTasks.test.js`. Guides: student/student, teacher/todos.

### Session: 2026-12-29 (Live duels: answers register at once)

#### Summary
- Parth: duels were slow to accept an answer. Cause: the page waited for the database after every answer.
- `js/liveDuel.js` now shows right or wrong itself (`liveQuestionAnswer()` in `shared/liveDuel.js`) and sends tries to `live_duel_try()` in order in the background (`sendQueue`). The database still keeps the score. Parth approved this exception to rule 8 (see `docs/CONSTRAINTS.md`, ADR-055).
- The visible one-second wait now starts at the second wrong try on a sum.
- No migration. Tests: `tests/liveDuelInput.test.js`. Guides: student/live-duel, basics/12.

### Session: 2026-12-28 (Live duels: answers check themselves)

#### Summary
- Parth's ask, like Matiks: no Enter after each question, and no way past a wrong answer. Covers every live duel (quick match, challenge, rematch, ghost race, tournament match). Battle royale and play-later duels still use Enter.
- Migration `83_live_duel_try.sql` (rollback in `supabase/rollbacks/`): `live_duel_try()`, plus `digits` and `me.position` in `live_duel_state()`. **Apply before releasing the website**: the new page cannot send answers without it.
- A wrong try keeps the question, shuts the box for 1 second and counts in `attempted` (so XP accuracy is as before). Only right answers get a row in `live_duel_answers`.
- `live_duel_answer()` is unchanged. The Android app still uses it: there, a wrong answer moves on.
- Tests: `tests/liveDuel.test.js`, `tests/liveDuelInput.test.js`. Guides: student/live-duel, basics/12. ADR-054.

### Session: 2026-12-28 (Emails through Gmail)

#### Summary
- Centre weekly reports failed every Sunday since 2026-12-06: Resend refuses other recipients until a domain is verified, and the institute has no domain yet.
- New `api/_gmail.js`: the weekly report and the fee emails go through Gmail when `GMAIL_USER` and `GMAIL_APP_PASSWORD` are set in Vercel. Without them nothing changes (Resend).
- A failed week is not sent again by itself: `report_log` allows one scheduled report per week and centre.
- Tests: `tests/gmail.test.js`. Guides: basics/17, owner/fee-payments. ADR-053. No migration.

### Session: 2026-12-26 (Switches for live classes and more; beta)

#### Summary
- Feature switches page: new position **Beta** (picked students and centres, `js/betaPicker.js`), and 11 new switches: `live_classes`, `homework`, `weekly_tests`, `resources`, `leaderboard`, `monthly_report`, `basics`, `flash_anzan`, `elements`, `simple_practice`, `jr_mcwc`. All start on Everyone, so nothing changes until the owner moves one.
- Migration `82_beta_switches.sql` (rollback in `supabase/rollbacks/`): table `feature_beta`, `feature_beta_set`, `feature_beta_list`, `feature_in_beta`; `feature_allowed`, `feature_allowed_for`, `feature_flags_list` and `feature_flag_set` know the new state. Apply it before releasing the website; without it the page hides Beta and the new switches are missing.
- Links to a page of a hidden feature are hidden everywhere by CSS (`featureCss`), staff menus included. This also applies to the older switches.
- The server refuses live class calls and weekly-test starts, and the database refuses new homework, for people whose switch is off.
- The switch cache is dropped with the profile cache, because a beta differs per person.
- Tests: `tests/betaSwitches.test.js`. Guides: owner/feature-switches, basics/13 and one line in each page with a new switch. ADR-052.

### Session: 2026-12-26 (Daily tasks by level or student, own tasks)

#### Summary
- Daily To-Do form: "Who gets this task?" with a tickbox menu of levels and students (`js/audiencePicker.js`). Owners and directors tick whole levels, students or both. Teachers tick only their own students.
- Graduate, Master and Grandmaster students add their own tasks in My Day (`js/ownTasks.js`). They never touch the streak. Switch `own_tasks`, on for everyone.
- Migration `81_task_audience_own_tasks.sql` (rollback in `supabase/rollbacks/`). **Apply before releasing the website**: the page and `api/_dailyTasks.js` read the new `levels` column. It edits one line of the live `flash_start()` in place and stops if that line is not there.
- Fixed: an owner's edit of a teacher's task gave it to all students.
- Tests: see `docs/TESTING.md`. Guides: `teacher/todos.md`, `student/student.md`, `basics/09-streaks-todos-shields.md`. ADR-051.

### Session: 2026-12-26 (Same links no longer repeated)

#### Summary
- Owner's ask: things like Duels came up too many times. Rule now: a page does not advertise a page that is already in the menu, unless the link carries something new (a count, "your turn", an unfinished test).
- **The home pages are the exception.** The owner wants the student, teacher, centre and owner homes kept exactly as they are, tiles and links included. Ask before changing them.
- Students: Arena lost its intro line, Duels link, Duels tab and Rewards tab (prizes are on the Store page; the tab returns for students only while the Store is switched off). `#duels` and `#rewards` links redirect. Duels lost its Arena tile, Store its Arena link, and Account its Monthly report and Leaderboard buttons.
- Staff: the button row on staff Account and the doubled Tasks link on Homework are gone. Teachers and owners reach duels through a small link on the Arena page (hidden for students).
- Tests: "Arena, Duels and Store do not advertise one another" in `tests/appRail.test.js`. No migration.

### Session: 2026-12-26 (Basics and Simple rounds: stopwatch removed)

#### Summary
- `pages/basics-practice.html`, `js/basicsPractice.js`, `BASICS_TIME_MODES` in `js/practiceStats.js`: the "Unlimited (stopwatch)" choice is gone. The choices are 30 seconds, 1, 2 and 5 minutes.
- Old stopwatch scores are kept and still labelled "Unlimited" in history. `/api/drill` still accepts the old mode for pages that were open before the release.
- The Simple page (`js/simplePracticePage.js`, `SIMPLE_TIME_MODES` in `js/simplePractice.js`) has the same four choices. A saved stopwatch choice falls back to 1 minute.
- Guides: `docs/guides/student/basics-practice.md`, `docs/guides/student/simple.md`. Tests: `tests/practiceStats.test.js`, `tests/simplePractice.test.js`. No migration.

### Session: 2026-12-26 (National Competition practice)

#### Summary
- New page `pages/national.html` (Practice > National Competition): three papers per level with the counts of the institute's 2026 question breakup, sets 1 to 14, on one long page that looks like the printed paper, 4 minutes per paper (`NATIONAL_SECONDS`). Graduate and above use the Level 6 papers, KA-2 and KA-3 the Bud papers.
- Blank answers are never counted as wrong. Division asks for quotient and remainder (both chosen by Parth).
- Migration `80_national_practice.sql` (rollback in `supabase/rollbacks/`): `national_practice_log`, two columns on `simple_practice_results`, switch `national_practice` ("Only me" at first). Apply it before releasing the website: the Simple page works without it, but the new page cannot save.
- Marked in the browser, so no XP, like Simple. Counts for the auto-pause activity check, not for the streak.
- Level 6 Paper 1 follows Level 5's decimal layout, because its practice sheet was not among the files.
- Tests: `tests/nationalPractice.test.js`. Guide: `docs/guides/student/national.md`. ADR-050.

### Session: 2026-12-23 (Centre page: auto-pause off/on for heads)

#### Summary
- `js/centre.js` Students tab: the Manage menu has "Turn auto-pause off / on" (`set_student_auto_pause`, migration 78) and the Status column shows the auto-pause labels from `inactivityLabel()`. Closes the gap noted in the guides entry below (heads could not reach the button).
- Guide updated: `docs/guides/centre/centre.md` (tabs, code, data, Good to know). `docs/guides/teacher/students.md` checked, no change needed. No migration.

### Session: 2026-12-23 (Plain-language guides for every page)

#### Summary
- New `docs/guides/`: one guide for each of the 67 pages (public, student, teacher, centre head, owner), 26 basic guides on why the main features work as they do, and an index in `docs/guides/README.md`.
- Written for the owner, not only for developers. The owner asked that every fix or change updates its guides in the same pull request, with no backlog: rule 9 in `docs/CONSTRAINTS.md`, `CLAUDE.md`, and `tests/guides.test.js` (every page has a guide, links and named files exist). The repository is public: no keys, student names or private numbers in guides.
- Checked against PRs 258 to 263 (Progress page, visit counts, auto-pause exemptions).
- Gap found, not fixed: heads may turn auto-pause off by database rule, but `centre.html` has no button and they cannot open `students.html`.
- No change to the website's code and no migration.

### Session: 2026-12-23 (Auto-pause: top levels never paused, per-student switch)

#### Summary
- Migration 78 (`78_auto_pause_exemptions.sql`, rollback in `supabase/rollbacks/`): Master, Grandmaster and Graduate students are never auto-paused (`auto_pause_exempt_level()`). Those already paused for inactivity are switched back on by the migration (7 fresh days, logged).
- Teachers of the student, heads of their centre and owners/directors can turn the auto-pause off or on for one student (`set_student_auto_pause`, stored in `student_activity_state.exempt`, logged as `auto_pause_off` / `auto_pause_on`).
- `student_idle_status()` / `inactivity_overview()` return `exempt` and `exempt_reason` ('level' | 'staff'); exempt students are never due and get no "practise today" banner.
- Students page: "Never paused (level)" / "Auto-pause off" tags and a "Turn auto-pause off / on" button per student (hidden while the switch is Off).
- Tests: `tests/autoPauseIdle.test.js` (migration 78 block).

### Session: 2026-12-23 (Score sheet times stand out; skills section in plain words)

#### Summary
- `js/dashboardComponents.js` score sheet: times are as large as scores, and the fastest time in each row is blue (`fastestSeconds`). Total time leaves out partial rounds. The staff student details page shows the same sheet.
- `js/skillsView.js` skills section (student Progress and staff student details): a count of strong skills, up to 3 to practise first with the reason and the goal, times tables, then every skill with correct answers, time, goal and a word for the result. The small weekly time lines were removed. Rules for strong and weak are unchanged, except that a skill needs 5 answers (was 3) before it gets a colour, the same as the strong rule.
- No migration. Tests: additions in `tests/skills.test.js`.

### Session: 2026-12-23 (Student Progress page shows growth; anonymous visit counts)

#### Summary
- `pages/progress.html`, `js/progress.js`, new `js/progressGrowth.js`: the page opens with a weekly goal, best numbers, questions per week, a 4-week calendar, one skill week by week with the next target, what got better and what to practise next. Attendance and the per-section week boxes are in a closed "Attendance and this week in detail" part. The combined chart stays on the staff student details page only. It uses rows the page already loads (limits raised to 1,000 for this page only, through options in `js/dashboardData.js`). The score sheet is lower down and hidden for students without Jr.MCWC rounds.
- Visit counts: `js/usage.js` sends page, phone or computer, student / staff / visitor and a random per-tab number to `/api/usage` (`api/_usage.js`, a rewrite to `/api/config`), which passes it to PostHog as `trendz_page_viewed`. Pages are listed in `shared/sitePages.js`; a page not listed is not counted. Off until `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST` (`https://us.i.posthog.com`) are set in Vercel and the site is rebuilt.
- The PostHog project also receives events from another app, so always filter by `trendz_page_viewed`.
- No migration. Privacy page and CONSTRAINTS rule 6 updated. Tests: `tests/progressGrowth.test.js`, `tests/usage.test.js`. ADR-049.

### Session: 2026-12-23 (Pages open sooner; faster staff reads)

#### Summary
- `js/featureFlags.js`: after the first page of a visit, a page opens with the last known feature switches (up to 30 minutes old) while fresh ones load, instead of waiting for the database. A switch that changed is applied as soon as it arrives: a page switched off closes, a page switched on reloads once. The database still refuses writes to features that are off.
- `js/rpcCache.js` `cachedBoardRpc`: `leaderboard` and `practice_highest_records` answers are reused for 60 seconds per person and tab. They are forgotten when a round is saved (`showRoundRewards`) and when leaving any page where a score can change (`forgetBoardsAfterScoring`, called by `requireAuth`; add new scoring pages to `SCORING_PAGE`). Live duel data is not cached.
- `vercel.json`: the catch-all "check every time" rule stood after the font and icon rules, and Vercel uses the last match, so fonts and icons were re-checked on every page. It is now first. Fonts are kept for a year; pictures, icons and `theme-boot.js` for a day. To replace a picture sooner, give it a new file name.
- Migration `77_fast_row_rules.sql`: the read rules on results, activity_results, student_xp_events, simple_practice_results, drill_sessions, student_rounds, attendance and profiles ask for the person's role once per query, not once per row. Who sees what is unchanged. NOT applied to production yet. It works with or without 74 to 76, and the website change does not depend on it.
- Tests: `tests/fastRowRules.test.js`, `tests/featureFlagsRefresh.test.js`, `tests/cacheHeaders.test.js`, additions in `tests/rpcCache.test.js`. ADR-048.

### Session: 2026-12-22 (Faster pages; live duels unchanged)

#### Summary
- Migration `74_fast_reads.sql`: missing indexes, and `streak_calc`, `league_board`, `xp_totals`, `my_live_duels`, `live_duel_centre_of`, `display_name_for` no longer scan every student. Awards and leagues settle once a day (`settle_runs`, `settle_once_a_day`) instead of on every view. Answers are unchanged.
- Migration `75_student_home_bundle.sql` + `js/homeBundle.js`: the student home page makes 2 database requests instead of 31 (plus the Online now names when others are online). Adding a card with its own RPC to that page: add it to the bundle and to `BUNDLED`. If the database is too busy to answer, the page tries the bundle once more after 0.5 to 2 seconds, and only then lets the cards ask, spread over 3 seconds, so an overload does not grow by about 25 requests per page.
- Migration `79_fast_account_status.sql`: `my_account_status` for one student only. It was part of 74, which would have undone the never-paused rule of migration 78 on the live database (78 went live first), so it now comes after 78 and keeps that rule.
- Apply 74, then 75, then 79, **before** releasing the website.
- Guides updated: student home, and basic guides 2, 17, 21 and 23.
- **Live duels are not touched.** A 90-second "I am here" beat instead of the shared `duel-lobby` presence channel was built and taken out again: Parth does not want people to linger in Online now, a shortened challenge list, or app and website students not seeing each other. Any later change for scale must keep those three, including for app versions already installed.
- Known limit: every page change is sent to every online student on `duel-lobby`, so its messages grow with the square of the students online. Measured on a local copy of Supabase Realtime 2.67: one page change costs about 2 messages per online student. If everyone changes page once a minute, the published limits (100 messages a second on Free, 2,500 at the top standard limit) are reached at about 55 and 270 students online; at once every 2 minutes, about 75 and 390.
- Supabase Auth also allows 150 sign-ins or token refreshes per 5 minutes per IP address by default (a school sharing one internet line).
- Load measured on a private copy with 3,000 made-up students; no real student data. Realtime, Auth and Vercel were not part of that test.
- Tests: `tests/fastReads.test.js`, `tests/homeBundle.test.js`. ADR-046.

### Session: 2026-12-16 (Live duels: "In a round" tag in Online now)

#### Summary
- New `js/roundStatus.js`: a student is "in a round" from a successful `start` / `rush_start` POST to `/api/drill`, `/api/memoriad` or `/api/weekly-test` until `submit` / `rush_submit` (or 15 minutes), noticed by wrapping the page's own `fetch` once (started from `startDuelPresence`). Live duel races call `setInRound()` in `startRace` / `showResults`.
- `js/duelPresence.js` re-tracks presence with `busy` (true/false only; never the category or mode) and passes `busyIds` to `onPresence(fn(ids, busyIds))`. Online now (live duel page) and the home card's Challenge list show an amber "In a round" tag instead of the Challenge button; the home list also shows the level.
- Note: students already count as online on every student page (guard.js starts presence).
- Migration `73_duels_ignore_leaderboard_hide.sql` (Parth chose on a card): with `open_matchmaking` on, students hidden from leaderboards still show in Online now, quick match and challenges (`live_duel_open_student` drops the `leaderboard_visible` check; `live_duel_online_players` ignores it); they stay off every leaderboard. API `live_invite` follows.
- Tests: `tests/roundStatus.test.js`, new cases in `tests/openLiveMatchmaking.test.js`.

### Session: 2026-12-16 (Live duels: Online now list shows every level and centre)

#### Summary
- Migration `72_open_live_lobby.sql`: with switch `open_matchmaking` on, `live_duel_online_players` lists online students of every level and centre that `live_duel_matchable` allows, with `level` per row; `live_duel_respond` re-checks `live_duel_matchable`. Off: back to same level, own or opened centres.
- API `live_invite` drops the same-level rule while the switch is on. Lobby rows show the student's level. Home card count follows the same list.
- Tests: `tests/openLiveMatchmaking.test.js` (lobby, accept, rollback), `tests/liveDuel.test.js` (invite). ADR-044 updated.

### Session: 2026-12-16 (Live duels: open matchmaking by rating)

#### Summary
- Migration `71_open_live_matchmaking.sql` + switch `open_matchmaking` (Everyone). "Find an opponent" pairs any active, leaderboard-visible student of any level and any active centre, closest duel rating first (window 100, +50 every 3 s, max 400; ghost after 10 s as before). New `live_duel_open_student`, `live_duel_matchable`, `live_duel_matchable_ids` (service role only); `live_duel_claim_pair` checks `live_duel_matchable`.
- API (`api/_liveDuels.js`): `matchableIds()` replaces `pairableIds()` in quick match and rematch; falls back to migration 43 + same level when 71 is missing. `pickLiveOpponent` takes `{ anyLevel }`. "Your best" ghost counts duels at any level.
- Unchanged: lobby list, direct challenges, ghost runs, weekly topper, tournaments. Copy now says "near your rating" instead of "at your level" on the quick-match screens.
- Tests: `tests/openLiveMatchmaking.test.js` (PGlite), new cases in `tests/liveDuel.test.js`. ADR-044.

### Session: 2026-12-16 (Teachers and above practise; Streak board shows them)

#### Summary
- Migration `70_staff_practice.sql` + switch `staff_practice` (Everyone). Teachers, centre heads, vice heads, directors and owners practise every mode for themselves with full access (`get_student_effective_access` scope `staff`), not their level's student preset. Jr.MCWC and weak-spot drills stay student-only.
- Their practice counts for the **Streak** leaderboard only: no XP (so no badges, leagues, coins, feed posts), never sent to fair play, streak = plain practice days (student to-do tasks never apply). `leaderboard()` gains `staff_role`; on the Streak board active, visible staff of the viewer's centre (owners and directors on every centre) appear on every level's board with a role chip, and owners get no profile link for them.
- API: `verifyStudentCaller(req, { allowStaff: true })` in `/api/drill` and `/api/memoriad`; staff may only use `start` (no duel, challenge, homework or to-do), `submit`, `rush_start`, `rush_submit` (`staffPracticeRefusal`). `simple_practice_log` accepts staff.
- Pages: practice pages use `PRACTICE_PAGE_ROLES` (`js/roles.js`); Practice page lists staff modes; rail and More sheet get "My practice" for teacher, centre and admin layouts (hidden when the switch hides it).
- Rollback restores the exact production bodies. Tests: `tests/staffPractice.test.js`.

### Session: 2026-12-15 (Notebook top bar + achievements, about, franchise redesigned)

#### Summary
- All four public pages now share `css/notebook.css` (fonts, colours, top bar, buttons, taped prints, sticky note, back-cover footer) and `js/notebookShell.js` (top bar, phone menu, dateline, click-to-load YouTube). Home adds `css/home.css` + `js/home.js`; inner pages add `css/pages.css` + `js/pages.js` (photo viewer) + the existing `js/site-pages.js` (journey, Limca books, WhatsApp forms).
- Top bar = notebook index tabs (Home, Achievements, About, Franchise); the open page's tab is white and joins the paper. Below 941px a menu button.
- Inner pages: page head with dateline, handwritten title and a numbered Contents card; eyebrows removed; ruled index cards, taped prints, red ticks; the journey is a handwritten timeline whose years turn red as the blue line reaches them; forms are written on the page; parents' enquiry is the orange sticky note.
- Removed (no longer used): `css/landing.css`, `css/site-pages.css`, `js/landing.js`. `css/fonts.css` stays for the app.

### Session: 2026-12-15 (Home page rebuilt as a maths notebook, with the 3D abacus)

#### Summary
- `landing.html` rebuilt from scratch, top bar to footer, with its own `css/home.css` and `js/home.js`. `css/landing.css`, `css/site-pages.css` and `js/landing.js` are untouched and still serve about, achievements and franchise.
- Look (owner picked "Maths notebook" on a card): grid-paper page, red double margin line, blue-ink handwriting headings (Kalam), body in Figtree, red teacher's ticks and remarks, orange sticky-note buttons, photos taped in, back-cover footer. Fonts self-hosted in `public/fonts` (kalam-400/700, figtree; OFL).
- Hero: headline, a column sum the visitor answers ("Q. Add in your head"; gets harder after right answers; red tick or the right total), and a live 3D abacus (`js/abacus3d.js`, three.js 0.187.0, owner approved the dependency) that shows each answer. three.js is a dynamic import after first paint (~140 KB gzip chunk); `public/landing/img/abacus-3d-poster.webp` shows until the first frame and stays without WebGL.
- Sections: how children learn (3 steps), World stage rail 2016-2026 (arrows, drag, keys, progress), Limca records, course index cards, click-to-load YouTube, Trendz Tracker phone sketch, WhatsApp enquiry note.
- Followed Impeccable + frontend-design: no eyebrows, no gradient text, no scroll fade-ins; one motion moment (the tick/remark). Regenerate the poster after changing the model. No migration.
### Session: 2026-12-15 (Achievements journey timeline)

#### Summary
- `achievements.html`: new "Our journey" section (`#journey`) after the stats band: 2006 → 2012 → 2016–2019 → 2020 → 2026 → "We are not stopping here" finale. Uses only photos already in `public/landing/img` and `public/site/img`; every photo opens in the existing lightbox.
- Animation (`js/site-pages.js`): orange line fills with scroll, dots and giant side years light up as the line passes, cards slide in, photos wipe open, the finale's "Next up" line rotates. Stats band counts up. All off under `prefers-reduced-motion`.
- Styles at the end of `css/site-pages.css` (`.journey-sec`, `.jr-*`). To add a milestone, copy one `<li class="jr-item">` and set its `data-year`.
- All 31 photos from Parth's Google Drive folder are in `public/site/img/journey/` (`-480`/`-1200` webp). They fill the new 2023 Bali (AIAMA, 4 Silver 2 Bronze) and 2024 Mind Sports Olympiad (Bronze) milestones, extra photos on other years, and an auto-scrolling "And a thousand more moments" strip under the timeline. No migration.

### Session: 2026-12-15 (Supabase logs, round 2)

#### Summary
- Prod was ~61 MB/day of API logs (24.5k requests). Top lines: browser profile re-check every page (1,191), server `auth.getUser` (715), server profile reads (680), `today_ist` (645, 508 from the server).
- `api/_authCache.js`: `getUserCached()` reuses a verified token for 60 s (never past its expiry; only real supabase-js clients, so test doubles are not cached). Profile/role checks still run every call. `istTodayLocal()` replaces server `today_ist()` RPCs in drill.js, _duels.js, _dailyChallenge.js.
- `js/auth.js`: a cached profile younger than 60 s (`PROFILE_RECHECK_AFTER_MS`) is used without the background re-check.
- Tests: `tests/authCache.test.js`. avatarStore "buying the same item twice" fails on main too (not ours).

### Session: 2026-12-13 (Public privacy policy page)

#### Summary
- New public page `/privacy.html` (vite input + `NAV_STAGE_AND_PUBLIC_ALLOWLIST`), needed for the Android app's Google Play listing. The owner confirmed the company name, parents' permission and the deletion promise (30 days, backups within a further 90).
- The system only soft-deletes students, so that deletion promise is kept by hand for now.
- Keep the page in step with what the site stores or sends to other companies. No migration.

### Session: 2026-12-13 (Fewer API calls for Supabase Logs Ingest)

#### Summary
- Supabase now meters Logs Ingest (5 GB a month for the whole org). On prod ~90% of log bytes are API gateway (edge) logs, one line per request, about 2.4 KB each, so the lever is fewer repeated requests.
- `js/rpcCache.js`: sessionStorage cache (per tab) for read-only RPCs, joins simultaneous calls, never caches errors, cleared by `clearProfileCache()` (sign-out, profile edits).
- Uses: `get_student_effective_access` 2 min (cleared by every access save; teacher student-detail view reads fresh), `my_centre_status` 5 min per user, `today_ist` 5 min (7 callers via `cachedTodayIst`). `syncPrefsForProfile` pulls `my_preferences` once per 10 min per tab (local edits still push right away).
- Android emulator left open on staging polled ~2,000 requests an hour (lobby every 3 s); that fix is in the Android repo.
- No migration. Tests: `tests/rpcCache.test.js`.

### Session: 2026-12-12 (Homework ticks itself off)

#### Summary
- Migration `69_homework_auto_credit.sql`: switch `homework_auto` (Only me first) and `homework_auto_credit()` (student's own call). It credits Basics and Flash practice the student already finished (not only sessions started from the homework card): same category and at least the assigned length for Basics, same digits/count/mode/speed for Flash, saved result present, started between assigned and due date, never credited to any homework and not bound to another. History entries carry `"auto": true`. Elements, Memoriad, Main Round and paper homework are unchanged.
- `js/homeworkData.js`: `autoCreditHomework()` runs once per page before homework loads; the homework card shows "Practice with these settings counts automatically" while it is on.
- Rollback drops the function and switch (credited rows stay). Tests: `tests/homeworkAutoCredit.test.js`.

### Session: 2026-12-12 (Weekly tests: repeat last test next week)

#### Summary
- Weekly Tests page: "Repeat last test next week" (top) and "Use again next week" (on a selected test) open the create form filled from that test: same type, sections in order, level, notes, reminder; date and online window moved whole weeks so it lands on or after today; generic titles renamed "Weekly Test 20 Dec". Students get new numbers because questions are generated per attempt. Nothing is saved until Save. No migration.
- `js/weeklyTestReuse.js` (pure helpers), `openTestModal(null, { copyFrom })` in `js/weeklyTests.js`. Tests: `tests/weeklyTestReuse.test.js`.
- Not done from idea 5: automatic per-level drafts every Friday (there is no draft status on weekly_tests; repeat-and-check covers the barrier first).

### Session: 2026-12-12 (Class perks for coins)

#### Summary
- Migration `68_class_perks.sql`: reward items and requests get `currency` ('xp' | 'coins'; new items are coins). Coin perks are paid through `student_coin_ledger` (reason `reward`, ref `reward:<id>`; the ledger guard refuses an overdraft) and refunded on cancel or reject (`refund`, once per request). `reward_balance` (XP) counts XP requests only.
- Seven ready-made perks for every centre (40 to 200 coins; median practising student earns about 40 coins a week), behind the new `class_perks` switch (Only me first).
- Centre heads and vice heads run the shop for their centre (`reward_staff_centre`): add perks (stamped with their centre), edit only their own, see and decide their students' requests. Assigned teachers may mark given/rejected (`reward_can_decide`). Owners and directors see everything.
- Arena Rewards tab (`js/arena.js`, `js/arenaView.js`): coins wallet, "N coins to go", coin labels; staff view for heads, shared perks not editable by heads. Centre rail gets "Class perks" (`/pages/arena.html#rewards`). Demo mode has no reward data.
- Rollback hides coin items, drops the switch and helpers, restores the old functions; keeps rows. Tests: `tests/classPerks.test.js`.

### Session: 2026-12-12 (Night-owl mode and Sunday parents card)

#### Summary
- Migration `67_night_owl_parents_sunday.sql` adds two switches, both "Only me" first: `night_owl` and `parents_sunday` (switch rows only). Rollback deletes the rows.
- Night-owl mode (`js/nightOwl.js`): 10 pm to 5 am India time the student home shows a calm banner with "One short round" (Basics), hides the live duels card and leaderboard/duel/arena tiles (`.night-owl` in `css/studentHome.css`). Nothing is blocked and the streak counts as usual.
- Sunday parents card (`js/sundayParents.js`): Sunday from 4 pm India time the student home shows "This week, for parents" (from `my_profile`) with "Send to parent on WhatsApp"; Hide keeps it away until next Sunday (localStorage per date). The WhatsApp text is English then Hindi (`buildParentSummaryHindi`, `buildParentShareText` in `js/profileView.js`); the profile card uses the same bilingual text while the switch is visible. Demo mode has no `my_profile`, so the card does not show there.
- `fullBackup.js` schema version `67_night_owl_parents_sunday`. Tests: `tests/nightOwlParents.test.js`.

### Session: 2026-12-12 (Slipping-away list for teachers and heads)

#### Summary
- Teacher home (`pages/teacher.html`) and centre home (`pages/centre.html`) show "Slipping away": active students with no practice for 3 to 6 days (last practice from `inactivity_overview`, migration 63), longest gap first. Each row has "WhatsApp parent" (`wa.me/?text=`, no phone stored) with a short English + Hindi message that uses first names only.
- `js/slippingAway.js` (pure helpers + demo data), `loadInactivityOverview(centreId)` now narrows an owner's view to one centre. No migration. The card hides when nobody is slipping or the data is unavailable.
- Tests: `tests/slippingAway.test.js`.

### Session: 2026-12-12 (Cash fees: heads record fees paid in cash)

#### Summary
- Migration `66_cash_fees.sql`: `fee_payments` gets `method` ('upi' default | 'cash'), `receipt_no` (up to 40 chars) and `recorded_by`. `utr` may be empty, but only for cash (`fee_payments_method_utr_check`: UPI keeps the 12-digit rule).
- `fee_record_cash(student, amount, paid_on, receipt_no)`: owner, director, centre head or vice head (own centre only) records an approved cash payment. Amount 1 to 10 lakh, date not in the future and within 400 days, refused while the student has a UPI claim waiting for a check. Paid-until moves one year like `fee_decide`. Audited in `role_audit` as `fee_cash`.
- `fee_payments_list` (now also returns method and receipt_no) and `fee_overview` are open to heads and vice heads for their own centre (`fee_staff_centre()`). Approving or rejecting UPI claims stays owner/director only.
- Fee payments page (`js/feePayments.js`): "Record cash" on Due and Paid rows (amount, paid on, receipt). Heads see "Waiting for the owner or a director to check" instead of Approve/Reject. Exports carry method, UTR and receipt. Centre rail gets "Fee payments" (head and vice head).
- `fullBackup.js` schema version `66_cash_fees`. Rollback in `supabase/rollbacks/66_cash_fees_rollback.sql` (keeps the columns and cash rows).
- Tests: `tests/cashFees.test.js` (PGlite + page helpers), `tests/appRail.test.js`.

### Session: 2026-12-12 (Quick wins: forgiving login IDs, weak-spot tile, this week vs last week)

#### Summary
- Login (`js/auth.js`): `loginIdCandidates()` tries the ID as typed, then the tidy form, so `bar01`, `bar 1`, `Bar-100` and `bart2` sign in as BAR_01, BAR_100 and BAR_T02. Old IDs still work (the typed form is tried first). The wrong-login message now says "IDs look like BAR_01. If you are not sure, ask your teacher."
- Practice page (`js/practiceHub.js`): a "Fix my weak spots" tile (`/pages/skills.html`) shows while the `weak_spot_drills` switch is on for the viewer. No nav item was added (the nav structure tests pin it). Turning the switch to Everyone is the owner's step on Feature switches.
- Migration `65_practice_pulse.sql` (read only): `student_practice_between(from, to)` (service only; same practice tables as migration 63) and `practice_pulse(p_centre)` for staff, per student: practised today, practice days in the last 7 days and in the 7 days before. Scope as `inactivity_overview` (network: all or p_centre; heads: centre; teachers: assigned students). Rollback in `supabase/rollbacks/`.
- Centre home and owner overview show one line: "16 of 28 students practised this week, up from 14 the week before" (`js/practicePulse.js`, `.pn-pulse` in `css/panels.css`). Hidden until migration 65 is on the server.
- Centre home "Practised today" / "Not practised" now also count online practice from `practice_pulse` (centre_today only saw scoresheet rows). Teacher cards show "N to review" (unverified scores from the last 7 days of their students).
- Tests: `tests/practicePulse.test.js` (PGlite), `tests/simpleUserIds.test.js` (forgiving IDs), `tests/appRail.test.js` (weak-spot tile).

### Session: 2026-12-12 (Design polish part 5: landing and sign-in)

#### Summary
- Public pages (`css/landing.css`, `css/site-pages.css`) and the sign-in brand panel (`css/style.css` .login-*): the "AI-made" tells from the Taste audit are gone. Eyebrow labels are plain orange caps text (no pill and dot); no orange glow under buttons; flat navy hero (no radial glows or dot grid); hero photos and the Jr MCWC badge sit straight (no tilt) without heavy shadows; no glow behind Videos; app mock and Limca book hover don't tilt.
- Big headlines: letter-spacing eased from -0.045em to -0.03em so words don't touch.
- Buttons press back down on click (`:active`).
- CSS only; copy and photos unchanged.
- Design polish series done: fonts (#210), icons (#213), student pages (#216), staff panels (#218), landing and sign-in (this).
### Session: 2026-12-12 (Design polish part 4: staff panels)

#### Summary
- Staff home headers (`.sf-hero`) and page header cards (`.sf-page-head`): plain white card with one hairline border, title in the normal text colour; no gradient, glow or thick blue bottom edge (same as the student header).
- Stat cards on staff pages: no coloured side stripe or per-card rainbow tints (blue, green, amber, violet, pink); colour now only marks states.
- Card headers plain; student initials avatar and active test row use the blue tokens (no violet).
- Table rows: the Delete button is an outlined red button that only fills on hover, so it no longer shouts on every row.
- Follow-up idea (not done): the Students table still shows five action buttons per row; the centre panel's one "Manage" menu would be calmer.
- CSS only.
### Session: 2026-12-12 (Design polish part 3: student pages)

#### Summary
- Student home header: plain white card with one hairline border (no graph-paper texture, no thick blue bottom edge, no glow behind the level badge); name in the normal text colour. "Up next" panel lost its dotted background.
- No violet/indigo anywhere on student pages: Live Duels card, live duel arena, battle royale and tournament heroes are one flat deep navy (`#17306B`), no glows; profile hero, avatar, badges and eyebrow use the blue tokens.
- Other decorative gradients flattened (leaderboard podium steps and graph, monthly report header, achievements hero, daily tiles).
- Leaderboard: board types are one row of pill tabs (chosen one filled blue; scrolls sideways on a phone) instead of a grid of boxes; time period buttons are 44px tall and in one scrolling row on phones.
- CSS only; no markup or data changes.
### Session: 2026-12-12 (Design polish part 2: line icons instead of emoji)

#### Summary
- `js/icons.js`: one set of inline SVG line icons (shapes copied from Lucide, ISC licence; no package, no CDN). `uiIcon('🏠')` returns the SVG; unknown glyphs come back unchanged, so reward emoji (medals, stickers, store items) stay emoji on purpose.
- Used in: side rail, phone tab bar and sheets (`js/appRail.js`), staff page emblems and settings entries (`js/staffUi.js`), student home tiles and Coming up rows (`js/studentHome.js`), Practice page tiles (`js/practiceHub.js`), student home header facts (`data-ui-icon` + `hydrateIcons`).
- Staff panels: `enhanceStaffUi` now also swaps emoji in icon slots (tabs, menu items, tiles, avatars, alerts) and at the start of KPI labels, hero facts and buttons, as lists re-render (`iconizeLeadingEmoji`).
- Page titles (h1/h2) lost their emoji prefixes; greeting 👋 removed.
- To add an icon: add the emoji and Lucide name to the map and regenerate `ICON_PATHS` (copy the inner `<path>`s of the Lucide SVG).
- Tests: `tests/uiIcons.test.js`.
### Session: 2026-12-12 (Shareable achievements, certificates and staff achievement alerts)

#### Summary
- Parth: make the site advertisable. Small wins are shareable pictures, big wins get a certificate, and every achievement reaches the student's teacher(s), centre head and vice head. Also "more animated, game-like", and badges and collectible cards shareable.
- Migration `62_achievement_sharing.sql` (rollback in `supabase/rollbacks/`): `achievement_alerts` + `achievement_alert_reads`, triggers on new badges, class level-ups and Star of the Month / Champion of the Week, and RPCs `staff_achievement_alerts`, `staff_achievement_alert_mark`, `achievement_share_info`. Feature switches `achievement_sharing` and `achievement_alerts` start owner_only.
- Privacy (Parth): share pictures show first name + centre only; full name only on the certificate.
- `js/shareCard.js` draws the 1080x1350 share card and the certificate PNG with canvas; `js/shareDialog.js` is the animated "Share your win" dialog (flip-in, shine, confetti; Web Share API, download fallback).
- Profile: "My wins" strip (`js/profileWins.js`), Share on earned badges and collected cards (also in the chest reveal), animated badge wall (pop-in, NEW ribbon for 3 days, hover shine) and holo shine on epic/legendary cards. Round summary: Share button next to "Badge unlocked!".
- Certificate page: `?m=<moment id>` (badges, awards, level-ups; old `?badge=` links still work), logo, unroll + stamp animation, PNG download, Share (opens the first-name card), print/PDF.
- Staff Home (teacher, centre head, owner): "🎉 Achievements" card (`js/achievementAlerts.js`) with unread count, 👏 Cheer (the student sees 👏 on their wins) and Mark all seen.
- Applied on staging and checked in a rolled-back transaction with a real teacher and student.
- Tests: `tests/achievementSharing.test.js`.

### Session: 2026-12-12 (Division on the Simple page)

#### Summary
- Simple page (`pages/simple.html`, `js/simplePractice.js`, `js/simplePracticePage.js`): new "Division" group with ÷ 2 to ÷ 9, 2–5 mix and 2–9 mix (`div_table_N`, `div_mix_2_5`, `div_mix_2_9`). Questions are built from the multiplication facts (divisor × 1..10), so answers are whole numbers 1 to 10. A "Division format" picker (shown only for division) chooses "18 ÷ 2 = _" or "2 × _ = 18"; the choice is remembered in localStorage and not stored with the score. Same timed rounds, offline logging, best scores and access editor as the tables.
- Migration 64 (`64_simple_division.sql`): the activity check and `simple_practice_log` accept the 10 new keys; access rules that already allowed all 13 old Simple activities get the division keys too. Rollback in `supabase/rollbacks/`.
- Tests: `tests/simplePractice.test.js`.

### Session: 2026-12-12 (Design polish part 1: self-hosted fonts, display headings)

#### Summary
- Start of the site-wide design polish (Taste + UI UX Pro Max audit; Parth chose to keep the app's blue, navy + orange stays on public pages).
- Fonts are now served from `/fonts` (`public/fonts/*.woff2`, `css/fonts.css`): Inter for text, Bricolage Grotesque for display headings. No page loads Google Fonts any more.
- App pages: `--font-sans` was 'Plus Jakarta Sans' but that font was never loaded, so the app showed the device's system font. It is now Inter. New token `--font-display`; `h1` and `h2` use it.
- `vercel.json`: `/fonts/*` cached for a year (immutable).
- Next parts: SVG icons instead of emoji, student pages, staff panels, landing/sign-in.
### Session: 2026-12-12 (Level presets open online Basics practice; "My level" records)

#### Summary
- Bug: the Basics page (`js/basics.js`) checked a student's level preset by category *name*, but the access editor saves category *ids*. Every student whose level limits Basics (Level 1, 2, 3, KA-3 on prod) saw "No permitted basics categories", so no online practice button. Now the whole category (id + name) is checked, for the dropdown and for typed scores. No data change was needed: prod presets were already correct.
- Highest Records card (`js/practiceRecordsCard.js`): a third toggle with the student's own level (e.g. "Level 1") shows the fastest students in that level per category. It sends `scope: 'level'` to `practice_highest_records`, which already supported it (no migration). Staff and students with no level don't see it.
- Note: Highest Records are not centre-scoped (they never were). Only one centre is live, so this is the same as centre-only today; if more centres go live, scope them like the leaderboards (Master/Grandmaster cross-centre).
- Tests: `tests/basicsLevelPresetAccess.test.js`.

### Session: 2026-12-12 (Pause students after 7 days without practice)

#### Summary
- Migration 63 (`63_auto_pause_idle_students.sql`, rollback in `supabase/rollbacks/`): a nightly pg_cron job (00:10 IST) deactivates a student who has not practised for 7 full IST days. Nothing is deleted; it only sets `profiles.active = false`.
- "Practice" = any practice row: results with a total > 0, activity_results, skill_attempts, drill_sessions, simple_practice_results, daily_challenge_attempts, weekly_test_attempts, weekly_test_practice_attempts, journey_sessions, live_duel_answers, jmcwc_attempts (`student_last_practice()`, skips missing tables).
- Clock = latest of last practice, account created, last reactivated, and the day the switch was turned on (Parth chose "fresh 7 days for everyone" at launch). Switch `auto_pause_idle`: Off (default) / Only me = dry run (lists only) / Everyone = pauses. Off then on again = fresh 7 days (use it for holidays).
- Teachers can now activate / deactivate their own assigned students (`set_student_active`, Students page buttons); heads their centre; owner/director everyone. Every change by any path is logged in `student_activation_log` with reason `inactivity` or `staff` (trigger on profiles.active).
- Login: a paused student sees "Your account was paused because you did not practise for 7 days. Please ask your teacher to switch it back on." (`my_account_status()`, `js/inactivity.js`). Student home shows a reminder banner in the last 3 days (only when the switch is Everyone). Students page shows "Paused: no practice", "Pauses tonight", "N days left" tags and a summary line.
- Tests: `tests/autoPauseIdle.test.js` (PGlite).

### Session: 2026-12-12 (Owner / director panel made simpler, part 3 of the panels work)

#### Summary
- Admin Home (`pages/admin.html`, `js/adminOverview.js`): the hero says the real role (Owner / Director); four tappable "today" tiles (active, practised today with a bar, not practised yet, 7-day accuracy with the longest streak) replace the five stat cards; tapping a tile filters the student list. A "Centres today" card row shows practice per centre (owners/directors, only when there are 2+ centres; `centreTodayCards`). The "inactive for 3+ days" box is folded by default. Status chips (All, Practised today, Not yet today, Paused) replace the status select (kept hidden for the script). Quick tiles moved below the list.
- Network page (`pages/network.html`, `js/network.js`): totals as tappable tiles (filter People), one card per centre with "Open centre" and a Manage menu (Edit, Suspend, Archive…), role chips on People, and a Manage menu per person (Move, Change role or centre, Pause). Cross-centre duels and the change log are folded.
- Shared `js/panelMenu.js` (row Manage menus: one open at a time, opens upward above the phone tab bar); centre.js uses it too.
- The admin overview table also turns into cards on phones (`#overview-table` in `STACK_TABLES`).
- Tests: `tests/staffPanels.test.js`.

### Session: 2026-12-12 (Teacher panel made simpler, part 2 of the panels work)

#### Summary
- Teacher Home (`pages/teacher.html`, `js/teacherOverview.js`): greeting with a "Mark attendance" button, a "Today" row of four tappable tiles (not practised, scores to verify, flagged, upcoming tests), then "Not practised today" (each row opens the profile), "Needs a look" (flagged first, then unverified scores) and upcoming tests as short lists. The seven tiles at the top moved to a small "More tools" row at the bottom. Tiles and blocks the teacher has no permission for are hidden (`data-perm`, `js/staffHome.js`).
- Teacher side menu: Home, Students, Attendance, Review, Tests, Homework first; Tasks, Live, Reports, News, Resources under "More" (a thin line separates them when the menu is collapsed).
- Phones: the Students, Review and Attendance tables become one card per row (`labelStackTable` in `js/staffUi.js`, `.sf-stack` in `css/staffPages.css`). This also applies to admins on those pages.
- Tests: `tests/appRail.test.js` (teacher menu order, teacher Home ids).

### Session: 2026-12-12 (Centre head panel redesign, part 1 of the panels work)

#### Summary
- Centre heads and vice heads now get the side menu (desktop) and bottom tabs (phone) like teachers: Home, Students, Teachers, Heads, Fair play, Community, and for heads only Settings and Backup (`js/appRail.js`, `headerNav.js` mounts it for these roles).
- `pages/centre.html` + `js/centre.js`: a greeting header, a Home section with tappable numbers (active students, practised today, not practised, waiting for review), an alert for students with no teacher, a "Not practised today" list and one card per teacher. Sections open by `#home`, `#students`, `#teachers`, `#staff`, `#settings`, `#backup`.
- Students list shows each student's teacher and practice today; filter chips (All, Active, Not practised today, No teacher, Paused); the four row links became one "Manage" menu; rows turn into cards on phones. Teachers are cards with a "Choose students" button.
- New shared stylesheet `css/panels.css` (`pn-` classes) for the teacher and director panels that follow.
- `account.html` now opens for centre heads (it used to bounce them back).
- Migration `60_centre_today.sql`: read-only `centre_today(centre)` (counts and dates only). Without it the Home leaves out practice numbers. Rollback `supabase/rollbacks/60_centre_today_rollback.sql`.
- Tests: `tests/centrePanel.test.js` (migration 60 on PGlite, home summary helpers), `tests/appRail.test.js` (centre menu).

### Session: 2026-12-12 (Masters and Grandmasters of every centre on all leaderboards)

#### Summary
- Parth (2026-12-12): leaderboards stay centre-only, except that **Master and Grandmaster level students of every centre appear on every centre's leaderboard**. Their full profile (practice scores and so on) stays visible to their own centre only.
- Migration `61_network_masters_on_leaderboards.sql` (59 and 60 are taken by the Move students and Centre panel work): new `is_network_level(level)`; `leaderboard()` widens only its centre filter to `centre_id = my centre OR is_network_level(level)` and gains a `centre_code` column (the other centre's code, NULL for your own centre), so it was dropped and created again from the live production body. `leaderboard_group_size()` counts the same group so friendly bands stay right.
- What students see: a Master's (or Grandmaster's) own-level board ranks the Masters of all centres; "All levels (your centre)" shows the centre plus every centre's Masters and Grandmasters; other levels' own-level boards are unchanged. Other-centre rows show a 🏫 centre chip (table and podium) and a note under the board. `student_id` is still returned to owners/directors only, so nobody else gets a profile link to another centre's student.
- Not changed: weekly-test, speed-task, league and daily-challenge boards (their tests and tasks belong to one centre).
- Checked on staging inside a rolled-back transaction with a second centre (results as expected), then on prod after a `backup_pre61` copy of the two function definitions.
- Rollback: `supabase/rollbacks/61_network_masters_on_leaderboards_rollback.sql`.
- Tests: `tests/networkMastersLeaderboard.test.js`.
### Session: 2026-12-12 (Move a student to another teacher or centre)

#### Summary
- New `move_student(p_student, p_teacher, p_centre)` (migration `59_move_students.sql`, rollback in `supabase/rollbacks/`). Heads and vice heads change a student's teacher inside their centre; owners and directors can also move the student to another active centre. Old teachers lose the student; audit rows in `teacher_audit_log` (and `role_audit` "transfer" for centre moves).
- Login ID, XP, results, attendance and fees stay with the student (all keyed by student id). Leaderboards follow `profiles.centre_id`.
- UI: one shared dialog `js/moveStudent.js` (builds its own modal). Used by the centre panel (new Teacher column + "Move" per active student), the network panel ("Move" for students; "Role / centre" for a student who only changes centre now also goes through `move_student`) and the student page for owners/directors.
- Tests: `tests/moveStudent.test.js` (PGlite on migrations 30/32/33/36/59 + helpers).

### Session: 2026-12-12 (Simple login IDs: BAR_01, BAR_T01, TZ_01)

#### Summary
- Login IDs (`profiles.student_code`) are now made by the database, never typed: students `<CENTRE_CODE>_<nn>` (BAR_01), staff in a centre `<CENTRE_CODE>_T<nn>` (BAR_T01), owners/directors `TZ_<nn>`. Two digits, more past 99 (BAR_100). One counter per prefix in `user_code_counters`; `next_user_code(role, centre)` takes the next number under a row lock and skips any ID already used as someone's current or old ID. Decided with Parth on 2026-12-12; IDs never change when a person moves centre.
- Migration `58_simple_user_ids.sql` renumbers everyone already there by join date (deleted people too) and keeps each old ID in `profiles.legacy_code`. Sign-in emails in `auth.users` are unchanged.
- Login: `resolveLoginEmail()` in `js/auth.js` calls `login_email_for(id)` (anon may call it) so old and new IDs both work. It only answers for `@trendz.local` accounts, so real email addresses are never handed out. If the function is missing (migration not applied yet), login works as before.
- Add-person forms (Students page, Teachers page, Centre panel, Network panel) no longer have an ID box; the toast shows the new ID after saving. The API ignores any code the browser sends (`api/_userCodes.js`).
- Demo mode mirrors the format with `shared/userCodes.js`.
- The migration also makes TEACH_02, TEACH_03 and TEACH_04 (Baran) teachers with default permissions; they had been added as students by mistake (confirmed by Parth 2026-12-12). Their past practice results stay.
- Rollback: `supabase/rollbacks/58_simple_user_ids_rollback.sql` gives the old IDs back.
- Applied and checked on staging (`trendz-tracker-staging`). Not applied to production; the owner applies it after a backup.
- After applying on production, list old and new IDs for the centre with:
  `SELECT legacy_code AS old_id, student_code AS new_id, full_name, role FROM profiles WHERE deleted_at IS NULL ORDER BY role <> 'student', student_code;`
- Tests: `tests/simpleUserIds.test.js` (migration on PGlite, login lookup, rollback, helpers); create-staff and create-teacher tests now expect database-made IDs.

### Session: 2026-11-26 (JMCWC online practice matches the official simulator workbooks + custom practice sets)

#### Summary
- The online Main Round runner now shows the paper the way the official JMCWC 2026 simulator workbooks print it: every category is a sheet on one long page with its German / English heading and note, numbered questions, the answer after "=", a "Punkte / Points" value beside each question, a "Total value" per sheet and a paper total. The single-card form view was removed. Pure helpers live in `js/jmcwcPaper.js`.
- The completed review adds the revision-workbook footer: Total Time Taken, Total Score / max, Marks To be Corrected, and score plus questions to correct per sheet.
- New **Custom Practice Set** (revision sheet style): students pick 0-10 questions for each official level of each category (levels are the paper slots grouped by points, easiest first; the default is one per level; at most 150 questions). Server actions `custom_options`, `custom_create` and `custom_grade` in `api/_jmcwcServer.js` with helpers in `api/_jmcwcCustom.js`.
- Custom sets are practice only and need no database migration: the private questions travel to the browser sealed with AES-256-GCM (24 h, bound to the student), and the server grades them on submit. Nothing is written to `jmcwc_*` tables, history or homework. Answers are kept in `localStorage` per user until submit.
- Optional env `JMCWC_CUSTOM_SET_SECRET` (16+ chars) sets the sealing key; when unset the server falls back to `SUPABASE_SERVICE_ROLE_KEY`. Changing it invalidates unfinished custom sets only.
- Tests: `tests/jmcwcPaper.test.js`, `tests/jmcwcCustom.test.js`; `tests/jmcwcWorksheetIdentity.test.js` harness now provides `buildPaperSheetModel`.

### Session: 2026-11-03 (Phase 17c — JMCWC Round Scores Interface, Online Simulator Runner, Admin JMCWC Panel, Private Backup & Student Deletion)

#### 5-Line Session Summary
- Extracted the pure, zero-dependency save-queue coordinator and keepalive builder into `shared/jmcwcSaveQueue.js` (re-exported by `api/_jmcwcSaveQueue.js`) with zero server imports, and created the browser controller module `js/jmcwcClient.js` (controllable clock `nowMs`, monotonic timer derived from `active_ms`, accessible inputs for all 14 answer types, `localStorage` unsent recovery scoped by `userId + attemptId`, and review/history formatters).
- Integrated **Manual entry** and **Online practice** tabs into `/pages/round-scores.html` and `js/roundScores.js`, displaying the student's non-editable assigned group label (`"Ask your teacher to assign your JMCWC group."` when unassigned), keeping online practice unavailable to students while `published = false` in production, enforcing the 3-unfinished-flat-round cap with resume cards and disabled explanation, providing unrestricted category-wise practice with neutral target comparison, displaying configured targets beside manual category entry times, and adding a combined `Manual` / `Online` round history table without merging weighted JMCWC marks into legacy accuracy, Points leaderboard, or weekly-test scores.
- Built the full JMCWC Runner & Review views on `/pages/round-scores.html` with responsive category/question navigation (no marked-for-review feature), immediate question/input hiding on explicit Pause, `pagehide`/`visibilitychange` (`keepalive: true` with `Authorization: Bearer` header and 48 KB patch fallback), lease loss (`409 LEASE_MISMATCH`), or 2-hour (`7,200,000 ms`) expiry, early/paused submission confirmation, takeover confirmation, and completed review using frozen attempt `max_marks` and `"One valid answer"` when alternatives exist.
- Added the **JMCWC Online Simulator Administration** section to `/pages/rounds.html` (`js/rounds.js`) for student group assignment (surfacing `"Complete this student's unfinished simulator attempts before changing group."` on trigger errors), student deletion JMCWC preview counts, read-only paper/source status (no publication controls exposed), per-group category targets & legacy category mapping, and attempt filters + completed review modal (with no attempt-delete shortcut to bypass the 3-flat-round cap).
- Extended private server backup/restore ordering (`api/_backupTables.js`, `api/backup.js`, `api/_mirror.js`, `docs/RESTORE.md`) for all 7 JMCWC tables while excluding `jmcwc_payloads` (answer keys) from public backups and Google Sheets mirrors, added `admin_get_student_deletion_preview` and `admin_delete_student_jmcwc_data` (`403 ATTEMPT_DELETE_SHORTCUT_FORBIDDEN` unless deleting student account), and added `tests/jmcwcPhase17c.test.js` and updated `tests/backup.test.js`.

#### Verification Status & Production Gate (CRITICAL)
1. **Local Unit & Mocked Controller Checks (Passed)**:
   - `tests/jmcwcPhase17a.test.js`, `tests/jmcwcPhase17b.test.js`, `tests/jmcwcPhase17c.test.js`, and `tests/backup.test.js` pass under `node --test`.
   - Note: Phase 17b and 17c automated tests run against an in-memory contract emulator and controllable-clock controller harness. They **do not** establish actual PostgreSQL transaction locking, advisory lock serialization (`pg_advisory_xact_lock`), trigger execution, or multi-connection concurrency correctness.
2. **Compilation & Bundle Safety Checks (Passed)**:
   - `npm run build` (`vite build`) compiles all HTML/JS entry points cleanly.
   - Verified `shared/jmcwcSaveQueue.js`, `js/jmcwcClient.js`, `js/roundScores.js`, and `js/rounds.js` contain zero imports of server credentials, generators (`_jmcwcGenerate`), or graders (`_jmcwcGrade`), and never reference nonexistent columns such as `last_heartbeat_at`.
3. **Real PostgreSQL / Live API Integration & Concurrency Testing (Pending — Feature Unavailable to Students)**:
   - Live Supabase PostgreSQL integration and concurrency checks are **pending**.
   - All three JMCWC papers (`junior1`, `junior2`, `senior`, `version = '2026.1'`) remain `published = false` in production, keeping online practice unavailable to students until the owner completes the live database integration checklist below.

#### Owner Live PostgreSQL Integration & Concurrency Testing Checklist
Before setting `published = true` on any row in `public.jmcwc_papers`, run the following checks against your staging/deployed Supabase PostgreSQL instance:
1. **Unpublished Paper Gate (`jmcwc_create_attempt`)**: With `published = false`, verify `POST /api/jmcwc` `{ action: 'create', mode: 'flat' }` as an assigned student returns `409 Conflict` (`"Paper is not published for student attempts."`).
2. **Staging Paper Publication & Group Guard (`jmcwc_assignment_guard`)**: In staging (or for a dedicated test paper), set `published = true`, assign a test student to `junior1`, create 1 unfinished flat attempt, then attempt to change the student's group to `junior2` in Admin Rounds -> verify PostgreSQL trigger `jmcwc_assignment_guard()` rejects the update with `"Complete this student's unfinished simulator attempts before changing group."`
3. **Three-Unfinished-Flat-Round Cap**: Start 3 flat attempts for the test student without submitting -> verify the 4th flat `create` call is rejected by `jmcwc_create_attempt` (`"Complete an existing flat round before starting a new one (maximum 3 unfinished flat rounds)."`), while `mode = 'category'` attempts still succeed. Submit 1 flat round -> verify a new flat round can now be created.
4. **Single Running Attempt Constraint (`jmcwc_one_running`) & Lease Rotation**: Resume Flat Round #1 (`status = 'running'`), then resume Flat Round #2 -> verify PostgreSQL `jmcwc_act` atomically pauses Flat Round #1, assigns a new `lease_id` to Flat Round #2, and returns `409 LEASE_MISMATCH` if the old lease from Flat Round #1 attempts a `save`.
5. **Advisory Lock Concurrency & Monotonic `save_seq`**: Send two concurrent `save` requests for the same running attempt (`save_seq = 0` and `save_seq = 1`, plus a duplicate `save_seq = 0`) -> verify `pg_advisory_xact_lock` serializes them without deadlocks and rejects stale `save_seq <= current`.
6. **Server Heartbeat Gap (`> 25,000 ms`) & 2-Hour Active Expiry (`jmcwc_tick`)**: Let a running attempt sit idle for `> 26s` without a heartbeat -> verify `jmcwc_list` / `jmcwc_act` transitions it to `status = 'paused'` without adding the idle gap to `active_ms`. Test `active_ms >= 7,200,000` on a flat attempt -> verify `jmcwc_tick` transitions it to `status = 'grading'` with `submitted_reason = 'time_limit'` and `/api/jmcwc` settles it to `status = 'submitted'` via `jmcwc_finalize`.

---

### Session: 2026-11-03 (Phase 17a & Phase 17b — JMCWC Dynamic Scoring Contract, Pure Generators/Graders, Save Queue & Authenticated Server APIs)

#### 5-Line Session Summary
- Saved the owner's deployed read-only Supabase database snapshot permanently at [`docs/JMCWC_DATABASE_CONTRACT.json`](./JMCWC_DATABASE_CONTRACT.json) (7 tables: `jmcwc_assignments`, `jmcwc_attempts`, `jmcwc_categories`, `jmcwc_papers`, `jmcwc_payloads`, `jmcwc_scores`, `jmcwc_targets`; 9 functions: `jmcwc_act`, `jmcwc_assignment_guard`, `jmcwc_check_student`, `jmcwc_create_attempt`, `jmcwc_finalize`, `jmcwc_list`, `jmcwc_paper_guard`, `jmcwc_tick`, `jmcwc_validate_marks`) and referenced it across project docs (`DATA.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `THREAT.md`, `TESTING.md`, `HANDOVER.md`).
- Completed Phase 17a pure JMCWC modules (`api/_jmcwcMath.js`, `api/_jmcwcBlueprints.js`, `api/_jmcwcGenerate.js`, `api/_jmcwcGrade.js`) and generated `supabase/jmcwc_2026_1_papers.sql` for `junior1`, `junior2`, and `senior` (`version = '2026.1'`, `published = false`, 23 sections each, inserted by owner into Supabase).
- Hardened `api/_jmcwcGrade.js` so non-blank inputs (including punctuation-only strings like `","` or `"x"` in prime factorization) never return `verdict: 'skipped'`, matching `jmcwc_finalize`'s exact PostgreSQL `coalesce(btrim(a.answers->>(q->>'id')), '') = ''` blank check.
- Built the pure client/shared save-queue coordinator `api/_jmcwcSaveQueue.js` (`createJmcwcSaveQueue`, `normalizeAnswerPatchValue`, `sanitizeAnswerPatchObject`) and the authenticated JMCWC server handler `api/_jmcwcServer.js` + `api/jmcwc.js` (mounted at `/api/jmcwc` in `server.ts`) implementing all student actions (`status`, `init`, `list`, `create`, `read`, `resume`, `save`, `heartbeat`, `pause`, `submit`) and admin actions (`admin_get_overview`, `admin_set_assignment`, `admin_set_target`, `admin_set_category_mapping`, `admin_get_papers`, `admin_list_attempts`, `admin_get_attempt_review`) with strict response whitelisting and automatic `status = 'grading' -> 'submitted'` settlement.
- Added comprehensive automated test suites in `tests/jmcwcPhase17a.test.js` and `tests/jmcwcPhase17b.test.js` covering all 13 required lifecycle, authorization, concurrency, lease, sequence, timeout, abandonment, grading-retry, whitelisting, and admin scenarios.

---

### Session: 2026-10-20 (Phase 9b-2 — Mental Multiplications, Mental Square Roots, Step Boxes & Exit Button Fix)

#### 5-Line Session Summary
- Extended `api/_memoriad.js` and `api/memoriad.js` with **Mental Multiplications** (10 questions of two 8-digit numbers, exact `BigInt` 15–16 digit product, 900s limit, `attempted * 5s` plausibility) and **Mental Square Roots** (10 distinct 6-digit non-square integers, exact `BigInt` half-up rounding to 5 decimals `"DDD.DDDDD"`, triangular $k(k+1)/2$ prefix-digit scoring up to 360 points, saving `correct` as fully correct roots and `settings.digits_total`).
- Created the pure, DOM-free step-box state machine `js/stepBoxes.js` supporting both the 16-state cyclic cross-multiplication pattern (`*` or sequential click checks `1..8` boxes from the right then leaves `7..1` on the left before resetting to `0`; `/` ignored) and the 6-box bounded square-root pattern (`*` checks left to right, `/` unchecks right to left).
- Updated `/pages/memoriad-play.html` and `js/memoriadPlay.js` with the Multiplications stage (5×2 overview grid, 8 step boxes highlighting both operand columns, 16 answer slots, disabled `"Side by side (coming later)"` format option) and the Square Roots stage (5×2 overview grid, 6 step boxes above the radicand, 8 answer slots with a fixed decimal point `___ . _____`, and per-question `Correct Digits` + `Points` results table).
- Fixed the competition stage **Exit** button by adding the `.open` visibility class to `#comp-stage-inline-modal` (`modal-backdrop open active`) and wiring backdrop click and `Escape` dismissal.
- Enabled all 4 modules on `/pages/memoriad.html` (`js/memoriad.js`), `js/memoriadCard.js`, `js/memoriadStats.js` (ranking Square Roots by highest `score` then shorter time, and Multiplications by highest `correct` then shorter time), and `js/demoDb.js`, and added unit tests in `tests/stepBoxes.test.js`, `tests/memoriadServer.test.js`, and `tests/memoriadStats.test.js`.

---

### Session: 2026-10-20 (Phase 9b-1 — Memoriad-Style Competition Practice: Shared Desktop Stage, Mental Calendar Dates & Mental Additions)

#### 5-Line Session Summary
- Built the pure server-side module `api/_memoriad.js` (`defaultRng` via `crypto.randomInt`, Gregorian leap-year/weekday helpers, `calendar` generator for 25–125 distinct dates in `1600..2099`, `additions` generator for 10 questions of ten 10-digit numbers summed with `BigInt`, evaluators, and plausibility speed gates) and the serverless endpoint `/api/memoriad.js` (`start` with 60/hr rate limit and 3h expiry stripping expected answers, `submit` computing `used_seconds`, atomic session claim, and `activity_results` insertion via service role).
- Extended `js/competitionKeys.js` with `'unstep'` (`'/'` and `NumpadDivide`) and created five pure, DOM-free client modules: `js/answerSlots.js` (11-slot `'rtl'`/`'ltr'` cursor, backspace, and gap compacting), `js/columnHighlight.js` (1- or 2-column step highlight in `'rtl'`/`'ltr'`), `js/calendarKeys.js` (`dayForKey` mapping `0..7`), `js/memoriadFormat.js` (date and weekday label formatting), and `js/memoriadStats.js` (best score per module, Calendar grouping by date count, last 5 tries, and weekly IST tries).
- Created `/pages/memoriad.html` (`js/memoriad.js`) displaying the 4 competition module cards (`Mental Calendar Dates`, `Mental Additions`, plus `Mental Multiplications` and `Mental Square Roots` marked `"Coming soon"`), personal bests, and last 5 tries in India time.
- Created `/pages/memoriad-play.html` (`js/memoriadPlay.js`) with a `< 1000px` desktop-keyboard guard, persistent `localStorage` settings, hidden-nav Concentration countdown, 1280×800 no-scroll competition stages for Calendar and Additions (with Fullscreen, Exit confirmation, upward timer, and full keyboard shortcuts), and a Results screen with 2-decimal used time, question-by-question review, and `"Try sending again"` network-failure recovery.
- Added the shared dashboard card `js/memoriadCard.js` to `/pages/student.html` and `/pages/student-detail.html` (read-only for admins), added `'memoriad'` to Daily To-Do setup and student checklists, registered both pages in `vite.config.ts` and student navigation bars, added 6 new unit test files (`tests/memoriadServer.test.js`, `tests/answerSlots.test.js`, `tests/columnHighlight.test.js`, `tests/calendarKeys.test.js`, `tests/memoriadFormat.test.js`, `tests/memoriadStats.test.js`), and updated `DECISIONS.md` (ADR-035), `DATA.md`, `THREAT.md`, `TESTING.md`, and `HANDOVER.md`.

---

### Session: 2026-10-20 (Phase 8c — Elements Worksheet Keyboard Shortcuts, Shared Competition Key Module & Active-Question Highlight)

#### 5-Line Session Summary
- Created the pure, DOM-free shared keyboard shortcut module `js/competitionKeys.js` (`keyAction(eventLike)`) mapping `+`/`NumpadAdd` to `'next'`, `-`/`−` (`\u2212`)/`NumpadSubtract` to `'previous'`, and `*`/`NumpadMultiply` to `'step'`, while returning `null` whenever `ctrlKey`, `altKey`, or `metaKey` is active.
- Added unit tests in `tests/competitionKeys.test.js` (`node --test`) verifying numpad keys, standard keys, Unicode minus (`−`), modifier keys (`Ctrl`, `Alt`, `Meta`), and non-matching keys returning `null`.
- Updated `js/elementDrill.js` so pressing `+` moves focus to the next question's input and `-` moves to the previous one (with `preventDefault()` so no character is inserted, and no wrap-around at the first/last question), while ignoring `'step'` (`*`) so Prime Factors drills continue to accept `*`, and keeping `Enter`, `Tab`, and arrow keys intact.
- Added an accessible active-question highlight on `/pages/element-drill.html` (coloured background + thicker border, not colour alone) that smoothly scrolls the focused question into view, controlled by a `"Highlight the active question"` toggle (default ON, persisted in `localStorage` inside `try/catch`).
- Added the one-line hint `"Numpad: + next question, - previous question"` under the timer, added touch-device `Previous` and `Next` buttons next to the timer, and documented the shared module design and test steps in `docs/DECISIONS.md` (ADR-034), `docs/TESTING.md` (Test Cases 48–49), and `docs/HANDOVER.md`.

---

### Session: 2026-10-20 (Phase 9a — Online Basics Practice One Question at a Time, Category-Name Generators & Locked Site Results)

#### 5-Line Session Summary
- Extended `api/_drills.js` with pure category-name-driven Basics question generators (`parseBasicsCategoryName`, `generateBasicsSet`, `stripBasicsExpected`, `checkSubmission`) supporting `<N>d<R>r` ($N \in [1, 4], R \in [2, 10]$, 40% subtraction probability, non-negative running total, no equal adjacent numbers), `<A>dx<B>d` (`1d` factors in $2..9$), and `<A>d/<B>d` (exact $A$-digit dividend with `1d` divisors in $2..9$).
- Extended `POST /api/drill` (`api/drill.js`) with `{ action: 'start', kind: 'basics', category_id, questions }` (validating active Basics category, 60 sets/hr rate limit, 30m expiry, returning `{ session_id, title, questions, target }` without expected answers) and `submit` (minimum speed `questions * 0.6s`, atomic claim, `today_ist()` RPC, inserting `results` with `source = 'site'` and `verified = true`, and linking `drill_sessions.result_row_id`).
- Built the pure one-question-at-a-time player `js/drillPlayer.js` (order, skipping, revisiting skipped items at the end of pass 1, `null` for unanswered, idempotent `finish()`) and pure stats module `js/practiceStats.js` (`bestResult`, `bestByCategoryAndCount`, `setsThisWeek` in IST).
- Created `/pages/basics-practice.html` (`js/basicsPractice.js`, registered in `vite.config.ts`) with setup (5 / 10 / 20 questions, level target, personal best), vertical/horizontal question display with count-up stopwatch, and results review reading `meets_target` from `results_with_target`, plus `"Practice online"` buttons on `/pages/basics.html` and Today's To-Do, and `"Recorded by the site"` (`source = 'site'`, locked) vs `"Typed"` (`source = 'typed'`) chips across Basics, Student Home, `/pages/review.html`, and `/pages/student-detail.html`.
- Added unit tests in `tests/drills.test.js` (300 seeded sets per generator, category name recognition, and `checkSubmission` edge cases), `tests/drillPlayer.test.js`, and `tests/practiceStats.test.js` (all 113 unit tests pass via `node --test tests/*.test.js`), and updated `HANDOVER.md`, `DECISIONS.md` (ADR-033), `DATA.md`, `THREAT.md`, and `TESTING.md`.

---

### Session: 2026-10-19 (Phase 7b — Simplify Flash Anzan to One Question Per Try, Pure Timeline & Per-Settings Stats)

#### 5-Line Session Summary
- Simplified the Flash Anzan trainer (`/pages/flash.html`, `/js/flash.js`) to **one question per try** (`digits` 1–5, `count` 2–1000 with `−`, `+`, `-10`, `+10`, `-100`, `+100` and silent clamping, `speed` 0.2–5.0s, `mode` add/add_sub, beep toggle, expected duration with >5-minute confirmation), and removed `js/flashPresets.js` and the `"questions per set"` setting.
- Built `/js/flashTimeline.js` (`buildTimeline(settings, count)` with `FLASH_BLANK_MS = 80`) to drive the `performance.now()` drift-corrected flash scheduler, a distraction-free progress bar, Stop confirmation, and automatic cancellation on `visibilitychange` (`"You left the page, so this try was cancelled. Start again when you are ready."`).
- Updated the post-flash answer flow to a single digits-only input (up to 10 digits, no minus sign, `inputmode="numeric"`, `Enter` confirms) with **Submit** and **I don't know** (`null`) buttons, retry on RPC failure, and an immediate Result screen (`Correct`/`Wrong`, `Your answer`, `Correct answer`, time, `Try again`, `Change settings`, and collapsed `"Show the numbers"` when `count <= 100`).
- Created `/js/flashStats.js` (`settingsKey`, `statsByKey` ignoring `questions` and `session_id` with `sum(correct)/sum(total)` for legacy row compatibility, `recentTries` for last 20 tries, and `triesThisWeek` in Indian time) and updated the shared Flash Anzan card in `js/dashboardComponents.js` and fixed demo fixtures in `js/demoDb.js`.
- Replaced `tests/flash.test.js` with `tests/flashStats.test.js` and `tests/flashTimeline.test.js` (testing 2, 50, and 1000 numbers) — all unit tests pass via `node --test tests/*.test.js` — and updated `/docs` (`HANDOVER.md`, `DECISIONS.md` ADR-032, `DATA.md`, `THREAT.md`, `TESTING.md`, `ARCHITECTURE.md`).

---

### Session: 2026-10-19 (Phase 8 — Elements Timed Worksheet Drills, Server-Side Generator/Grader & Dashboard Summaries)

#### 5-Line Session Summary
- Built the pure server-side drill engine `/api/_drills.js` defining all 18 timed "Elements" drills (`day_codes`, `month_codes`, `century_codes`, `time_conversion`, `squares_11_50`, `squares_51_100`, `cubes_11_50`, `cubes_51_100`, `divide_by_4`, `divide_by_7`, `prime_factors`, `modulo` disabled with `Coming soon`, `ratio`, `days_to_seconds` with 300s limit, `hours_to_seconds`, `minutes_to_seconds`, `number_to_be_squared`, `squares_3d_4d`) using injectable RNG and exact integer/`BigInt` arithmetic.
- Built the serverless endpoint `/api/drill.js` (and `verifyStudentCaller` in `api/_supabaseAdmin.js`, mounted in `server.ts`) enforcing active-student JWT auth, 60-sets/hour rate limiting on `drill_sessions`, stripping expected answers on `start`, atomic `open -> submitted` locking on `submit`, expiry (`time_limit + 30s`), minimum human speed (`attempted * 0.25s`), and zero-attempt filtering before inserting into `activity_results`.
- Created the browser catalog and pure stats modules (`js/drillCatalog.js`, `js/drillStats.js`) plus the student catalog page `/pages/elements.html` (`js/elements.js`) and responsive timed worksheet page `/pages/element-drill.html` (`js/elementDrill.js`) featuring a 250 ms `performance.now()` countdown bar, `Enter`/`Tab`/`ArrowDown` navigation, network-error retry preservation, and colour + text review breakdown.
- Integrated the shared Elements dashboard card (`js/elementsCard.js`), Personal Bests by Drill table, Recent Elements Sets (last 10) table, daily to-do `'elements'` action links (`Start →` to `/pages/elements.html`), and `"Elements"` top-navigation links across student and admin views (`/pages/student.html`, `/pages/student-detail.html`, `js/dashboardData.js`, `js/dashboardComponents.js`, `vite.config.ts`, `js/demoDb.js`).
- Added 31 new automated test suites in `tests/drills.test.js` (including 200 seeded runs per drill = 3,600 sets, known examples, parser edge cases, and start-payload leak checks) and `tests/drillStats.test.js` (all 93 unit tests across the repo pass via `node --test tests/*.test.js`), and updated `/docs` (`ARCHITECTURE.md`, `DATA.md`, `DECISIONS.md` ADR-031, `THREAT.md`, `CONSTRAINTS.md`, `TESTING.md`, `HANDOVER.md`).

---

### Session: 2026-10-19 (Phase 5c — Nightly Google Sheet Backup, Manual Store ZIP Export & Restoration Guide)

#### 5-Line Session Summary
- Built `/api/_backupTables.js` (single source of truth for all 18 tables: 12 snapshot + 6 append, primary keys, cursor columns, and sheet cell serializers), `/api/_google.js` (zero-dependency Node `crypto` RS256 service-account JWT signer, in-memory token cache, 2s retry on 429/5xx, `valueInputOption=RAW` Sheets REST v4 client, and secret redaction), and `/api/backup.js` (`GET` cron + `POST` admin `status`/`run` with 8s time budget, 3m stale lock recovery, 1m safe horizon, and keyset cursor paging).
- Added the nightly Vercel Cron job `{"path": "/api/backup", "schedule": "30 20 * * *"}` (~2:00 AM IST; runs only on Vercel production) to `vercel.json` and added `GOOGLE_SERVICE_ACCOUNT_JSON` and `BACKUP_SHEET_ID` to `.env.example` and `api/_configHelper.js`.
- Built the pure zero-dependency RFC 4180 CSV & uncompressed PKZIP Store builder in `js/backupExport.js` (IEEE 802.3 CRC32, formula-injection sanitization, 18 CSVs + `README.txt`) and the Admin Backup page `/pages/backup.html` (`js/backup.js`) with multi-pass Google Sheet backup runner, cell capacity bar (warning at 70% of 10M limit), 2-day staleness warning banner (on both `/pages/backup.html` and `/pages/admin.html`), and `Backup` link in the `Setup ▾` menu across all admin pages and `vite.config.ts`.
- Created the beginner-friendly disaster recovery guide `docs/RESTORE.md` covering step-by-step restoration from both the manual ZIP archive and the Google Sheet backup (including deduplicating append tables by `id` keeping latest `updated_at`/`changed_at`).
- Added 16 unit and integration tests in `tests/backup.test.js` (all 54 tests across the repository pass via `node --test tests/*.test.js`), updated `supabase/migrations/12_phase5c_backup_and_health.sql`, and updated `DECISIONS.md` (ADR-030), `TESTING.md`, and `HANDOVER.md`.

---

### Session: 2026-10-19 (Phase 5b — Weekly Report Email, Monthly Student Report & Milestone Alerts)

#### 5-Line Session Summary
- Built `/api/weekly-report.js` and pure email builder `/api/_reportEmail.js` (`buildWeeklyEmail(data)`) sending multipart HTML + plain-text weekly reports via `fetch` to Resend (`POST https://api.resend.com/emails`) with constant-time `CRON_SECRET` auth on `GET`, `verifyAdminCaller` on `POST` (`{ preview: true }` / `{ send: true }`), and idempotent `report_log` tracking.
- Added Vercel Cron configuration (`{"path": "/api/weekly-report", "schedule": "30 15 * * 0"}`, Sunday ~9:00 PM IST; **runs only on the Vercel production deployment**) to `vercel.json` while preserving `buildCommand`, `installCommand`, and `outputDirectory`, and added `RESEND_API_KEY`, `REPORT_TO_EMAIL`, `REPORT_FROM_EMAIL`, and `CRON_SECRET` to `.env.example` and `api/_configHelper.js`.
- Built the Monthly Student Report page (`/pages/monthly-report.html` and `/pages/report.html`, `js/monthlyReport.js`, `js/monthlyReportData.js`) powered by `student_month_report(p_student, p_month)` for both students (own report only) and admins (student selector + month selector), with print-friendly `@media print` layout, Copy Summary, and manual WhatsApp share link.
- Added the Streak Milestones alert card (`admin_milestones(7)` for 25/50/100/200-day streaks with student detail link, Copy Message, and manual WhatsApp link) and the Weekly Report Email panel (Preview modal, Send Report Now, and recent `report_log` history table) to `/pages/admin.html` (`js/adminOverview.js`).
- Added static Phase 5b sample data in `js/demoDb.js`, added unit tests in `tests/reportEmail.test.js`, and updated `HANDOVER.md`, `ARCHITECTURE.md`, `DECISIONS.md` (ADR-029), and `ROLLBACK.md`.

---

### Session: 2026-10-19 (Phase 5a — Points, Student & Admin Leaderboards, Competition Settings & Visibility Controls)

#### 5-Line Session Summary
- Built `/pages/leaderboard.html` (`js/leaderboard.js`, `js/leaderboardData.js`) for both Students (own level only, top 10 + own row below top 10 when outside, `"You"` highlight) and Admins (level filter, up to 200 rows, student detail links, no `"You"` highlight) across 4 boards (`Points`, `Streak`, `Practice days`, `Most improved`) and 3 periods (`This week`, `This month`, `All time`).
- Built the reusable Student Dashboard Leaderboard card module (`js/leaderboardCard.js`) on `/pages/student.html` reusing `leaderboard('points', 'week', null, 3)` to display the student's weekly rank/points (or `"Not on the board yet"`), top 3 names, and link to `/pages/leaderboard.html`.
- Built the Admin Competition Settings page `/pages/competition.html` (`js/competition.html`) under the `Setup ▾` menu to edit `weekly_test_multiplier`, `attendance_present_points`, `improved_min_entries`, and `leaderboard_names` via `UPDATE competition_settings` with numeric validation, friendly DB error messages, and a live sample student name preview (`"Aarav S."` vs `"STU501"`).
- Added the `"Show on leaderboards"` column with toggle and tooltip (`profiles.leaderboard_visible`) to `/pages/students.html` (`js/admin.js`, `js/api.js`) and wired `"Leaderboard"` and `"Competition"` across student/admin navigation bars and `vite.config.ts`.
- Added fixed static sample data for `leaderboard()`, `competition_rules()`, and `competition_settings` in `js/demoDb.js` without re-implementing any scoring/ranking formulas in JavaScript, and updated `HANDOVER.md`, `DECISIONS.md` (ADR-028), `DATA.md`, `THREAT.md`, and `TESTING.md`.

#### Done
- **Data Access & RPC Module** (`js/leaderboardData.js`):
  - Calls `supabase.rpc('leaderboard', { p_board, p_period, p_level, p_limit })` and `supabase.rpc('competition_rules')` exclusively — zero client-side calculation of points, ranks, streaks, or accuracy deltas.
  - Formats board units (`points`, `days`, `days`, `+<x>% accuracy`), builds dynamic `"How it works"` explanations from `competition_rules()` (including `"Only your level is shown."` for students), and supplies encouraging empty-state copy per board/period.
- **Student & Admin Leaderboard Page** (`/pages/leaderboard.html`, `js/leaderboard.js`):
  - Protected by `requireAuth(['student', 'admin'])`.
  - Automatically switches header navigation between student nav and admin nav based on `profile.role`.
  - Tabs: `Points`, `Streak`, `Practice days`, `Most improved`. Period selector (`This week`, `This month`, `All time`) shown for `Points` and `Practice days` and hidden for `Streak` and `Most improved`.
  - Student view: displays top 10 rows for the student's level, highlights `is_me` row with `"You"`, and renders the student's own row separated below the top 10 when `rank > 10`.
  - Admin view: adds a level dropdown (`All levels` or distinct levels from `profiles`), renders up to 200 rows, links each `display_name` to `/pages/student-detail.html?id=<student_id>`, and suppresses the `"You"` highlight.
- **Student Dashboard Leaderboard Card** (`js/leaderboardCard.js`, `/pages/student.html`, `js/student.js`):
  - Modular card calling `fetchLeaderboard({ board: 'points', period: 'week', level: null, limit: 3 })`.
  - Shows caller's weekly rank and points (or `"Not on the board yet"` when absent from returned rows), top 3 names with values, and `"Full leaderboard →"` link.
- **Admin Competition Settings Page** (`/pages/competition.html`, `js/competition.js`):
  - Protected by `requireAuth(['admin'])` and accessible under `Setup ▾ → Competition`.
  - Edits `weekly_test_multiplier`, `attendance_present_points`, `improved_min_entries`, and `leaderboard_names` (`first_name_initial` or `student_code`) with individual **Save** buttons updating `public.competition_settings`.
  - Includes a live sample student preview (`"Aarav Sharma"` / `"STU501"` → `"Aarav S."` vs `"STU501"`).
- **Admin Students Visibility Toggle** (`/pages/students.html`, `js/admin.js`, `js/api.js`):
  - Added `"Show on leaderboards"` column with tooltip explaining that hidden students do not appear on any board, and a toggle button updating `profiles.leaderboard_visible`.
- **Demo Mode Static Fixtures** (`js/demoDb.js`):
  - Added static pre-baked leaderboard rows per board/period, static `competition_rules()` / `competition_settings` storage, and `toggleStudentLeaderboardVisible` filtering without re-implementing SQL scoring rules.

---

### Session: 2026-10-19 (Phase 4c-2c — Import Validation Limits Mirroring, Pre-Flight `validatePayload`, Better Error Diagnostics & Import UI Polish)

#### 5-Line Session Summary
- Mirrored all PostgreSQL `admin_import_rounds` limits in `js/importParser.js` and `js/importPlan.js`: `Time Taken > 28,800s` (e.g. `59:23:00` at `DV31`) warns and sends `time_taken_seconds = null` without blocking the round; cell times `> 14,400s` become unreadable; `round_type > 40` and `note > 500` truncate with warnings; out-of-range round numbers (`1..100000`) or dates (`2020-01-01..today_ist()`) exclude only that round.
- Added `validatePayload(payload)` in `js/importPlan.js` and wired it as a mandatory pre-flight gate in `js/import.js` before any database RPC call, reporting `{ roundNumber, field, value, message }` and preventing orphan batches if any limit is broken.
- Updated `Marks TO BE CORRECTED` cross-check in `js/importParser.js` to always compare against `Total Attempt - Final Score` (`177` vs `178` on Block 2 Round 26) and sorted duplicate-date info lines chronologically (`25 Jul 2026` and `16 Aug 2026`).
- Upgraded database failure handling in `js/import.js` with exact DB error messages, an expandable `"Technical details"` panel (failing step, series, round numbers, and first 3 rounds' metadata with zero secrets), and a plain-language recovery explanation (`Open` batch with 0 rows can be undone, safe to re-run).
- Polished `/pages/import.html` and `css/style.css`: unified searchable student picker, left-aligned `"Needs Attention"` rows grouped by severity with `"Show info lines"` toggle and non-repeating cell refs, non-wrapping summary cards with thousands separators (`1,677`) and `Sep` month formatting, top nav spacing, and 24 passing `node:test` unit tests.

---

### Session: 2026-10-18 (Phase 4c-2a — Admin CSV Import Part 2A: Simulator per Block, Category Resolution & Existing Data Comparison)

#### 5-Line Session Summary
- Created the pure, zero-dependency Phase 4c-2a resolution and comparison module `js/importResolver.js` (leaving `js/importParser.js` untouched) to handle simulator series suggestions, 3-tier category resolution, and database comparison.
- Added per-block Simulator Series dropdowns on `/pages/import.html` (`js/import.js`) pre-selecting suggestions (`currency`/`missingfigures` → `Old simulator`, `approximation`/`hcfandlcm` → `New simulator`), displaying file label hints (`"NEW SIMULATOR"` at `H1`), round ranges, and date ranges, requiring explicit admin confirmation per block, and blocking duplicate series across blocks.
- Implemented per-block Category Resolution with strict matching-key priority (`category_aliases` → built-in aliases `calender`/`timeelapse` → exact match on `categories.name`), `category_series` membership & sort-order checks, absent series category reporting, and duplicate target category blocking.
- Built read-only existing data comparison against `student_rounds` and `results` identified by `(student, series, round_number)`, classifying rounds (`new`, `identical`, `adds_cells`, `conflict`, `db_only`) and cells (`new`, `identical`, `conflict`, `protected_conflict` for `verified`/`corrected_at` rows, `db_only`) with zero database writes and the Import button kept disabled.
- Added and passed `node:test` unit tests in `tests/importResolver.test.js` alongside `tests/importParser.test.js`, and updated `docs/DATA.md`, `docs/DECISIONS.md` (ADR-025), `docs/TESTING.md` (Test Case 34), and `docs/HANDOVER.md`.

---

### Session: 2026-10-18 (Phase 4c-0 — Per-Student Rounds, Simulator Series & `student_round_id` Migration)

#### 5-Line Session Summary
- Migrated all competition round workflows from the deprecated shared `rounds` table and `results.round_number` column to per-student `student_rounds` (`id`, `student_id`, `series_id`, `round_number`, `round_date`, `round_type`, `time_taken_seconds`), `round_series`, `category_series`, and `results.student_round_id`.
- Updated Student Round Scores (`/pages/round-scores.html`, `js/roundScores.js`) to list only the student's own rounds in the current series, start/reuse today's round via `start_round` RPC, edit `round_type` and `time_taken_seconds` (`mm:ss`, `h:mm:ss`, or seconds) on rounds from the last 7 days, order active categories by `category_series.sort_order`, and save results with `student_round_id`.
- Updated the Score Sheet on `/pages/student.html` and `/pages/student-detail.html` (`js/dashboardData.js`, `js/dashboardComponents.js`, `js/stats.js`) with a Simulator Series selector (defaulting to current series, hiding non-current series if the student has 0 rounds in it), series-specific `category_series.sort_order` rows, `time_taken_seconds` fallback to sum of category times, and 5-round pagination.
- Rewrote Admin Rounds (`/pages/rounds.html`, `js/rounds.js`) to filter by Student (required) and Series (defaults to current), propose `max + 1` per `(student, series)`, edit `round_date`/`round_type`/`time_taken_seconds`, and guard deletion when results exist.
- Updated Admin Categories (`js/categories.js`) so round categories display series badges (`Old simulator`, `New simulator`), reorder `category_series.sort_order` within the selected series, and automatically link new round categories to the current series at `max(sort_order) + 1`.

---

### Session: 2026-10-18 (Phase 4c-1 — Admin CSV Score Sheet Import Preview & Multi-Block Parser)

#### 5-Line Session Summary
- Built the pure, zero-dependency CSV and multi-block score sheet parser in `js/importParser.js` (no DOM, no `import.meta.env`) supporting quoted fields, escaped quotes, BOM, ragged rows, dynamic `Category`/`Round <N>` block detection, `colLabel`/`cellRef` coordinates, and built-in aliases (`calender`, `timeelapse`).
- Implemented automatic date format detection (`Auto`, `DD/MM`, `MM/DD` override, mixed-date error detection) and per-block chronological date checks against `today_ist()` (missing/unreadable/future blocked, `<2020` and out-of-order warnings, same-date info).
- Implemented category cell and summary row parsing (`Round Type`, `Time Taken` including `Without Time`, `Final Score`, `Total Attempt`, `Marks TO BE CORRECTED`), Surprise Task ratio-vs-note handling, stray cell detection (e.g. `O10`), and the 3 per-round cross-checks (`OK`, `MISMATCH`, `NOT PRESENT`, `INCOMPLETE`).
- Created the admin-only read-only preview page `/pages/import.html` (`js/import.js`), added `"Import"` to the `Setup ▾` dropdown across all 12 admin pages and `vite.config.ts`, enforced `.csv` / 2 MB limits and strict `textContent` rendering, and performed zero database writes.
- Created and passed the `node:test` unit suite (`tests/importParser.test.js`) covering the synthetic 2-block fixture and all edge cases, and updated `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (ADR-023), `docs/THREAT.md`, `docs/TESTING.md`, and `docs/HANDOVER.md`.

---

### Session: 2026-10-18 (Phase 4b — Universal Modal Audit & Fix, Basics Targets, Weekly Tests & Setup Navigation)

#### 5-Line Session Summary
- Diagnosed and resolved the `/pages/attendance.html` modal layout bug (`.modal-overlay`/`.modal-card` vs `.modal-backdrop`/`.modal-dialog` class mismatch) and audited all 14 modals across every page to use the shared `js/modal.js` component and CSS rules (centered, max-width 560px, light blur backdrop, Escape close, focus restore).
- Built Admin Basics Targets (`/pages/targets.html`, `js/targets.js`) managing `basics_thresholds` strictly for `section = 'basics'` categories with default and level-specific rules (`min_accuracy`, optional `max_time_seconds`, active toggle).
- Integrated `results_with_target` view across `/pages/basics.html`, `/pages/student.html`, `/pages/student-detail.html`, and `/pages/review.html` so target chips (`On target` / `Practice needed`) render directly from `meets_target` without calculating target status in JavaScript.
- Built Admin Weekly Tests (`/pages/weekly-tests.html`, `js/weeklyTests.js`) with test CRUD (`weekly_tests`), section-grouped category filter, batch student × category score entry grid (`weekly_test_scores`), and the Student/Admin Detail Weekly Tests card showing the last 3 tests and overall accuracy.
- Updated Admin navigation across all 10 admin pages (`Overview`, `Review`, `Students`, `Attendance`, `Weekly Tests`, and `Setup ▾` dropdown containing `Daily To-Do`, `Resources`, `Categories`, `Rounds`, `Targets`, plus mobile hamburger menu) and updated all 6 `/docs` files.

#### Phase 4b Modal Audit Ledger
| Page | Modal ID | Purpose | Changes Made |
| :--- | :--- | :--- | :--- |
| `/index.html` | `#guide-modal` | SQL & Setup Guide | Standardized markup and wired `guard.js` trigger to `openModal('guide-modal')` for Escape/focus handling. |
| `/pages/attendance.html` | `#session-modal` | Create / Edit Attendance Session | Fixed root cause: unified `.modal-overlay` + `.modal-card` with `.modal-backdrop` + `.modal-dialog`, stripped inline `display: none`, wired `openModal`/`closeModal`. |
| `/pages/attendance.html` | `#unmarked-warning-modal` | Unmarked Students Confirmation | Unified with shared modal classes, stripped inline `display: none`, added Escape/focus return via `js/modal.js`. |
| `/pages/review.html` | `#correct-modal` | Correct Student Entry | Unified with shared modal classes, stripped inline `display: none`, wired `openModal`/`closeModal`. |
| `/pages/review.html` | `#flag-modal` | Flag Entry for Student | Unified with shared modal classes, stripped inline `display: none`, wired `openModal`/`closeModal`. |
| `/pages/review.html` | `#unflag-modal` | Clear Flag Confirmation | Unified with shared modal classes, stripped inline `display: none`, wired `openModal`/`closeModal`. |
| `/pages/review.html` | `#bulk-verify-modal` | Bulk Verify Confirmation | Unified with shared modal classes, stripped inline `display: none`, wired `openModal`/`closeModal`. |
| `/pages/students.html` | `#create-student-modal` | Create Student Account | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/students.html` | `#reset-password-modal` | Reset Student Password | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/todos.html` | `#todo-modal` | Add / Edit Daily To-Do Task | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/resources.html` | `#resource-modal` | Add / Edit Learning Resource | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/categories.html` | `#add-category-modal` | Add Practice Category | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/rounds.html` | `#create-round-modal` | Create Practice Round | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/rounds.html` | `#edit-round-modal` | Edit Practice Round | Audited: uses `.modal-backdrop` + `.modal-dialog`, `data-modal-close`, and `js/modal.js` focus management. |
| `/pages/targets.html` | `#target-modal` | Add / Edit Basics Target Rule | Built using shared `.modal-backdrop` + `.modal-dialog` and `js/modal.js`. |
| `/pages/weekly-tests.html` | `#test-modal` | Create / Edit Weekly Test | Built using shared `.modal-backdrop` + `.modal-dialog` and `js/modal.js`. |

---

### Session: 2026-10-18 (Phase 4a — Admin Entry Review & Audit, Attendance Tracking, Student Notices & Verification Locks)

#### 5-Line Session Summary
- Built Admin Review view (`/pages/review.html`, `js/review.js`) with 50/page pagination, filters, status chips, audit drawer, bulk verify up to 200 rows, and strict PostgreSQL RPCs (`admin_set_verified`, `admin_set_flag`, `admin_correct_result`).
- Implemented Admin Attendance system (`/pages/attendance.html`, `js/attendance.js`) with session CRUD, active student grid, Present/Absent/Excused toggles, "Mark all present", unmarked warning confirmation, and atomic upserts.
- Enforced student-side locks and notices: verified entries show lock icon and are read-only; corrected rows show "Corrected by teacher" and are read-only; flagged entries show "Your teacher asked you to check this entry" with teacher note and remain editable.
- Added verified (`🔒`) and corrected (`✏️`) visual markers on the dashboard competition score table and integrated the authoritative Attendance card from `attendance_summary` across student and admin views.
- Synchronized admin navigation order across all 8 pages, confirmed zero new runtime dependencies, updated ADR-021 in `docs/DECISIONS.md`, expanded `docs/DATA.md`, `docs/THREAT.md`, and `docs/TESTING.md`.

---

### Session: 2026-10-18 (Fix: "Failed to execute 'json' on 'Response': Unexpected end of JSON input")

#### 5-Line Session Summary
- Diagnosed root cause: `proxyFetch` in `js/supabaseClient.js` attempted raw `.json()` parsing on proxy responses without checking for empty body or error status envelopes, returning an empty 200 Response to Supabase client when proxy errored.
- Implemented safe JSON response envelope unwrapping using `response.text()` with fallback error status codes and JSON error bodies.
- Handled empty upstream bodies on non-204 responses by supplying `'null'` for `application/json` content-types instead of empty strings, preventing SyntaxError in `@supabase/supabase-js`.
- Wrapped `Response.prototype.json` inside `smartFetch` via `makeSafeResponse` to gracefully return `null` on empty or unexpected EOF responses across both direct and proxy transport.
- Hardened `js/config.js` and `js/api.js` to safely inspect text before JSON parsing, eliminating unhandled JSON parse exceptions.

---

### Session: 2026-10-17 (Phase 3b-2 — Read-Only Student Detail, 7-Day & 4-Week Progress Charts, Score Table Pagination)

#### 5-Line Session Summary
- Architected shared dashboard modules (`js/dashboardData.js`, `js/dashboardComponents.js`) used identically by both `student.html` and `student-detail.html`, eliminating duplicated code.
- Created `/pages/student-detail.html?id=<student id>` with admin-only guard, read-only teacher banner, "Back to Overview" link, friendly "Student not found" card, and zero mutate/edit controls.
- Enforced strict session security: `/pages/student.html` never reads student ID from URL and strictly displays the authenticated student's own data.
- Built 5-round score sheet pagination with dynamic Older/Newer controls, label formatting ("Rounds 240-244"), sticky category column, and round-only category filtering.
- Implemented dual-range progress analytics with 7-day dual line chart and 4-week Monday–Sunday bar charts in Indian time (Asia/Kolkata), "This week vs last week" comparison line with directional arrows, and per-chart text summaries. Added ADR-020.

---

### Session: 2026-10-17 (Deterministic CI Lockfile Sync, Linux Binaries & Node 22 Engine Pin)

#### 5-Line Session Summary
- Verified `package.json` and `package-lock.json` sync: ran `rm -rf node_modules && npm ci` in a clean state, verifying exit code 0 and pristine dependency tree.
- Confirmed `package-lock.json` is not listed in `.gitignore` and verified repo tracking status.
- Added `"engines": { "node": "22.x" }` to `package.json` to lock Vercel build environment to Node 22 LTS matching Studio preview (`v22.23.3`).
- Audited `package-lock.json` to confirm all required Linux optional packages for Vite's native toolchain (`@esbuild/linux-x64`, `@rolldown/binding-linux-x64-gnu/musl`, `lightningcss-linux-x64-gnu/musl`, `@typescript/typescript-linux-x64`) are locked and resolved.
- Confirmed `npm run build` succeeds cleanly following clean `npm ci`. Added ADR-019 to `docs/DECISIONS.md`.

---

### Session: 2026-10-17 (Phase 3b-1 — Admin Overview Dashboard, Roster Move & Section Separation)

#### 5-Line Session Summary
- Transformed `/pages/admin.html` into the Admin Overview dashboard with 5 summary cards, "Needs Attention" alert box (inactive >= 3 days), and in-browser search/filter/sort with 25-row pagination.
- Migrated student roster (create, reset password, activate/deactivate) to dedicated `/pages/students.html` and updated `vite.config.ts` multi-page input list.
- Standardized admin navigation order across all 6 pages: `Overview`, `Students`, `Daily To-Do`, `Resources`, `Categories`, `Rounds`.
- Enforced strict section isolation: tasks and categories are partitioned under explicit section headers (`Rounds`, `Basics`, `Elements`, `Flash`) and never mixed in a flat list.
- Fixed empty-state table layouts across resources and todos with full-width `colspan` cells, wrapped student names with pending links to `/pages/student-detail.html?id=...`, and added static sample overview data in `js/demoDb.js`.

---

### Session: 2026-10-17 (Build-Time VITE_ Config Injection, Strict Host Matching & Clean Vercel Output)

#### 5-Line Session Summary
- Eliminated top-level await and runtime `/api/config` fetches in production; `js/config.js` reads public Supabase credentials at build time via `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- Gated Studio preview fallback to `sessionStorage` caching; strictly zero calls to `/api/config` in production.
- Configured hard Vercel build guard in `vite.config.ts`: `VERCEL=1 npm run build` fails immediately if `VITE_` variables are missing or placeholders.
- Replaced loose `.includes('run.app')` checks across `js/config.js` and `js/supabaseClient.js` with exact `hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.run.app')`.
- Streamlined `vercel.json` to minimal `{ "buildCommand": "npm run build", "installCommand": "npm ci", "outputDirectory": "dist" }`; confirmed 100% of internal links, redirects, and guards use explicit `.html` routes.

---

### Session: 2026-10-17 (Dependency Purge, Production Demo Lock & Secret Removal)

#### 5-Line Session Summary
- Purged all unused dependencies (`react`, `react-dom`, `lucide-react`, `motion`, `@google/genai`, `@tailwindcss/vite`, `@vitejs/plugin-react`, `tailwindcss`, `autoprefixer`), renamed package to `trendz-tracker`, and relocated preview tooling to `devDependencies`.
- Pinned `@supabase/supabase-js` to exact version `2.49.1` and updated `package-lock.json` cleanly with 0 peer conflicts.
- Constrained `unhandledrejection` in `js/supabaseClient.js` to purge tokens strictly on invalid/missing refresh token errors; network errors never clear sessions or call `preventDefault()`.
- Gated Demo Mode strictly to `localhost` and `run.app` hosts; unconfigured production hostnames immediately render a full-page "Configuration error - contact the administrator" screen with zero demo data, zero demo logins, and zero fake admin mutations.
- Purged all hardcoded Supabase project URLs and anon keys from code, docs, and tests, replacing them with `<your-project-ref>`.
- **Note on Roadmap**: Phase 3b is **NOT** yet in this repository.

---

### Session: 2026-10-17 (Hardened Supabase Proxy & Zero-Fallback Environment Discipline)

#### 5-Line Session Summary
- Centralized server configuration in `api/_configHelper.js` with zero hardcoded URLs or keys, throwing a clear 500 error if environment variables are missing or placeholders.
- Hardened `api/supabase-proxy.js`: exact `new URL().origin` matching, userinfo/credential rejection, path whitelist (`/rest/v1/`, `/auth/v1/`, `/storage/v1/`), method whitelist, header whitelist, real 403 on refusal, and 404 in production (`VERCEL_ENV === 'production'`).
- Enforced production architecture: `js/supabaseClient.js` strictly talks directly to Supabase on production and never uses the proxy; `server.ts` uses `res.sendFile(req.path, { root: distPath })`.
- Removed administrative local-state fallbacks in `js/api.js`; backend errors surface cleanly to administrators without pretending to succeed.
- Pinned `@supabase/supabase-js` to exact version `2.49.1` and committed `package-lock.json`. Clean build and lint passed with 0 errors.

---

### Session: 2026-10-17 (Phase 3 — Student Dashboard & Admin Daily To-Do & Resources)

#### 5-Line Session Summary
- Built Phase 3 Student Dashboard (`pages/student.html`, `js/student.js`) featuring Streak & Milestone card, Today's To-Do with deep links, Basics weekly roll-up, and topic-grouped Learning Resources.
- Constructed old-sheet competition score table with 5-round pagination, sticky category column, cell color feedback via `js/scoreColors.js`, and 4 summary rows.
- Created pure statistics engine in `js/stats.js` (no DOM code) for 30-day accuracy, 30-day speed, and category drilldowns; rendered via responsive inline SVG charts with tap-to-inspect tooltips.
- Added two full admin management views: Daily Practice To-Do (`pages/todos.html`, `js/todos.js`) with dynamic category filtering, and Learning Resources (`pages/resources.html`, `js/resources.js`) with HTTP/HTTPS validation.
- Isolated all static mock fallbacks in `js/demoDb.js` (gated strictly when Supabase keys are placeholders), added persistent demo banner, and verified build and lint pass with 0 errors.

---

### Session: 2026-10-17 (Bug Fix — Iframe Proxy Fetch & Uncaught Network TypeError Resolution)

#### 5-Line Session Summary
- Fixed `TypeError: Failed to fetch at fetch (_aistudio-iframe.js:136:14) at smartFetch`: eliminated raw direct-fetch fallback in iframe restricted environments.
- Updated `/api/supabase-proxy.js` to handle relative URLs, resolve upstream network errors with status 200 envelopes, and prevent unhandled proxy 502/403 exceptions.
- Hardened `proxyFetch` URL extraction to properly parse `URL` and `Request` objects, and return synthetic `Response` objects on gateway errors instead of throwing.
- Added automatic stale refresh token clearing in `proxyFetch` whenever Supabase returns HTTP 400 for token refresh requests.
- Verified compilation, linting, and PostgREST + Auth proxy flow with zero errors.

---

### Session: 2026-10-18 (Phase 4b — Modal Audit Fix, Basics Targets, Weekly Tests & Dashboard Fix)

#### 5-Line Session Summary
- Fixed `/pages/attendance.html` unstyled modal bug and standardized all 15 modals across all pages on the shared `.modal-overlay` / `.modal-dialog` component (`js/modal.js`).
- Built `/pages/targets.html` (`js/targets.js`) for managing default and per-level basics thresholds, and wired `results_with_target` target badges into student Basics, Review, and Dashboard views without calculating `meets_target` in JS.
- Built `/pages/weekly-tests.html` (`js/weeklyTests.js`) for creating weekly tests and entering official teacher scores per category with section-grouped dropdowns, keyboard Enter flow, and unsaved-changes guard.
- Added the "Weekly Tests" summary card (last 3 tests + overall accuracy) to `/pages/student.html` and `/pages/student-detail.html`, and fixed `attendanceRes` destructuring in `js/dashboardData.js`.
- Updated all 10 admin pages to the unified navigation bar (`Overview`, `Review`, `Students`, `Attendance`, `Weekly Tests`, and `Setup ▾` dropdown with mobile hamburger menu).

---

### Session: 2026-10-17 (Bug Fix — Basics Categories Loading & Header Sanitization)

#### 5-Line Session Summary
- Resolved `Error loading basics categories: TypeError: Failed to fetch` by hardening `proxyFetch` and `smartFetch` with mutual fallback.
- Sanitized proxy response headers by filtering out `set-cookie` and `set-cookie2`, preventing browser WHATWG Response constructor TypeErrors.
- Added graceful fallbacks in `loadBasicsCategories()`, `loadBasicsHistory()`, and `loadCategories()` to default `DemoDB` categories if Supabase network calls are interrupted.
- Reinforced `loadStudents()` in `admin.js` to catch invalid session states and redirect expired tokens to login automatically.
- Verified all endpoints, build, and lint pass with 0 errors.

#### Done
- **Header Sanitization** (`api/supabase-proxy.js`, `js/supabaseClient.js`):
  - Stripped `set-cookie` and `set-cookie2` from forwarded proxy headers, eliminating browser `Response` constructor rejections.
  - Wrapped `Response` instantiation in try-catch with fallback to a clean minimal Response if any header is rejected by strict browser sandboxes.
  - Added reciprocal fallback in `smartFetch`: if proxy fails it attempts direct fetch; if direct fetch fails it attempts proxy.
- **Resilient UI Loading** (`js/basics.js`, `js/roundScores.js`, `js/admin.js`):
  - Guaranteed `loadBasicsCategories()` and `loadCategories()` always display drill categories even during transient connectivity hiccups.
  - Provided retry actions and clean error states across all student and admin tables.
- **Verification**:
  - `npm run build` succeeds cleanly.
  - `tsc --noEmit` lints with 0 errors.
  - `/api/config` and `/api/supabase-proxy` tested and confirmed working.

---

### Session: 2026-10-17 (Bug Fix — Stale Token Self-Healing & WHATWG Proxy Null-Body Compliance)

#### 5-Line Session Summary
- Fixed `AuthApiError: Invalid Refresh Token: Refresh Token Not Found` by adding self-healing stale session clearing in `auth.js` and `supabaseClient.js`.
- Fixed `TypeError: Failed to fetch` by auto-enabling same-origin `/api/supabase-proxy` in iframe/sandboxed environments.
- Enforced WHATWG `Response` compliance by setting `body = null` on 204/205/304 status codes and stripping `content-encoding` headers.
- Protected `getCurrentProfile()` with comprehensive try/catch guards so dead tokens cleanly redirect to login instead of crashing.
- Verified live end-to-end authentication and database queries for both an admin and a student account.

#### Done
- **Self-Healing Auth Token Cleanup** (`js/supabaseClient.js`, `js/auth.js`):
  - Added `clearStaleSupabaseSession()` to purge invalid `sb-*-auth-token` entries whenever token verification or refresh fails.
  - Added global `unhandledrejection` listener that intercepts `AuthApiError: Invalid Refresh Token` and gracefully clears credentials.
  - Pre-clears old storage tokens in `loginWithStudentId` prior to authentication to prevent dirty token collision.
  - Hardened `getCurrentProfile()` to catch any session retrieval exceptions and redirect unauthenticated visits cleanly.
- **WHATWG Response & Proxy Decompression Compliance** (`/api/supabase-proxy.js`, `js/supabaseClient.js`):
  - Removed `content-encoding` and `content-length` from proxy forwarding headers to prevent browser decompression corruption on plain text responses.
  - Ensured null-body status codes (204, 205, 304) receive `body = null` in the `new Response()` constructor to prevent browser TypeErrors.
  - Enabled proxy by default for iframe preview environments (`window.self !== window.top`) and Cloud Run hosts.
- **Live Verification**:
  - Confirmed an admin account logs in and loads students list.
  - Confirmed a student account logs in and loads rounds/categories with zero errors.
  - Build and lint passes with 0 errors.

#### In progress
- None. System is fully operational and verified.

#### Broken or risky
- None known. Stale token crashes and browser fetch blocks are completely eliminated.

#### Next
- Proceed with Phase 3 when requested (daily to-dos, student streaks, progress charts).

#### Do not touch
- **Proxy target validation in `/api/supabase-proxy.js`**: Must always restrict target URLs to the institute's Supabase project to prevent open-proxy vulnerabilities.
- **`public.is_admin()` SQL function**: SECURITY DEFINER prevents infinite RLS recursion.
- **Database Date Authority**: Never pass `entry_date` on today's inserts or updates.

---

### Session: 2026-10-17 (Phase 2 — Daily Score Entry & Round Management Delivered)

#### 5-Line Session Summary
- Built Student Screen 1 for entering scores across all 24 competition categories with live color feedback and locked verified rows.
- Built Student Screen 2 for logging multiple daily basics speed drills (1d4r, 2d2r) with 7-day historical date grouping.
- Enforced database date authority: never computes dates in the browser, omitting `entry_date` on today's inserts and updates.
- Built Admin Rounds management with quick IST next-round proposal and score-protected deletion guards.
- Completely documented Phase 2 across all /docs files without adding any new external dependencies or frameworks.

#### Done
- **Student Screen 1: "Round scores"** (`/pages/round-scores.html`, `js/roundScores.js`):
  - Dropdown of competition rounds (newest first, formatted `"Round 244 - 3 Oct 2026"`).
  - All 24 active championship categories rendered in exact competition sort order.
  - Touch-friendly large inputs with `inputmode="numeric"`.
  - Hybrid time parser accepting `"2:07"` or `"127"` (seconds) and formatting as `mm:ss`.
  - Live accuracy feedback: `0 wrong` = Green, `1 to 10 wrong` = Orange, `>10 wrong` = Cyan, neutral for empty.
  - Always pairs color with explicit text labels (e.g. `"3 wrong"`).
  - Progress tracker: `"17 of 24 done"` dynamically calculated.
  - Surprise Task: note textarea plus optional numeric scoring.
  - Read-only locking for rows marked `verified = true` with padlock and note `"Verified by teacher"`.
  - Sequential `Enter` key focus advancement across grid inputs.
  - Non-upsert batch save: updates existing rows by ID and inserts new rows without sending `entry_date` (allowing database `DEFAULT today_ist()` to populate it).
  - Friendly toast display for any database trigger errors.
- **Student Screen 2: "Basics"** (`/pages/basics.html`, `js/basics.js`):
  - Category selector for speed drills (`1d4r`, `2d2r`).
  - Date preset: defaults to Today (omits `entry_date`), with option to pick up to 7 days back (sends `entry_date`).
  - Supports multiple drills per day for the same category.
  - Displays today's drill entries with accuracy badges, Edit and Delete controls (disabled if verified).
  - Last 7 days history grouped cleanly by date with drill counts.
  - Updates to existing drills never send `entry_date`, preserving original practice dates.
- **Student Home** (`/pages/student.html`):
  - Added two large, touch-friendly action cards: `"Enter Round Scores"` and `"Enter Basics"`.
- **Admin: "Rounds" Page** (`/pages/rounds.html`, `js/rounds.js`):
  - Table listing all rounds, formatted dates, types, and recorded score counts.
  - **⚡ Add Next Round** quick button proposing `max + 1` and today's date in Indian Standard Time (IST).
  - Custom round creation modal.
  - Edit modal for date and type (round number is immutable).
  - Deletion protection: rounds with recorded results cannot be deleted.
  - Added `"Rounds"` link to admin navigation bar across all admin views.
- **Shared Utilities**:
  - `js/scoreColors.js`: Single source of truth for error counts and status colors.
  - `js/timeUtils.js`: Parses seconds/`mm:ss` and coordinates Enter key navigation.
  - `css/variables.css`: Added `--color-score-perfect`, `--color-score-warning`, and `--color-score-alert`.
- **Demo Mode**:
  - Fully disabled when live Supabase credentials exist.
  - Displays prominent warning banner `"DEMO MODE - data is fake"` when in preview mode.
- **Docs Suite Updated**:
  - `DECISIONS.md`: Added ADR-007 through ADR-010.
  - `DATA.md`: Documented `DEFAULT today_ist()`, entry_date omission, and trigger protections.
  - `THREAT.md`: Recorded 7-day backdating triggers, inflated score mitigations via verified flags, and deactivated accounts.
  - `TESTING.md`: Added Test Cases 9 through 16 with exact reproduction steps.

#### In progress
- None. Phase 2 score entry and round management are fully functional, compiled, and verified.

#### Broken or risky
- **Database Trigger Dependency**: In live Supabase mode, the database must contain the `today_ist()` function and results trigger. If missing, Postgres defaults to standard `CURRENT_DATE`. The client handles any returned database error gracefully in a toast.

#### Next (Phase 3 Preview)
- Build daily to-do tasks and targeted homework assignments per level.
- Build student practice streak tracking and consistency metrics.
- Build personal progress charts and speed analytics over time.
- Build instructor round verification review console.

#### Do not touch
- **`public.is_admin()` SQL function**: SECURITY DEFINER prevents infinite RLS recursion.
- **Partial Unique Index on `results`**: Ensures 1 score per student per round per category.
- **Non-Upsert Round Save Strategy**: Never replace the ID-based update/insert diffing with PostgREST upsert.
- **Database Date Authority**: Never pass `entry_date` on today's inserts or updates.

---

### Session: 2026-10-17 (Live Supabase Credentials Connected & Secret Isolation Verified)

#### 5-Line Session Summary
- Successfully integrated live Supabase project credentials with automatic URL sanitization.
- Placed public URL and publishable key in `js/config.js`, while confining the service role key to `.env`.
- Hardened server-side admin helper `api/_supabaseAdmin.js` against malformed trailing paths.
- Verified live Supabase client initialization replacing Demo Mode fallback across all views.
- Verified application compilation, zero lint errors, and dev server operational on port 3000.

---

### Session: 2026-10-17 (Phase 1 Baseline & Governance Setup)

#### 5-Line Session Summary
- Delivered the complete Phase 1 foundation: Student ID auth mapping, role-guarded pages, and responsive UI shells.
- Designed and verified the Postgres schema with Row Level Security, indexing, seed data, and fixed policy initialization.
- Built Vercel serverless functions in `/api` to safely execute administrative user creation and password resets.
- Established the `/docs` governance and architecture suite prioritizing child data protection and strict row isolation.
- Maintained a zero-external-dependency frontend using vanilla HTML/CSS/JS and pinned Supabase CDN scripts.


---

## Phase 10d: Readable Score-Sheet Mirror (`MIRROR_SHEET_ID`) Setup & Handover

### 1. Creating & Sharing the Mirror Spreadsheet
1. In Google Drive / Google Sheets, create a **new blank Google Spreadsheet** (separate from `BACKUP_SHEET_ID`), e.g. named `Trendz Tracker — Score Sheet Mirror (Read-Only)`.
2. Copy the Spreadsheet ID from its URL:
   `https://docs.google.com/spreadsheets/d/<MIRROR_SHEET_ID>/edit`
3. Click **Share** in the top-right corner of Google Sheets and share the spreadsheet with the **exact same service account email** (`client_email` inside `GOOGLE_SERVICE_ACCOUNT_JSON`) with **Editor** permission.
4. Set the optional environment variable `MIRROR_SHEET_ID` in Vercel (and in `.env` for local server runs):
   ```env
   MIRROR_SHEET_ID=your_google_mirror_spreadsheet_id_here
   ```
   - If `MIRROR_SHEET_ID` is not set, the mirror feature is simply off and table backups continue normally with no error.

### 2. How the Score-Sheet Mirror Works
- **Incremental Fingerprint Sync**: After Phase A (12 snapshot tables) and Phase B (6 append tables) in `/api/backup.js`, if time remains in the 8-second budget and `MIRROR_SHEET_ID` is set, the server calls `mirror_fingerprints()` and compares against `public.mirror_state` using `staleStudents(fingerprints, stateRows)` (never-built students first, then oldest `last_built_at` first).
- **Single `batchUpdate` Per Student**: For each stale student, the server calls `mirror_student_data(student_id)`, builds the pure cell grid via `buildStudentTabModel(data)` (`api/_mirror.js`), and sends one `batchUpdate` (`writeMirrorTab` in `api/_google.js`) to create/rename/resize the tab, set frozen rows (`4`) and columns (`3`), clear old values/formats, write all cells (`stringValue` and `numberValue` only, never formulas) with background colours (`#00E000` green, `#FF9900` orange, `#00E5FF` cyan), and set column widths.
- **No Automatic Tab Deletion**: Tabs are never deleted automatically, even when a student is marked inactive.
- **Emergency Outage Plan**: See [`/docs/OUTAGE-PLAN.md`](./OUTAGE-PLAN.md) and the collapsed *"If the website is down"* guide on `/pages/backup.html`.
