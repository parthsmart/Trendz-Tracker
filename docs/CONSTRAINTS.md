# System Constraints & Invariant Rules

These constraints are **hard, non-negotiable rules**. They govern all current and future phases of Trendz Tracker.  
**Any developer or AI assistant MUST STOP and ask the owner before breaking or modifying any rule in this document.**

---

### 1. Protection of Children's Data & Privacy
- **Rule**: Never collect, store, or transmit unnecessary personally identifiable information (PII) from children.
- **Enforcement**: Only minimal student data is permitted in the database:
  - Student Code (e.g. `STU501`)
  - Full Name (e.g. `Aarav Sharma`)
  - Abacus Level (e.g. `Level 3`)
- **Prohibitions**: Never ask for or store phone numbers, home addresses, dates of birth, personal email addresses, photographs of minors, or parent financial information.

---

### 2. Zero Secret Keys in Browser Code
- **Rule**: The Supabase Service Role Key (`SUPABASE_SERVICE_ROLE_KEY`) must **NEVER** enter client-side browser code, Git repositories, or front-end configuration files.
- **Enforcement**:
  - `js/config.js` may ONLY contain the public Supabase URL and the public `anonKey`.
  - The Service Role Key lives **exclusively** in server-side environment variables on Vercel or a secure backend environment.
  - Any administrative action requiring elevated privileges (such as creating users or resetting passwords) must be routed through server-side serverless functions (`/api/*`) that verify the caller's JWT role first.

---

### 3. Strict Student Row Isolation
- **Rule**: Students must **NEVER** be allowed to read, inspect, query, or mutate another student's practice records, scores, or personal profile.
- **Enforcement**:
  - Row Level Security (RLS) on `profiles`, `results`, and `activity_results` strictly restricts read and write operations to:
    ```sql
    student_id = auth.uid() OR public.is_admin()
    ```
  - Future leaderboard features must be built via a dedicated, secure PostgreSQL `SECURITY DEFINER` function that returns only aggregated ranks and display aliases, never raw profile rows or individual practice logs.

---

### 4. Row Level Security Invariant
- **Rule**: Row Level Security (RLS) must remain enabled on **EVERY** table in the `public` schema at all times.
- **Prohibitions**:
  - Never execute `ALTER TABLE ... DISABLE ROW LEVEL SECURITY;`.
  - Never add a permissive policy (e.g. `USING (true)`) to `results`, `activity_results`, or `profiles`.
  - Never bypass RLS in client-side code.

---

### 5. Verified Score Immutability
- **Rule**: Students cannot modify or delete scores that have been marked as `verified = true` by an instructor, nor can students set their own scores to `verified = true`.
- **Enforcement**:
  - The RLS `WITH CHECK` and `USING` policies on `results` enforce `verified = false` for student updates and inserts.
  - Only administrators (`is_admin() = true`) have permission to alter the `verified` boolean flag.

---

### 6. Dependency Discipline
- **Rule**: **No new dependencies** (npm packages or external CDN script tags) may be introduced without explicit written approval from the owner.
- **Enforcement**:
  - Client-side code remains plain vanilla HTML5, CSS3, and modern ECMAScript modules.
  - The only external client library permitted is the official Supabase JavaScript SDK, pinned to a specific version (`@supabase/supabase-js@2.49.1`).
  - No CSS frameworks (such as heavy third-party UI bundles), no React/Vue/Svelte runtimes, and no telemetry/tracking scripts.
  - Exception approved by Parth on 2026-12-23: anonymous visit counts (`js/usage.js` to `/api/usage`, passed to PostHog by our server). Only page name, phone or computer, student / staff / visitor, and a random per-tab number. No PostHog script, no names, student IDs or IP addresses. Adding any other field needs the owner's approval (ADR-049).

---

### 7. Historical Data Preservation (No Hard Deletes)
- **Rule**: Categories and student accounts that have recorded practice or tournament scores must never be permanently deleted from the database.
- **Enforcement**:
  - Use soft deactivation (`active = false`).
  - Deactivating a category hides it from new practice pickers while keeping historical tournament spreadsheets and trend analyses intact.

---

### 8. Server-Authoritative Drill Grading & `activity_results` Write Protection
- **Rule**: Browser JavaScript must **NEVER** generate live drill expected answers, grade Flash Anzan or Elements worksheet answers, calculate streaks/points, or write directly (`INSERT`, `UPDATE`, `DELETE`) to `public.activity_results` or `public.drill_sessions`.
- **One exception (owner's approval, 2026-12-29)**: the live duel page works out the sum it is showing, only to show right or wrong at once (`liveQuestionAnswer()`). The database still marks every try, and only its marks count for score, rating and XP. The exception covers no other mode. See ADR-055.
- **Enforcement**:
  - Students have `SELECT`-only Row Level Security access to their own rows in `public.activity_results` (`student_id = auth.uid()`).
  - `public.drill_sessions` is readable only by administrators and written exclusively by server-side RPCs (`flash_start`, `flash_submit`) or the service-role serverless endpoint (`/api/drill`).
  - Expected answers are stripped before `/api/drill` (`action: 'start'`) responds to the client and are only revealed per question after the session is atomically marked `status = 'submitted'`.

---

### 9. Guides Stay True (No Backlog)
- **Rule**: A change to what a page shows, who can use it, or how a feature works is **not finished** until the plain-language guides in `docs/guides/` say the same, in the **same pull request**. Set by the owner on 2026-12-23.
- **Enforcement**:
  - Update the guide of each page that changed, and any guide in `docs/guides/basics/` that explains the changed rule. A new page gets a new guide and a line in `docs/guides/README.md`; a removed page loses both.
  - `tests/guides.test.js` checks that every page has a guide and that links and named files exist. It cannot check the meaning, so reread the guide.
  - If nothing in the guides needs to change, say so in the pull request.
  - The repository is public: no keys, real student names or private numbers in guides.
