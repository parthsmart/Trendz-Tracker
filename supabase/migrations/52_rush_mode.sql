-- 52: Rush mode (1, 2 or 3 minute sprints of quick sums).
--
-- 1. 'rush' joins the allowed activity types on drill_sessions and activity_results,
--    and the fair-play threshold kinds (reject under 0.3 s a sum, flag under 0.6 s a
--    correct sum). XP comes from the existing activity_results trigger (key
--    'act:rush:<activity name>'), so voiding a run removes its XP as for every activity.
-- 2. my_rush_bests(): the caller's best score for each variant + mix + duration.
-- 3. rush_leaderboard(): best score this week (or month) for one variant + mix + duration.
--    Same rules as todo_task_leaderboard() (migration 37): students see their own centre
--    and level (or every level of their centre when the global board is on, scope
--    'global'); owners and directors see every centre. Voided runs never count; runs under
--    review count only for their owner.
--
-- No data changes. Rollback: supabase/rollbacks/52_rush_mode_rollback.sql

ALTER TABLE public.drill_sessions DROP CONSTRAINT IF EXISTS drill_sessions_activity_type_check;
ALTER TABLE public.drill_sessions ADD CONSTRAINT drill_sessions_activity_type_check
  CHECK (activity_type IN ('flash_anzan', 'element', 'basics', 'round', 'memoriad', 'rush'));

ALTER TABLE public.activity_results DROP CONSTRAINT IF EXISTS activity_results_activity_type_check;
ALTER TABLE public.activity_results ADD CONSTRAINT activity_results_activity_type_check
  CHECK (activity_type IN ('flash_anzan', 'element', 'memoriad', 'rush'));

ALTER TABLE public.fair_play_thresholds DROP CONSTRAINT IF EXISTS fair_play_thresholds_kind_check;
ALTER TABLE public.fair_play_thresholds ADD CONSTRAINT fair_play_thresholds_kind_check
  CHECK (kind IN ('basics', 'element', 'memoriad', 'flash', 'typed_round', 'typed_basics', 'duel', 'rush'));

INSERT INTO public.fair_play_thresholds (kind, key, level, reject_spq, flag_spq, max_correct)
VALUES ('rush', '*', '*', 0.3, 0.6, NULL)
ON CONFLICT (kind, key, level) DO NOTHING;

CREATE INDEX IF NOT EXISTS activity_results_rush_idx
  ON public.activity_results (activity_name, created_at)
  WHERE activity_type = 'rush';

CREATE OR REPLACE FUNCTION public.my_rush_bests()
 RETURNS TABLE(variant text, mix text, seconds integer, best integer, runs integer, at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT x.variant, x.mix, x.seconds, x.best, x.runs, x.at
    FROM (
      SELECT a.settings->>'variant' AS variant,
             a.settings->>'mix' AS mix,
             (a.settings->>'seconds')::integer AS seconds,
             a.correct AS best,
             (count(*) OVER w)::integer AS runs,
             a.created_at AS at,
             row_number() OVER (PARTITION BY a.settings->>'variant', a.settings->>'mix', a.settings->>'seconds'
                                ORDER BY a.correct DESC, a.created_at) AS rn
        FROM public.activity_results a
       WHERE a.student_id = auth.uid()
         AND a.activity_type = 'rush'
         AND a.fair_play_status IS DISTINCT FROM 'voided'
         AND a.settings->>'seconds' ~ '^[0-9]+$'
      WINDOW w AS (PARTITION BY a.settings->>'variant', a.settings->>'mix', a.settings->>'seconds')
    ) x
   WHERE x.rn = 1
   ORDER BY x.variant, x.mix, x.seconds;
$function$;

CREATE OR REPLACE FUNCTION public.rush_leaderboard(
  p_seconds integer,
  p_variant text DEFAULT 'classic'::text,
  p_mix text DEFAULT 'add_sub'::text,
  p_period text DEFAULT 'week'::text,
  p_level text DEFAULT NULL::text,
  p_limit integer DEFAULT 10,
  p_scope text DEFAULT 'level'::text)
 RETURNS TABLE(rank integer, student_id uuid, display_name text, level text, best integer, attempted integer, runs integer, is_me boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_admin boolean := public.is_admin();
  v_me uuid := auth.uid();
  v_centre uuid := public.my_centre();
  v_all boolean;
  v_level text;
  v_from date;
  v_to date;
  v_limit integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_seconds NOT IN (60, 120, 180) THEN RAISE EXCEPTION 'Unknown Rush duration'; END IF;
  IF COALESCE(p_variant, 'classic') NOT IN ('classic', 'survival') THEN RAISE EXCEPTION 'Unknown Rush mode'; END IF;
  IF COALESCE(p_mix, 'add_sub') NOT IN ('add_sub', 'mul_div', 'mixed') THEN RAISE EXCEPTION 'Unknown operation mix'; END IF;
  IF COALESCE(p_scope, 'level') NOT IN ('level', 'global') THEN RAISE EXCEPTION 'Unknown scope'; END IF;

  SELECT b.d_from, b.d_to INTO v_from, v_to FROM public.period_bounds(COALESCE(p_period, 'week')) b;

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
    SELECT p.id, p.level AS lvl, public.display_name_for(p.full_name, p.student_code) AS dn
      FROM public.profiles p
     WHERE p.role = 'student' AND p.active AND p.leaderboard_visible
       AND (v_admin OR p.centre_id = v_centre)
       AND (v_all OR p.level IS NOT DISTINCT FROM v_level)
  ),
  best AS (
    SELECT e.id, e.dn, e.lvl, b.correct, b.total, b.n
      FROM elig e
      JOIN LATERAL (
        SELECT a.correct, a.total, count(*) OVER () AS n
          FROM public.activity_results a
         WHERE a.student_id = e.id
           AND a.activity_type = 'rush'
           AND a.settings->>'variant' = COALESCE(p_variant, 'classic')
           AND a.settings->>'mix' = COALESCE(p_mix, 'add_sub')
           AND a.settings->>'seconds' = p_seconds::text
           AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN v_from AND v_to
           AND a.fair_play_status IS DISTINCT FROM 'voided'
           AND (a.fair_play_status IS DISTINCT FROM 'review' OR a.student_id = v_me)
           AND a.correct > 0
         ORDER BY a.correct DESC, a.total ASC, a.created_at
         LIMIT 1
      ) b ON true
  ),
  ranked AS (
    SELECT (rank() OVER (ORDER BY bb.correct DESC, bb.total ASC))::integer AS rk, bb.*
      FROM best bb
  )
  SELECT r.rk, CASE WHEN v_admin THEN r.id END, r.dn, r.lvl, r.correct::integer, r.total::integer,
         r.n::integer, (r.id = v_me)
    FROM ranked r
   WHERE r.rk <= v_limit OR r.id = v_me
   ORDER BY r.rk, r.dn;
END;
$function$;

REVOKE ALL ON FUNCTION public.my_rush_bests() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rush_leaderboard(integer, text, text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_rush_bests() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rush_leaderboard(integer, text, text, text, text, integer, text) TO authenticated, service_role;
