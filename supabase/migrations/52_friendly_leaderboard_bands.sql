-- Phase 52: friendly leaderboard bands for young levels (KA-1 to KA-3).
--
--   * Children in KA levels see "You're in the 🚀 Top 25%!" instead of "#214".
--     The bands are worked out in shared/leaderboardBands.js from a rank and the size
--     of the group, but the student leaderboard functions (leaderboard,
--     todo_task_leaderboard, weekly_test_leaderboard) return at most 10 rows and no
--     total, so the client cannot tell 4th of 5 from 4th of 200.
--   * leaderboard_group_size(p_scope) returns how many students are in the caller's
--     group: active students in the caller's centre, at the caller's level
--     ('level'), or at every level ('global'). It is the same group the centre-scoped
--     leaderboards rank (migration 37). It returns a count only, never names.
--   * It is additive: the existing leaderboard functions are not changed, so other
--     migrations that patch them keep working. Staff views are unchanged.

CREATE OR REPLACE FUNCTION public.leaderboard_group_size(p_scope text DEFAULT 'level')
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_centre uuid := public.my_centre();
  v_level text;
  v_count integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF COALESCE(p_scope, 'level') NOT IN ('level', 'global') THEN
    RAISE EXCEPTION 'Unknown scope';
  END IF;
  SELECT p.level INTO v_level FROM public.profiles p WHERE p.id = v_me;

  SELECT count(*)::integer INTO v_count
    FROM public.profiles p
   WHERE p.role = 'student' AND p.active
     AND (p.leaderboard_visible OR p.id = v_me)
     AND p.centre_id IS NOT DISTINCT FROM v_centre
     AND (COALESCE(p_scope, 'level') = 'global' OR p.level IS NOT DISTINCT FROM v_level);
  RETURN COALESCE(v_count, 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.leaderboard_group_size(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leaderboard_group_size(text) TO authenticated;

-- Feature switch (docs/feature-flags.md). 'off' or 'owner_only' shows exact ranks to KA
-- students again; staff always see exact ranks.
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order)
VALUES ('friendly_bands_young_levels', 'Friendly leaderboard bands (KA)', 'Comfort',
        'KA-1 to KA-3 see bands such as "Top 25%" instead of exact leaderboard places.', 'everyone', 61)
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
  description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;
