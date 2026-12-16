-- Rollback for 73_duels_ignore_leaderboard_hide.sql: students hidden from
-- leaderboards are kept out of live duels again (migration 71/72 bodies).

CREATE OR REPLACE FUNCTION public.live_duel_open_student(p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = p_student
       AND p.role = 'student' AND p.active AND p.leaderboard_visible
       AND (p.centre_id IS NULL
            OR EXISTS (SELECT 1 FROM public.centres c WHERE c.id = p.centre_id AND c.status = 'active'))
  );
$function$;

CREATE OR REPLACE FUNCTION public.live_duel_online_players(p_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_level text;
  v_centre uuid;
  v_open boolean;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT level INTO v_level FROM public.profiles WHERE id = v_me AND role = 'student';
  IF v_level IS NULL OR p_ids IS NULL THEN RETURN '[]'::jsonb; END IF;
  v_open := COALESCE(public.feature_allowed_for('open_matchmaking', v_me), true);
  v_centre := public.live_duel_centre_of(v_me);
  RETURN COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.mate DESC, x.name)
      FROM (
        SELECT public.display_name_for(p.full_name, p.student_code) AS name,
               public.live_duel_centre_of(p.id) IS NOT DISTINCT FROM v_centre AS mate,
               jsonb_build_object(
                 'id', p.id,
                 'display_name', public.display_name_for(p.full_name, p.student_code),
                 'avatar_path', public.avatar_visible(p.id, p.avatar_path),
                 'centre_name', public.live_duel_centre_name(public.live_duel_centre_of(p.id)),
                 'classmate', public.live_duel_centre_of(p.id) IS NOT DISTINCT FROM v_centre,
                 'level', p.level,
                 'rating', COALESCE((SELECT r.rating FROM public.duel_ratings r WHERE r.student_id = p.id), 1000)) AS j
          FROM public.profiles p
         WHERE p.id = ANY (p_ids[1:300]) AND p.id <> v_me
           AND p.role = 'student' AND p.active AND p.leaderboard_visible
           AND (v_open OR p.level IS NOT DISTINCT FROM v_level)
           AND public.live_duel_matchable(v_me, p.id)) x), '[]'::jsonb);
END;
$function$;
