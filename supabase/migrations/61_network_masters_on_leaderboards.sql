-- Phase 61: Master and Grandmaster students appear on every centre's leaderboard.
--
--   * Leaderboards stay centre-only (migration 37) for every level except the two top
--     levels: active, visible Master and Grandmaster students of every centre now also
--     appear on the leaderboard() boards of every centre.
--       - A Master or Grandmaster student's own-level board ranks the Masters (or
--         Grandmasters) of all centres.
--       - The "All levels (your centre)" board shows your centre's students plus the
--         Masters and Grandmasters of every centre.
--       - Other levels' own-level boards are unchanged (own centre only).
--   * leaderboard() gains a centre_code column: the code of the student's centre when it
--     is not the caller's centre (NULL for your own centre), so the page can show a
--     centre chip. Its argument list is unchanged.
--   * Profiles stay centre-only: student_id is still returned to owners and directors
--     only, so nobody else gets a link to another centre's student, and the profile,
--     scores and practice functions keep their own centre checks (not changed here).
--   * leaderboard_group_size() counts the same group, so friendly bands stay right.
--   * Weekly-test, speed-task, league and daily-challenge boards are unchanged: their
--     tests and tasks belong to one centre.
--
-- The body is the live production definition (2026-12-12) with only the centre filter
-- and the centre_code column changed. No data changes.
-- Rollback: supabase/rollbacks/61_network_masters_on_leaderboards_rollback.sql

CREATE OR REPLACE FUNCTION public.is_network_level(p_level text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT COALESCE(p_level IN ('Master', 'Grandmaster'), false)
$function$;

REVOKE ALL ON FUNCTION public.is_network_level(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_network_level(text) TO authenticated, service_role;

-- The return type changes (new column), so the function is dropped and created again.
DROP FUNCTION IF EXISTS public.leaderboard(text, text, text, integer, text);
CREATE FUNCTION public.leaderboard(p_board text, p_period text DEFAULT 'week'::text, p_level text DEFAULT NULL::text, p_limit integer DEFAULT 10, p_scope text DEFAULT 'level'::text)
 RETURNS TABLE(rank integer, student_id uuid, display_name text, value numeric, is_me boolean, level text, avatar_path text, centre_code text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_admin BOOLEAN := public.is_admin();
  v_me UUID := auth.uid();
  v_centre UUID := public.my_centre();
  v_all BOOLEAN;
  v_level TEXT;
  v_from DATE;
  v_to DATE;
  v_wt_mult NUMERIC;
  v_att_pts NUMERIC;
  v_min_entries INTEGER;
  v_limit INTEGER;
  v_today DATE := public.today_ist();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_board NOT IN ('points', 'streak', 'practice_days', 'improved', 'todo', 'xp') THEN
    RAISE EXCEPTION 'Unknown board';
  END IF;
  IF COALESCE(p_scope, 'level') NOT IN ('level', 'global') THEN
    RAISE EXCEPTION 'Unknown scope';
  END IF;

  SELECT b.d_from, b.d_to INTO v_from, v_to FROM public.period_bounds(COALESCE(p_period, 'week')) b;
  SELECT r.weekly_test_multiplier, r.attendance_present_points, r.improved_min_entries
    INTO v_wt_mult, v_att_pts, v_min_entries
    FROM public.competition_rules() r;

  IF v_admin THEN
    v_all := (p_level IS NULL OR lower(p_level) = 'all' OR COALESCE(p_scope, 'level') = 'global');
    v_level := CASE WHEN v_all THEN NULL ELSE p_level END;
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  ELSE
    IF COALESCE(p_scope, 'level') = 'global' THEN
      IF NOT public.global_leaderboard_enabled() THEN
        RAISE EXCEPTION 'The global leaderboard is switched off.';
      END IF;
      v_all := true;
      v_level := NULL;
    ELSE
      v_all := false;
      SELECT p.level INTO v_level FROM public.profiles p WHERE p.id = v_me;
    END IF;
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 10);
  END IF;

  RETURN QUERY
  WITH elig AS (
    SELECT p.id, p.level AS lvl, public.display_name_for(p.full_name, p.student_code) AS dn,
           public.avatar_visible(p.id, p.avatar_path) AS av,
           CASE WHEN p.centre_id IS DISTINCT FROM v_centre
                THEN (SELECT c.code FROM public.centres c WHERE c.id = p.centre_id) END AS cc
      FROM public.profiles p
     WHERE p.role = 'student' AND p.active AND p.leaderboard_visible
       AND (v_admin OR p.centre_id = v_centre OR public.is_network_level(p.level))
       AND (v_all OR p.level IS NOT DISTINCT FROM v_level)
  ),
  vals AS (
    SELECT e.id, e.dn, e.lvl, e.av, e.cc,
      (CASE p_board
        WHEN 'points' THEN
          COALESCE((SELECT sum(GREATEST(0, 2 * s.correct - s.total))
                      FROM public.weekly_test_scores s
                      JOIN public.weekly_tests t ON t.id = s.test_id
                     WHERE s.student_id = e.id AND t.test_date BETWEEN v_from AND v_to), 0) * v_wt_mult
          + COALESCE((SELECT count(*)
                        FROM public.attendance a
                        JOIN public.attendance_sessions x ON x.id = a.session_id
                       WHERE a.student_id = e.id AND a.status = 'present'
                         AND x.session_date BETWEEN v_from AND v_to), 0) * v_att_pts
        WHEN 'streak' THEN
          (SELECT sc.current_streak FROM public.streak_calc(e.id) sc)
        WHEN 'practice_days' THEN
          public.practice_days_for(e.id, v_from, v_to)
        WHEN 'improved' THEN
          (SELECT CASE WHEN w.n1 >= v_min_entries AND w.n0 >= v_min_entries AND w.t1 > 0 AND w.t0 > 0
                       THEN round(100.0 * w.c1 / w.t1 - 100.0 * w.c0 / w.t0, 1) END
             FROM (
               SELECT
                 count(*) FILTER (WHERE r.entry_date > v_today - 7) AS n1,
                 sum(r.correct) FILTER (WHERE r.entry_date > v_today - 7) AS c1,
                 sum(r.total) FILTER (WHERE r.entry_date > v_today - 7) AS t1,
                 count(*) FILTER (WHERE r.entry_date <= v_today - 7) AS n0,
                 sum(r.correct) FILTER (WHERE r.entry_date <= v_today - 7) AS c0,
                 sum(r.total) FILTER (WHERE r.entry_date <= v_today - 7) AS t0
               FROM (SELECT * FROM public.results WHERE fair_play_status IS DISTINCT FROM 'voided' AND (fair_play_status IS DISTINCT FROM 'review' OR student_id = auth.uid())) r
              WHERE r.student_id = e.id AND r.total > 0 AND r.correct IS NOT NULL
                AND r.entry_date > v_today - 14 AND r.entry_date <= v_today
             ) w)
        WHEN 'todo' THEN
          COALESCE((SELECT count(*) FROM public.daily_todo_log l
                     WHERE l.student_id = e.id AND l.day BETWEEN v_from AND v_to
                       AND l.tasks_total > 0 AND l.all_done), 0)
          + CASE WHEN v_today BETWEEN v_from AND v_to
                      AND public.todo_all_done_on(e.id, v_today) THEN 1 ELSE 0 END
        WHEN 'xp' THEN
          COALESCE((SELECT sum(x.xp) FROM public.student_xp_events x
                     WHERE x.student_id = e.id AND x.day BETWEEN (SELECT CASE WHEN COALESCE(p_period, 'week') = 'month' THEN sb.s_from ELSE v_from END FROM public.season_bounds(v_today) sb) AND (SELECT CASE WHEN COALESCE(p_period, 'week') = 'month' THEN sb.s_to ELSE v_to END FROM public.season_bounds(v_today) sb)), 0)
      END)::numeric AS v
    FROM elig e
  ),
  ranked AS (
    SELECT (rank() OVER (ORDER BY vv.v DESC))::integer AS rk, vv.id, vv.dn, vv.lvl, vv.v, vv.av, vv.cc
      FROM vals vv
     WHERE vv.v IS NOT NULL AND vv.v > 0
  )
  SELECT r.rk, CASE WHEN v_admin THEN r.id END, r.dn, r.v, (r.id = v_me), r.lvl, r.av, r.cc
    FROM ranked r
   WHERE r.rk <= v_limit OR r.id = v_me
   ORDER BY r.rk, r.dn;
END;
$function$;

REVOKE ALL ON FUNCTION public.leaderboard(text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leaderboard(text, text, text, integer, text) TO authenticated, service_role;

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
     AND (p.centre_id IS NOT DISTINCT FROM v_centre OR public.is_network_level(p.level))
     AND (COALESCE(p_scope, 'level') = 'global' OR p.level IS NOT DISTINCT FROM v_level);
  RETURN COALESCE(v_count, 0);
END;
$function$;
