-- 72_open_live_lobby.sql
-- The live duel "Online now" list and live challenges follow open matchmaking
-- (migration 71), so every level and every centre can see and challenge each other.
--
--   live_duel_online_players(ids)  with the open_matchmaking switch on: online students of
--                                  any level and any centre that live_duel_matchable allows
--                                  (active, leaderboard-visible students of active centres);
--                                  each row now also carries 'level'. Off: same level as
--                                  before, own centre or opened centres.
--   live_duel_respond(duel, accept) an accept re-checks live_duel_matchable (was pairable).
--
-- The API (live_invite) drops its same-level rule while the switch is on.
-- No table changes and no data changes.
-- Rollback: supabase/rollbacks/72_open_live_lobby_rollback.sql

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

CREATE OR REPLACE FUNCTION public.live_duel_respond(p_duel uuid, p_accept boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  d public.live_duels%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO d FROM public.live_duels WHERE id = p_duel FOR UPDATE;
  IF NOT FOUND OR d.b_id IS DISTINCT FROM v_me THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Challenge not found.');
  END IF;
  IF d.status <> 'invited' OR d.invite_expires_at < now() THEN
    IF d.status = 'invited' THEN
      UPDATE public.live_duels SET status = 'expired', finished_at = now() WHERE id = d.id;
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'This challenge has ended.');
  END IF;
  IF p_accept AND NOT public.live_duel_matchable(d.a_id, d.b_id) THEN
    UPDATE public.live_duels SET status = 'expired', finished_at = now() WHERE id = d.id;
    PERFORM public.live_duel_send('duel-user:' || d.a_id, 'declined', jsonb_build_object('duel_id', d.id));
    RETURN jsonb_build_object('ok', false, 'error', 'Duels between your centres are closed now.');
  END IF;
  IF p_accept THEN
    UPDATE public.live_duels
       SET status = 'live', start_at = now() + interval '5 seconds',
           end_at = now() + interval '5 seconds' + make_interval(secs => d.seconds)
     WHERE id = d.id;
    PERFORM public.live_duel_send('duel-user:' || d.a_id, 'matched', jsonb_build_object('duel_id', d.id));
  ELSE
    UPDATE public.live_duels SET status = 'declined', finished_at = now() WHERE id = d.id;
    PERFORM public.live_duel_send('duel-user:' || d.a_id, 'declined', jsonb_build_object('duel_id', d.id));
  END IF;
  RETURN jsonb_build_object('ok', true, 'duel_id', d.id);
END;
$function$;
