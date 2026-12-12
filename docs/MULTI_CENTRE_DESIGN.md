# Multi-centre role hierarchy: design (Phase 1, for approval)

Status: **draft, nothing built yet.** Audit done against live Supabase `kgzivhavpsvitwrscrrj` and `main` @ e91e252 on 2026-11-27.

---

## 1. What exists today (audit)

**People (live):** 1 admin (you), 1 teacher, 25 students. No other roles.

**Roles:** `profiles.role` is free text: `admin | teacher | student`. A trigger (`profiles_guard`) stops anyone changing `role` from the site, so today roles change only by SQL or service-role API.

**Helpers:** `is_admin()` (role = admin and active), `is_teacher(uid)`, `has_teacher_permission(uid, perm)` (11 permission columns in `teacher_permissions`), `is_teacher_assigned_to_student`, `xp_can_view(student)`.

**RLS:** on for all 74 public tables.
- About 100 policies use `is_admin()`. Admin means "sees and edits everything".
- About 20 policies skip `is_admin()` and test `profiles.role = 'admin'` inline. These are on homework, live classes, `teacher_permissions`, `teacher_student_assignments`, `student_messages`, `score_correction_requests`, `attendance_audit` and `teacher_audit_log`. All of them have to be rewritten too.
- 13 tables have RLS on but no policies, so only the service role can reach them: duels, jmcwc_*, xp_seasons, league_weeks and others.
- Teachers are already scoped by `teacher_student_assignments`. That model works and is kept.

**SQL functions:** 181 references to `is_admin()` or `role = 'admin'` across 28 migrations. There are about 60 SECURITY DEFINER RPCs (admin_*, leaderboard, duel_options, class_vs_class, league_board, star_of_month, daily_challenge_board, reward_*). Many read *all* students with `WHERE role = 'student'` and no scope.

**API (service role, bypasses RLS):** `backup.js`, `create-student.js`, `manage-teacher.js`/`_teacherAdmin.js`, `reset-password.js`, `weekly-report.js`, `_liveClass.js`, `_lectures.js`, `_jmcwcServer.js`, `drill.js`, `memoriad.js` and `weekly-test.js`. They authorise with `verifyAdminCaller` (role === 'admin') or `verifyStudentCaller`, then act on *any* id sent in the body.

**Client:** `requireAuth([...roles])` appears about 50 times. `navConfig.getRoleNavItems(role)` and `appRail.ROLE_LAYOUTS[role]` are keyed by role. 48 JS files compare against `'admin'`.

### ⚠ Security problems found today (before any multi-centre work)

1. **Public data leak.**
   - `weekly_report_data()`, `mirror_student_data(uuid)`, `milestones_recent()`, `practice_stats_for()` and `points_for()` are SECURITY DEFINER, have **no caller check**, and can be **executed by `anon`**.
   - Anyone holding the public anon key (it ships in the site's JS) can call `/rest/v1/rpc/weekly_report_data` and get every student's name, student code, level, accuracy, streak and points.
   - `mirror_student_data` returns one student's full round history.
   - Only the service-role API needs these functions.
   - **Fix:** revoke execute from `anon` and `authenticated` on these, and grant to `service_role` only. I recommend doing this right away as its own tiny hotfix, before Phase 2.
2. **Broad anon execute.** Most `admin_*` RPCs are executable by `anon`. They do check `is_admin()` inside, so nothing leaks today. Still, as hygiene, revoke `anon` execute on every RPC that needs a login.
3. **Caller-supplied actor ids.** `admin_create_teacher_entry`, `admin_update_teacher_permissions` and similar take `p_actor_id` as a parameter. The audit log should use `auth.uid()` (or the API-verified caller), never a caller-supplied id.
4. **Avatars are readable by any signed-in user** (`avatars_select_signed_in`). That is fine within one centre, but it should be scoped once there are several centres (see §6).

---

## 2. Target hierarchy

| Rank | Role (`profiles.role`) | Scope | Can create / manage |
|---|---|---|---|
| 100 | `owner` | everything | owners*, directors, centres, everything below |
| 80 | `director` | everything (all centres) | centres, centre heads, vice heads, teachers, students; visibility grants |
| 60 | `centre_head` | one centre | vice heads (see Q2), teachers, students of *their* centre; teacher permissions |
| 50 | `vice_centre_head` | one centre | teachers and students of their centre (limits in §4) |
| 30 | `teacher` | assigned students in their centre | what `teacher_permissions` allows (unchanged) |
| 10 | `student` | self; leaderboards of own centre | nothing |

*Adding an owner needs an existing owner, and the database always keeps at least one active owner.

**The core rule (enforced in the database):** an actor can create, edit, deactivate or change the role of a person only if:
- the actor's rank is **strictly higher** than both the person's current rank and their new rank; and
- the person is inside the actor's scope (a centre head only within their own centre).

So nobody can grant a role at or above their own. Directors can never touch owners or other directors. A head can't promote anyone to head.

**Directors have the same powers as the owner, except** managing directors and owners. That covers centres, heads, visibility, all students, full backup and settings.

---

## 3. Data model

```sql
-- New
centres (
  id uuid pk, name text unique, code text unique,      -- code e.g. 'MUM1', also usable as student-code prefix
  kind text check (kind in ('centre','school')),
  status text check (status in ('active','suspended','archived')) default 'active',
  city text, address text, phone text,                  -- optional
  branding jsonb default '{}',                          -- logo path, accent colour (optional, later)
  settings jsonb default '{}',                          -- per-centre toggles: global leaderboard opt-in, duels, store, etc.
  created_by uuid, created_at, archived_at, archived_by
)

centre_staff (                     -- who runs which centre (heads, vice heads); history kept
  centre_id uuid fk, profile_id uuid fk, role text check (role in ('centre_head','vice_centre_head')),
  assigned_by uuid, assigned_at, ended_at, primary key (centre_id, profile_id, assigned_at)
)

centre_visibility (                -- cross-centre exposure, set by owner/director only
  id, source_centre_id uuid,       -- whose students are exposed
  viewer_centre_id uuid null,      -- null = every centre
  mode text check (mode in ('students','top_n','all')),
  student_ids uuid[] null,         -- for mode 'students'
  top_n int null,                  -- for mode 'top_n' (e.g. top 10 by XP on the network board)
  fields text check (fields in ('leaderboard','profile_card')) default 'leaderboard',
  created_by, created_at, expires_at null
)

role_audit (                       -- append-only: no UPDATE/DELETE policy, written only by trigger/RPC
  id bigserial, at timestamptz, actor_id uuid, actor_role text,
  target_id uuid, action text,     -- 'role_change','centre_assign','permission_change','deactivate','transfer',...
  before jsonb, after jsonb, centre_id uuid, ip text null
)

-- Changed
profiles.centre_id uuid fk centres null   -- required for head/vice/teacher/student; null for owner/director
profiles.role  check (role in ('owner','director','centre_head','vice_centre_head','teacher','student'))
```

**Content tables get `centre_id uuid null`.** `NULL` means network-wide, authored by an owner or director and shown to every centre. Otherwise the row belongs to that centre. The tables:
- announcements, daily_tasks, resources, weekly_tests
- homework_assignments, live_classes, attendance_sessions
- reward_items (store), lectures/lecture_categories (Q4)
- competition_settings (per centre via `centres.settings`)

**Student-owned rows (results, XP, badges, duels and so on) do *not* get a `centre_id` column.** Their scope comes from the student's `profiles.centre_id`. That way a transfer moves all of a student's history in one update, and nothing can drift out of sync.

### Helper functions (all SECURITY DEFINER, STABLE, `search_path` pinned)

```
my_role() / my_rank() / my_centre()
is_network_admin()          -- owner or director
is_centre_admin(c uuid)     -- network admin, OR head/vice of centre c
is_admin()                  -- KEPT for compatibility = owner|director|centre_head|vice_centre_head
can_manage_student(s uuid)  -- network admin, or centre admin of s's centre
can_view_student(s uuid)    -- can_manage_student OR teacher-assigned (existing rules)
can_see_on_network(s uuid)  -- s is exposed to my centre by centre_visibility (leaderboard fields only)
```

**Rollout trick that keeps the site working at every step:**
- Every policy that reads `is_admin()` on a student-keyed table becomes `can_manage_student(student_id)`.
- Every content policy becomes `is_centre_admin(centre_id)`, with `NULL` meaning network-wide.
- While there is only one centre and everybody is in it, these return exactly what `is_admin()` returns today. Production behaves the same until a second centre is created.

---

## 4. Centre head vs vice centre head

Recommended default:

| Power | Head | Vice |
|---|---|---|
| See and edit all students in the centre, scores, review, attendance, homework, tests, live classes, announcements | ✅ | ✅ |
| Create students and teachers; set teacher permissions and assignments | ✅ | ✅ |
| Reset student and teacher passwords | ✅ | ✅ |
| Appoint or remove vice heads | ✅ | ❌ |
| Deactivate, soft-delete or restore people | ✅ | ❌ (can deactivate only) |
| Centre settings (store items, leaderboard options, branding) | ✅ | ❌ |
| Export centre backup | ✅ | ❌ |
| Request a student transfer to another centre | ✅ | ❌ |

These could later become switches the head controls (like teacher permissions), but a fixed split is simpler and safer to start with.

---

## 5. What gets scoped by centre

| Feature | Rule |
|---|---|
| Students list, student detail, reports, monthly report | own centre. Owner and director see all, with a **Centre** column and filter |
| Leaderboards (points, streak, XP, todo, weekly test), podium, star of month, class-vs-class, daily challenge board, leagues | **own centre only** |
| Network leaderboard (optional) | only students exposed through `centre_visibility`, showing display name, centre, avatar, level and value. No codes or history |
| Duels | opponents from own centre only (plus exposed students, if you want cross-centre duels, Q5) |
| Store | network items (`centre_id` null) plus the centre's own items; the head approves their centre's redemptions |
| Live classes | per centre. Directors can create network-wide classes. The Webinar.gg host account is shared, so the existing one-class-at-a-time lock stays global |
| Announcements, tasks, resources, weekly tests, homework | the author's centre; network admins can pick "all centres" or specific centres; recipients must be inside the author's scope |
| Practice catalogue (rounds, categories, series, JMCWC papers, Memoriad, lectures) | **shared network-wide**, edited by owner and director only. Heads can't edit, so one centre can't break another |
| Student Access (level defaults) | network defaults set by owner and director; per-student overrides by that centre's staff |
| Attendance | per centre |
| Weekly email report | one per centre to its head(s), plus a network summary to owner and director |
| Backup | full backup: owner and director. Centre backup: the head gets an Excel of their centre's students and data only |
| Import | centre admins, only into students of their centre |
| XP, badges, seasons | computed the same everywhere. Rankings are centre-scoped |

---

## 6. Security and product suggestions

1. **RLS in the database, not only the UI.** Every rule above lives in policies and RPCs. The UI hides things only for convenience.
2. **No escalation.** A single RPC `set_person_role(target, new_role, centre)` enforces the rank rule in §2. `profiles_guard` keeps blocking direct role and centre edits. All changes go through that RPC or through a service-role API that calls the same check.
3. **Owner protection.**
   - A trigger refuses any change that would leave zero active owners.
   - Directors can't see owner accounts' edit controls, and the RPC refuses them anyway.
   - **Make a second owner account** (for example one for Parth, or a sealed "break-glass" owner whose password is stored offline). The last-resort recovery path stays SQL in the Supabase dashboard.
4. **Audit log** (`role_audit`). Every role, centre, permission, deactivation, transfer and visibility change is written by trigger, so it can't be skipped. It is append-only, and owner and director can read it in the panel.
5. **Student transfer between centres.** Only network admins can transfer. A head can *request* one, which a director approves. The transfer:
   - moves `profiles.centre_id`;
   - ends that student's teacher assignments;
   - keeps all history, which follows the student;
   - is logged.
6. **Deactivate a centre without deleting data.** `status = suspended` blocks logins for everyone in that centre (checked in `requireAuth` *and* in `is_*` helpers, so RLS also stops them). `archived` hides it from lists. Nothing is deleted. Hard delete is not offered.
7. **Service-role API routes re-check scope.**
   - Replace `verifyAdminCaller` with `verifyStaffCaller(req, { minRole, studentId?, centreId? })`. It loads the caller and checks rank and centre before using the admin client.
   - On create-student and create-teacher, the centre is taken from the caller's profile. Only owner and director may pass a `centre_id`.
   - Tests cover each route.
8. **Backups.** Full backup is for owner and director (it holds answer keys and everyone's data). Each centre backup is filtered by centre and logged.
9. **"View as centre" for directors.** A centre switcher that *filters* the director's own view. No token swapping or real impersonation, so everything they do is still recorded as them. A banner shows "Viewing: <Centre>".
10. **Sessions.**
    - After a role or centre change, or a deactivation, the person's cached profile is invalidated and their sessions are revoked through the admin API, so old tabs stop working.
    - Staff passwords are reset only by someone of higher rank.
    - Optional later: 2FA (TOTP) for owner and director.
11. **Rate limits on account creation.**
    - Per actor: for example 100 students per hour and 20 staff per day, in a small `api_rate_limits` table.
    - Bulk import counts too.
    - Owners are exempt.
12. **Student PII across centres.** Other centres only ever see display name, centre name, avatar, level and the leaderboard value. Never student code (it's the login name), full history or messages. Avatars become readable only within the student's centre, plus exposed students.
13. **Student codes are logins, so they must stay globally unique.** Suggestion: new students get a centre prefix (`MUM1-023`). Existing codes stay unchanged.
14. **Per-centre extras (optional, later):**
    - branding (logo and colour on that centre's pages);
    - per-centre reports comparing centres (owner and director dashboard);
    - fees and payment tracking (a separate feature, only if you want it);
    - centre capacity limits (max students per centre).
15. **Owner and director dashboard.**
    - Cards for each centre: students, active this week, average accuracy, XP, head name and status.
    - A cross-centre comparison chart.
    - An all-students table with a Centre column, centre filter and search.
    - Pages for staff management, visibility grants and the audit log.

---

## 7. Migration of existing data

1. Back up first: full Excel backup (#82 tool) and a `pg_dump`-style SQL snapshot of `profiles`, `teacher_*` and the content tables.
2. Create the default centre (name is your choice; see Q1) and set `centre_id` on all 25 students and the 1 teacher.
3. Your admin account becomes `owner`. There are no other admins today.
4. Existing content rows get `centre_id = default centre`. They stay visible to the same people as today.
5. `is_admin()` keeps returning true for the new staff roles, so old code keeps working during the rollout.
6. Then rewrite the 181 references, in step 5, table by table, with tests.
7. Every migration ships with a rollback file (`supabase/rollbacks/`). Nothing is dropped; the old `admin` value is mapped and only then disallowed.

---

## 8. Build plan (Phase 2: each step is its own migration and PR, and the site keeps working)

0. **Hotfix:** revoke the anon/public execute grants in §1. Tiny migration, release separately.
1. **Schema and helpers:** `centres`, `centre_staff`, `centre_visibility`, `role_audit`, `profiles.centre_id`, the role check, helper functions, the escalation-proof `set_person_role`, and the owner-protection trigger. No behaviour change.
2. **Data migration:** default centre, backfill, you become owner, add `centre_id` to content tables. Client maps `owner|director|centre_head|vice_centre_head` to the existing admin panel for now.
3. **Owner/Director panel:**
   - Network dashboard, centres (create, suspend, archive), directors (owner only).
   - Heads and vice heads, the all-students view with centre, visibility grants, audit log.
   - Centre switcher, and `verifyStaffCaller` in the API.
4. **Centre head panel:** today's admin pages scoped to one centre (students, teachers and permissions, vice heads), plus centre backup and centre settings.
5. **Scope features:** rewrite the RLS policies and RPCs (leaderboard family, duels, store, live classes, content, reports, weekly email). Add the network leaderboard.

**Tests** (`node --test` with pglite, which is already a dev dependency):
- an RLS matrix with every role against every table, including "head of centre A can't read centre B students, results or XP";
- escalation attempts: a head makes someone a head, a director touches an owner, a teacher changes their own role, the last owner removes themself, and a director passes another centre's id to the API;
- leaderboard and duel scoping.

Also: `npm run build`, and a browser check of every panel with demo accounts.

---

## 9. Decisions needed from you

- **Q1.** What is the default centre's name and code? All current students and the teacher go there.
- **Q2.** Who appoints vice heads: only directors, or directors *and* the centre head?
- **Q3.** Should the head and vice split be as in §4?
- **Q4.** Practice content (rounds, papers, lectures): shared network-wide and edited only by owner and director (recommended)? Or can centres add their own?
- **Q5.** Should cross-centre visibility be a network leaderboard only (recommended), or should it also allow cross-centre duels?
- **Q6.** Should I do the §1 anon-leak hotfix now, before the rest?
- **Q7.** Should a second owner account be created for recovery, and for whom?

## 10. Decisions (agreed 2026-11-27)

- **Q1.** Every current student and the teacher go into **Baran Centre**, code **BRN**, the default centre (step 2).
- **Q2.** Vice heads can be appointed by owners, directors **and the centre's own head**. A vice head cannot appoint another vice head.
- **Q3.** The head and vice split is as in §4.
- **Q4.** Practice content is shared across the network and edited only by owners and directors.
- **Q5.** There is **no network leaderboard**: every leaderboard covers one centre. The only cross-centre feature is **duels**. Owners and directors choose in `centre_visibility` which students (all of them, a chosen list, or the top N) other centres can duel. This ties into the real-time duels work.
- **Q6.** The hotfix is done: migration 29, PRs #104 and #105, live.
- **Q7.** There will be a second owner account, for the owner's father. It is created from the owner panel (step 3), and the owner sets the name and password there. Claude never handles the password.

### Step 1 implementation notes (migration 30)

- Role and centre changes go only through `set_person_role()`. It leaves a one-time row in `role_change_tickets`, a private table the site cannot read or write, which the profiles guard checks and uses up. A session setting was rejected for this, because any SQL caller can set one.
- The "no editing someone at or above your rank" check in the guard applies to staff only (rank 30 and up). Students already edit only their own row through RLS, and definer functions acting for a student (duels, XP) must still be able to update other students.
- `is_admin()` now means owner, director or legacy admin. It stays executable by anon because `TO public` policies call it, and it returns false for anon.
- Rollback is only safe before step 2. Run step 2's rollback first.

### Step 2 implementation notes (migration 32)

- Baran Centre (BRN) is the default centre. Every student and teacher is in it; owners and directors have no centre. A trigger puts new students and teachers with no centre into the default centre, and the constraint `profiles_centre_matches_role` keeps "network roles have no centre, everyone else has one" true.
- The 12 policies and 7 functions that tested `role = 'admin'` inline now accept owner, director or admin. The migration rewrites them from their live definitions and stops with an error if any `'admin'` check is left in a form it does not recognise.
- The admin account becomes `owner`.
- On the site and in the API, owners and directors get the *effective* role `admin` (`js/roles.js`, `normalizeProfileRole`), so the existing admin pages and checks keep working until the owner panel (step 3). The real role is kept in `network_role`. A stored `network_role` can only refine an effective `admin`; it never widens a role.
- Release order: ship the site and API first (they work before and after the migration), then back up and apply migration 32. (Migration 31 is the live duels work.)
- Rollback: `supabase/rollbacks/32_multi_centre_data_rollback.sql`. It refuses while any director, head or second owner exists.

### Step 3 implementation notes (migration 33, owner/director panel)

- New page `pages/network.html` (`js/network.js`, logic in `js/networkModel.js`), linked as **Network** in the admin rail for owners, directors and the legacy admin only. Teachers and centre heads are sent away from it.
- What it does: a dashboard per centre; add, edit, suspend, archive and restore centres; add staff accounts (owner, director, centre head, vice head); change anyone's role or centre through `set_person_role()`; activate or deactivate people; an all-people table with each person's centre and filters; duel openings (`centre_visibility`); and the recent audit log. A centre switcher on the page narrows the view to one centre or to network staff and is remembered in the browser.
- Staff accounts are created by `/api/manage-teacher` with `action: 'create_staff'`. The caller is checked with the new `verifyStaffCaller(req, { minRole })`. The Auth user is made with the service key, but the role is given with `set_person_role()` through the **caller's own session**, so the database applies the same rank and centre rules. If that fails, the new login is deleted. The password is typed by the owner or director and is never logged or returned.
- Migration 33 adds `centres_guard`:
  - The default centre (BRN) stays active and default, because new students land in it.
  - No new centre can be the default.
  - A centre can't be archived while it still has people or an open head post.
  - The database fills in `created_by`, `archived_at` and `archived_by`.
- Not yet: suspending a centre only stops new people being added to it; signing in from a suspended centre is blocked in step 5. Duel openings are saved now and take effect with cross-centre duels in step 5. The other admin pages still show every centre until step 5.
- Rollback: `supabase/rollbacks/33_centres_guard_rollback.sql` (drops the trigger and function, no data change).

### Step 4 implementation notes (migration 36, centre head panel)

- New page `pages/centre.html` (`js/centre.js`, logic in `js/centreModel.js`). Centre heads and vice heads are sent there when they sign in, or open any page they can't use. Owners and directors open it from the Network page (**Open centre panel** on a centre card, or **Open** in the centres table). For them it shows which centre they are viewing.
- The page reads and changes data only through the `centre_*` SECURITY DEFINER functions in migration 36. They check the caller's centre and rank in the database. No existing policy or function is changed, so the admin pages behave as before; scoping the existing pages by centre is step 5.
- Head and vice head split (§4):
  - **Heads and vice heads** can:
    - add students and teachers;
    - edit names and levels;
    - reset passwords;
    - activate and deactivate accounts;
    - set a teacher's students and permissions.
  - **Heads only** can:
    - delete and restore accounts (the records are kept);
    - appoint and remove vice heads (through `set_person_role()`);
    - edit centre settings (name, city, address, phone, email, notes; not the code, type, status or default flag);
    - download the centre backup.
- Centre backup (`centre_backup()`) contains the centre's profiles, teacher permissions and assignments, and each student table, capped at 50,000 rows per table. It is downloaded as an .xlsx file. Shared content (rounds, tests) is not included. Every export is written to `role_audit` as `centre_backup`.
- The service-role API routes check the centre again in `api/_centreScope.js`. This covers `/api/create-student`, `/api/reset-password` and `/api/manage-teacher`: create, assignments, permissions, active and reset.
  - A head's or vice head's `centre_id` always comes from their own profile. If they send another centre, the request is refused.
  - A suspended centre's staff can't add people.
  - Nobody can reset the password of someone at or above their own rank, so directors can't reset owners.
- A suspended or archived centre's heads are refused by every `centre_*` function, because `my_role()` returns null for them.
- Not yet:
  - **Transfer requests:** heads can't move students between centres; owners and directors still do it from the Network page.
  - **Audit noise:** when a person is created in a non-default centre, the audit also logs a "transfer" from BRN, because the default-centre trigger runs first.
- Rollback: `supabase/rollbacks/36_centre_head_panel_rollback.sql` (drops the functions, no data change).

### Step 5 plan (scope features)

Step 5 is split into smaller parts. Each part has its own migration and PR, so the site keeps working after each one. Production has one centre today, so none of them changes what anyone sees until a second centre gets students.

- **5a, migration 37:** leaderboards and async duels inside one centre (below).
- **5b:** leagues and star of the month per centre. League groups and the week and month awards are worked out per centre, so a group never mixes two centres.
- **5c:** cross-centre live duels. The open queue and live invites pair you with your own centre, plus the students that `centre_visibility` opens to it. Done in migration 43 (below).
- **5d:** content and staff tools per centre:
  - announcements, tasks, resources, weekly tests, homework, live classes and the store, where "everyone" means the author's centre;
  - level access applied by a teacher (`teacher_bulk_apply_level_access`) reaches only their centre;
  - the admin overview and the student lists show a Centre column for owners and directors.
- **5e:** the weekly email goes to each centre's heads, and signing in from a suspended centre is blocked (`requireAuth` and the `is_*` helpers).

### Step 5a implementation notes (migration 37, centre-scoped leaderboards)

- Six functions now filter students by `p.centre_id = my_centre()`, unless the caller is an owner or director:
  - `leaderboard()` (points, streak, practice days, improved, to-do, XP);
  - `todo_task_leaderboard()`;
  - `weekly_test_leaderboard()`;
  - `class_vs_class()`;
  - `daily_challenge_board()`;
  - `duel_options()`.
- Each one is the production definition from 2026-11-28 with only the filter lines added. A test checks that the migration adds nothing else.
- Students, teachers and centre heads see only their own centre, whatever level, scope or limit they ask for. Owners and directors still see every centre, with student ids.
- The "global" scope is now labelled **All levels (your centre)**. There is no network leaderboard (Q5), except that since migration 61 Master and Grandmaster students of every centre appear on every centre's `leaderboard()` boards (ADR-036).
- Async duels: `duel_options()` lists classmates of your own centre only. `/api/drill` `duel_create` refuses an opponent from another centre, even when the id is sent directly.
- Grants are unchanged (`CREATE OR REPLACE` keeps them).
- Rollback: `supabase/rollbacks/37_centre_scoped_leaderboards_rollback.sql`. It puts back the pre-37 definitions; no data change.

### Step 5b implementation notes (migration 40, leagues and awards per centre)

- Migration number 40: 38 and 39 were taken by weekly test practice (PR #129) and student preferences (PR #132).
- `league_members()` draws groups per (tier, centre, level) and returns `centre_id`. Its return type changed, so it is dropped and created again with the same grants (service_role only).
- `league_settle_week()` ranks each group inside its centre. `league_board()`: students see their own group; teachers, centre heads and vice heads see the groups of their centre; owners and directors see every centre, and the group label starts with the centre code (e.g. "KTA Level 1 Group 1"). Tier counts cover the caller's centre.
- `xp_awards.centre_id` (new, nullable) records the winner's centre; existing rows are filled from the winner's current centre. `xp_settle_period()` picks one winner per centre and level. `star_of_month()` shows only your own centre's winners (owners and directors see all).
- Centre heads and vice heads can now pick a level in `star_of_month()` and see the league as staff, like teachers.
- Past league weeks and awards are not re-settled. No data is deleted.
- Rollback: `supabase/rollbacks/40_centre_leagues_awards_rollback.sql`. It restores the pre-40 functions and keeps the new column and its values.
- Not covered yet: season ranks (`xp_settle_seasons` level_rank) and the `challenge_win` badge still compare a level across the network.

### Step 5c implementation notes (migration 43, cross-centre live duels)

- Migration number 43: 41 and 42 were taken by social friends (PR #136) and fair-play guardrails (PR #134).

- Two students of different centres can duel live only when **both** centres are opened to each other in `centre_visibility` (purpose 'duels', written by owners and directors only). A grant one way is not enough. Students of the same centre duel exactly as before.
- `live_duel_visible_to(student, viewer_centre)`: for another centre the student must be active, shown on leaderboards, in an active centre, and covered by an unexpired grant (viewer centre or every centre) with mode 'all', 'students' (listed), or 'top_n' (in the source centre's top N by total XP). The viewer centre must be active too.
- `live_duel_pairable(a, b)` and `live_duel_pairable_ids(me, ids)` (service_role only) apply that both ways.
- Gated: the lobby (`live_duel_online_players`), live invites and rematches (`/api/drill` `live_invite`, `live_rematch`), quick match (the API filters the queue first; `live_duel_claim_pair` refuses as well), and accepting an invite (`live_duel_respond` expires it if the grant was removed after it was sent). If the check fails, the API falls back to the student's own centre.
- Before 43 the lobby listed online students of every centre at your level; that is closed now.
- Unchanged: async duels and ghost runs stay inside a centre; the duel board (`live_duel_board`) and `my_live_duels` mates stay per centre.
- Rollback: `supabase/rollbacks/43_cross_centre_live_duels_rollback.sql` (restores the pre-43 functions and drops the helpers; no data changes).

### Step 5d implementation notes (migration 48, content and staff tools per centre)

- Migration number 48: 44 was taken by the avatar store, and 45 to 47 by ghost race, battle royale and tournaments (merged first).
- `centre_id` added to announcements, daily_tasks, resources, weekly_tests, homework_assignments and live_classes. Every existing row is backfilled to the default centre (BAR), so today's content keeps reaching the same people. `reward_items.centre_id` is nullable: NULL means "every centre", so the store is unchanged until a centre gets items of its own.
- `content_centre_stamp` trigger (BEFORE INSERT OR UPDATE): a signed-in teacher, centre head or vice head always writes into their own centre and cannot move a row to another centre (a forged `centre_id` is overwritten). Owners and directors may set any centre or NULL (all centres). Server code (service role) without a centre takes the author's centre. Homework for one student and live classes for listed students must target students of the row's centre.
- `content_student_centre` trigger: recipients, weekly-test attempts and practice runs, and store redemptions must belong to the content's centre. Homework completions from another centre are skipped quietly instead of failing a bulk job.
- Read policies (announcements, daily tasks, resources, weekly tests, live classes, store items) add `content_centre_visible(centre_id)`; admins and network roles still see everything. A teacher who is the host or an invited teacher of a live class still sees it.
- Functions scoped: `my_weekly_tests`, `get_eligible_live_classes_for_student`, `is_student_homework_recipient`, `reward_shop`, `reward_request`, `weekly_test_practice_block_reason` (now the test's own centre, not its creator's) and `teacher_bulk_apply_level_access` (teachers reach only students of their own centre).
- APIs: `/api/daily-task` refuses a task from another centre (403); live classes check the student's centre before join.
- Admin overview and student roster show a Centre column to owners and directors only.
- Production dry run (2026-11-28, rolled back): all 21 active non-network people see exactly the same rows and function results after the migration; all content backfilled to BAR; rollback restores every policy and the 7 function bodies byte for byte.
- Rollback: `supabase/rollbacks/48_centre_content_rollback.sql` (restores the policies and pre-48 functions, drops the triggers and helpers; keeps the new columns and their data).

### Step 5e implementation notes (migration 51, centre weekly reports and suspended centres)

- Weekly report per centre. The Sunday cron still sends the network report to the owner address set in Vercel. After it, each active centre whose heads or vice heads saved an inbox gets its own report (`weekly_report_data_for_centre`): only that centre's students, attendance, milestones and test scores, and no backup attachment.
- Where the address comes from. Heads and vice heads set "My weekly report email" on the centre page (`set_my_report_email`). Sign-in addresses (`@trendz.local`) are refused, and leaving it empty stops the email. Addresses live in `staff_report_emails`, which only the server can read. Nobody gets a centre email until they save an address.
- One send per centre per week. `report_log.centre_id` is new, and the cron uniqueness index now covers `(week_start, centre)`, so a retry never sends a centre twice. One centre failing does not stop the others.
- Suspended or archived centres. Staff of such a centre are blocked in the database (`my_role` already, and now `is_teacher`), by the API (`verifyStaffCaller` and `verifyStudentCaller` return 403), and at sign-in. Students are blocked at sign-in and by the API, but not by table RLS, which checks `auth.uid()` directly. Owners, directors and admins are never blocked.
- Verified in a production dry run (rolled back). With one centre, the centre report equals the network report, both teachers keep access, and there are no recipients yet.
- Rollback: `supabase/rollbacks/51_centre_reports_and_suspension_rollback.sql`. It keeps the table and the column, so no data is dropped.
