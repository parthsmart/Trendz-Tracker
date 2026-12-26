# Feature switches

The owner can pull any student-facing page or block without a code change, from
**Feature switches** (`/pages/feature-switches.html`, owner only, in the admin rail).
Each switch has four states:

| State | Who sees it |
|---|---|
| `everyone` | everybody who could see it before |
| `beta` | the owner (with a **Beta** tag) and the picked students and centres (`feature_beta`, migration 82) |
| `owner_only` | only the owner, with an orange **Preview** tag |
| `off` | nobody; pages show "Coming soon" and the server refuses its writes |

`feature_flags_list()` tells only the owner that a switch is in beta. Everybody else gets
`everyone` or `off`, worked out for them, so code that checks `state = 'everyone'` in the
browser needs no change. SQL must use `feature_allowed()` / `feature_allowed_for()`, never
read `feature_flags.state` itself: that would miss a beta. `auto_pause_idle` does read the
state, so it is the one switch without a beta (`NO_BETA_KEYS`).

`assigned: true` in the registry keeps a practice page open for links from a task,
homework or student record (`isAssignedLink`).

A page that does not use `requireAuth()` must call `applyFeatureSwitches(profile)` itself,
as `js/liveClasses.js` does.

## Where things live

| Piece | File |
|---|---|
| Table, RPCs, audit, write guards | `supabase/migrations/NN_feature_flags.sql` |
| Beta: picks, decisions, owner RPCs | `supabase/migrations/82_beta_switches.sql`, `js/betaPicker.js` |
| Registry (defaults, guarded pages) and pure logic | `shared/featureFlags.js` |
| Browser helper (`isFeatureVisible`, cache, "Coming soon") | `js/featureFlags.js` |
| API check for `/api/drill` actions | `api/_featureFlags.js` |
| Owner page | `pages/feature-switches.html`, `js/featureSwitches.js` |

`requireAuth()` in `js/guard.js` already loads the switches on every page, hides
`data-feature` blocks, and shows "Coming soon" on a guarded page. Student navigation
(`getRoleNavItems`), the Practice menu, the More sheet and the home tiles drop links to
hidden pages automatically.

## Adding a new feature (other sessions: do this)

1. **Database row.** In your feature's migration (or a small follow-up migration), add:

   ```sql
   INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order)
   VALUES ('rush_mode', 'Rush mode', 'Practice', 'Fast-paced timed rush rounds.', 'owner_only', 93)
   ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
     description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;  -- never overwrite state
   ```

   Keys are `snake_case`, at most 48 characters. New, unfinished features start as
   `owner_only`; the owner flips them to `everyone` when ready. Already reserved:
   `weak_spot_drills`, `skill_heatmap`, `exam_readiness`, `rush_mode`, `virtual_abacus`,
   `fees`, `fee_due_banner`.

2. **Registry entry.** Add the same key to `FEATURE_REGISTRY` in `shared/featureFlags.js`,
   with `default` equal to the seeded state and `paths` listing any page that belongs
   wholly to the feature (for example `['/pages/rush.html']`). That page then shows
   "Coming soon" when hidden and its nav links disappear. No other wiring is needed.

3. **Blocks inside pages.** Mark the element: `data-feature="rush_mode"`. Several keys
   can share an element (`data-feature="dash_live_duels live_duels"`); it is hidden if any
   of them is hidden. This works for markup rendered later by JS too (it is CSS based).

4. **Code checks.** Anywhere else:

   ```js
   import { isFeatureVisible } from './featureFlags.js';
   if (isFeatureVisible('rush_mode', profile)) { /* show it */ }
   ```

   It is synchronous once `requireAuth()` has resolved.

5. **Server side.** If the feature writes data:
   - API action: add it to `DRILL_ACTION_FEATURES` in `api/_featureFlags.js`, or call
     `featureAllowedFor(db, key, userId)` in your handler.
   - RPC: start it with
     `IF NOT public.feature_allowed('rush_mode') THEN RAISE EXCEPTION 'This feature is switched off for now.'; END IF;`
   - Or attach the generic trigger to the table users write to:
     `CREATE TRIGGER feature_guard_rush_runs BEFORE INSERT ON public.rush_runs FOR EACH ROW EXECUTE FUNCTION public.feature_guard('rush_mode');`
     (service-role writes pass; never put it on a table that ordinary practice writes).

6. **Test.** `tests/featureFlags.test.js` checks the registry and the seeds agree, so
   adding a key in one place only will fail the tests.

Unknown keys are treated as `everyone`, so a page that ships before its row exists keeps
working. Switches are cached in the browser for one minute.
