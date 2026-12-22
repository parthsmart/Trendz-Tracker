-- 75_duel_lobby.sql
-- "Online now" for live duels without a shared presence channel.
--
-- Before: every student page joined one Realtime presence channel (duel-lobby). Each page
-- change told every other online student, so the messages grew with the square of the
-- number of students (2,000 students changing page once a minute is about 130,000 messages
-- a second; the largest standard Supabase plan allows 2,500).
--
-- Now: each student's page says "I am here" about every 90 seconds, and only pages that
-- show the list ask for it. Online means seen in the last 150 seconds.
--
--   online_students                     one row per student: last seen, and in a round or not.
--                                       UNLOGGED: it is worthless after a restart anyway.
--   duel_lobby(p_busy, p_list, p_ids)   marks me online, and returns
--       p_list -> count (everyone online I may duel) and players (at most 50: up to 25
--                 classmates, then the closest ratings), under the same rules as
--                 live_duel_online_players (migrations 72 and 73);
--       p_ids  -> online_ids: which of these students are online (at most 300).
--
-- Challenge pop-ups still use each student's own duel-user:<id> channel. The duel-lobby
-- channel's policies stay, because older Android builds still join it.
-- Rollback: supabase/rollbacks/75_duel_lobby_rollback.sql

CREATE UNLOGGED TABLE IF NOT EXISTS public.online_students (
  student_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now(),
  busy boolean NOT NULL DEFAULT false
) WITH (fillfactor = 50);

ALTER TABLE public.online_students ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.online_students FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_lobby(
  p_busy boolean DEFAULT false,
  p_list boolean DEFAULT false,
  p_ids uuid[] DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_level text;
  v_centre uuid;
  v_rating integer;
  v_since timestamptz := now() - interval '150 seconds';
  v_out jsonb := '{}'::jsonb;
  v_ids uuid[];
  v_players jsonb;
  v_count integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT p.level, p.centre_id INTO v_level, v_centre
    FROM public.profiles p WHERE p.id = v_me AND p.role = 'student' AND p.active;
  IF NOT FOUND THEN RETURN jsonb_build_object('count', 0, 'players', '[]'::jsonb, 'online_ids', '[]'::jsonb); END IF;

  INSERT INTO public.online_students AS o (student_id, seen_at, busy)
  VALUES (v_me, now(), COALESCE(p_busy, false))
  ON CONFLICT (student_id) DO UPDATE SET seen_at = EXCLUDED.seen_at, busy = EXCLUDED.busy
   WHERE o.busy <> EXCLUDED.busy OR o.seen_at < now() - interval '20 seconds';

  IF p_ids IS NOT NULL THEN
    v_out := v_out || jsonb_build_object('online_ids', COALESCE((
      SELECT jsonb_agg(o.student_id) FROM public.online_students o
       WHERE o.student_id = ANY (p_ids[1:300]) AND o.student_id <> v_me AND o.seen_at >= v_since), '[]'::jsonb));
  END IF;
  IF NOT COALESCE(p_list, false) THEN RETURN v_out; END IF;

  IF v_level IS NULL THEN
    RETURN v_out || jsonb_build_object('count', 0, 'players', '[]'::jsonb);
  END IF;

  IF COALESCE(public.feature_allowed_for('open_matchmaking', v_me), true) AND public.live_duel_open_student(v_me) THEN
    -- Open to every level and centre: the rules of live_duel_matchable, for everyone in one query.
    v_rating := COALESCE((SELECT r.rating FROM public.duel_ratings r WHERE r.student_id = v_me), 1000);
    WITH here AS MATERIALIZED (
      SELECT o.student_id AS id, o.busy, p.full_name, p.student_code, p.avatar_path, p.level, c.name AS centre_name,
             p.centre_id IS NOT DISTINCT FROM v_centre AS mate, COALESCE(r.rating, 1000) AS rating
        FROM public.online_students o
        JOIN public.profiles p ON p.id = o.student_id AND p.role = 'student' AND p.active
        LEFT JOIN public.centres c ON c.id = p.centre_id
        LEFT JOIN public.duel_ratings r ON r.student_id = o.student_id
       WHERE o.seen_at >= v_since AND o.student_id <> v_me
         AND (p.centre_id IS NULL OR c.status = 'active')
    ), placed AS (
      SELECT h.*, row_number() OVER (PARTITION BY h.mate ORDER BY abs(h.rating - v_rating), h.id) AS n FROM here h
    ), chosen AS (
      SELECT * FROM placed ORDER BY (mate AND n <= 25) DESC, abs(rating - v_rating), id LIMIT 50
    )
    SELECT (SELECT count(*) FROM here),
           COALESCE(jsonb_agg(jsonb_build_object(
             'id', x.id,
             'display_name', public.display_name_for(x.full_name, x.student_code),
             'avatar_path', public.avatar_visible(x.id, x.avatar_path),
             'centre_name', x.centre_name,
             'classmate', x.mate,
             'level', x.level,
             'rating', x.rating,
             'busy', x.busy) ORDER BY x.mate DESC, abs(x.rating - v_rating), x.id), '[]'::jsonb)
      INTO v_count, v_players
      FROM chosen x;
  ELSE
    -- Switched off: same level, own or opened centres, decided per pair as before.
    v_ids := ARRAY(
      SELECT o.student_id FROM public.online_students o
        JOIN public.profiles p ON p.id = o.student_id AND p.level = v_level
       WHERE o.seen_at >= v_since AND o.student_id <> v_me
       ORDER BY (p.centre_id IS NOT DISTINCT FROM v_centre) DESC, o.seen_at DESC LIMIT 300);
    SELECT count(*), COALESCE(jsonb_agg(e.j || jsonb_build_object('busy', COALESCE(o.busy, false)) ORDER BY e.n)
                                FILTER (WHERE e.n <= 50), '[]'::jsonb)
      INTO v_count, v_players
      FROM jsonb_array_elements(public.live_duel_online_players(v_ids)) WITH ORDINALITY AS e(j, n)
      LEFT JOIN public.online_students o ON o.student_id = (e.j ->> 'id')::uuid;
  END IF;

  RETURN v_out || jsonb_build_object('count', v_count, 'players', v_players);
END;
$function$;

REVOKE ALL ON FUNCTION public.duel_lobby(boolean, boolean, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duel_lobby(boolean, boolean, uuid[]) TO authenticated;
