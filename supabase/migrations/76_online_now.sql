-- 76_online_now.sql
-- "Online now" for thousands of students.
--
-- Before: every student page joined one Realtime presence channel (duel-lobby), so each page
-- change was sent to every online student: about 2 x (students online) messages per change.
--
-- Now the database knows who is online and tells only the pages that show the list:
--   duel_here(p_client, p_state)  a page says 'here' or 'busy' (in a round) about every 45 s,
--                                 and 'left' when the student really leaves the site.
--                                 Moving between pages sends nothing. A phone browser in the
--                                 background says 'away' every 15 s for its first 2 minutes:
--                                 if it is swiped away then, it is dropped after 30 s.
--   duel_online(...)              the list: everyone online I may duel, in pages, with search;
--                                 or the status of given students.
--   duel-online channel           short updates { count, on, off, busy, free } (student ids only),
--                                 collected into one message every few seconds. The gap grows
--                                 with the number of students online, so the messages sent per
--                                 second stay under about 1,000 even if every student watches.
--
-- Nobody is hidden by a cap: the list is paged, not cut. A student with two devices stays online
-- until both have left. A device that vanishes without a word (battery, lost signal) is dropped
-- 75 seconds after its last beat.
--
-- Older Android apps (1.1 and before) know only the duel-lobby channel. While the switch
-- old_app_lobby is on, pages and the new app also join it, so everybody sees everybody. Switch
-- it off once students have the new app: only then does the old limit go away.
-- Rollback: supabase/rollbacks/76_online_now_rollback.sql

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('old_app_lobby', 'Old Android app in Online now', 'Play',
   'Keeps students on older Android apps visible in Online now, and the website visible to them. Switch off once everyone has the new app: Online now can then carry thousands of students.',
   'everyone', 17)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- UNLOGGED: worthless after a few minutes, so it is not worth writing twice.
CREATE UNLOGGED TABLE IF NOT EXISTS public.online_students (
  student_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  online boolean NOT NULL DEFAULT true,
  busy boolean NOT NULL DEFAULT false,
  client text NOT NULL,                 -- the device that spoke last
  seen_at timestamptz NOT NULL DEFAULT now(),
  other_client text,                    -- a second device, if there is one
  other_seen_at timestamptz,
  untold boolean NOT NULL DEFAULT true, -- changed since the last message on duel-online
  told_online boolean NOT NULL DEFAULT false
) WITH (fillfactor = 50, autovacuum_vacuum_scale_factor = 0.05);
CREATE INDEX IF NOT EXISTS online_students_untold_idx ON public.online_students (student_id) WHERE untold;

CREATE UNLOGGED TABLE IF NOT EXISTS public.online_updates (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  sent_at timestamptz NOT NULL DEFAULT '-infinity',
  burst integer NOT NULL DEFAULT 0,
  online integer NOT NULL DEFAULT 0
);

ALTER TABLE public.online_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.online_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.online_students, public.online_updates FROM PUBLIC, anon, authenticated;

-- How long to wait between two messages on duel-online.
CREATE OR REPLACE FUNCTION public.online_update_gap(p_online integer)
 RETURNS interval
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT make_interval(secs => GREATEST(3, p_online / 1000.0));
$function$;
REVOKE ALL ON FUNCTION public.online_update_gap(integer) FROM PUBLIC, anon, authenticated;

-- Tells duel-online what changed, unless a message went out a moment ago. Changes that wait
-- go out with the next call by anyone; below 50 students, where calls are rare, up to 5
-- messages may go out in 3 seconds so that nothing has to wait.
CREATE OR REPLACE FUNCTION public.online_tell()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  u record;
  v_open boolean;
  v_count integer;
  v_on jsonb;
  v_off jsonb;
  v_busy jsonb;
  v_free jsonb;
  v_message jsonb;
BEGIN
  SELECT * INTO u FROM public.online_updates WHERE id;
  IF FOUND AND v_now < u.sent_at + public.online_update_gap(u.online) AND (u.online >= 50 OR u.burst >= 5) THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('online_tell'));
  INSERT INTO public.online_updates (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO u FROM public.online_updates WHERE id;
  v_now := clock_timestamp();
  v_open := v_now >= u.sent_at + public.online_update_gap(u.online);
  IF NOT v_open AND (u.online >= 50 OR u.burst >= 5) THEN
    RETURN;
  END IF;

  UPDATE public.online_students SET online = false, busy = false, untold = true
   WHERE online AND seen_at < v_now - interval '75 seconds';

  -- Someone who left and came back in between was never gone.
  WITH told AS (
    UPDATE public.online_students o SET untold = false, told_online = o.online
      FROM (SELECT w.student_id, w.told_online AS was FROM public.online_students w WHERE w.untold FOR UPDATE) w
     WHERE o.student_id = w.student_id
    RETURNING o.student_id, o.online, o.busy, w.was
  )
  SELECT COALESCE(jsonb_agg(student_id) FILTER (WHERE online AND NOT was), '[]'::jsonb),
         COALESCE(jsonb_agg(student_id) FILTER (WHERE was AND NOT online), '[]'::jsonb),
         COALESCE(jsonb_agg(student_id) FILTER (WHERE online AND busy), '[]'::jsonb),
         COALESCE(jsonb_agg(student_id) FILTER (WHERE online AND was AND NOT busy), '[]'::jsonb)
    INTO v_on, v_off, v_busy, v_free FROM told;
  SELECT count(*) INTO v_count FROM public.online_students WHERE online;

  -- With many students, rounds start and end all the time: pages ask about the students they
  -- show instead (every 20 seconds).
  IF v_count > 500 THEN
    v_busy := '[]'::jsonb;
    v_free := '[]'::jsonb;
  END IF;
  IF v_on = '[]' AND v_off = '[]' AND v_busy = '[]' AND v_free = '[]' THEN
    -- Nothing to tell: with many students, the next look can wait as well.
    IF v_open THEN UPDATE public.online_updates SET sent_at = v_now, burst = 0, online = v_count WHERE id; END IF;
    RETURN;
  END IF;
  -- After a rush (a whole school signing in), pages read the list again instead.
  IF jsonb_array_length(v_on) + jsonb_array_length(v_off) > 1000 THEN
    v_message := jsonb_build_object('count', v_count, 'again', true);
  ELSE
    v_message := jsonb_build_object('count', v_count, 'on', v_on, 'off', v_off, 'busy', v_busy, 'free', v_free);
  END IF;
  PERFORM public.live_duel_send('duel-online', 'online', v_message);
  UPDATE public.online_updates
     SET sent_at = CASE WHEN v_open THEN v_now ELSE sent_at END,
         burst = CASE WHEN v_open THEN 1 ELSE burst + 1 END,
         online = v_count
   WHERE id;
END;
$function$;
REVOKE ALL ON FUNCTION public.online_tell() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.duel_here(p_client text, p_state text DEFAULT 'here')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_client text := left(COALESCE(NULLIF(p_client, ''), 'unknown'), 40);
  v_busy boolean := COALESCE(p_state, 'here') = 'busy';
  v_alive timestamptz := now() - interval '75 seconds';
  v_seen timestamptz := CASE WHEN p_state = 'away' THEN now() - interval '45 seconds' ELSE now() END;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;

  IF NOT public.live_duel_open_student(v_me) THEN
    UPDATE public.online_students SET online = false, busy = false, untold = true WHERE student_id = v_me AND online;
  ELSIF p_state = 'left' THEN
    -- The second device left, or never came back: forget it.
    UPDATE public.online_students SET other_client = NULL, other_seen_at = NULL
     WHERE student_id = v_me AND (other_client = v_client OR other_seen_at < v_alive);
    -- This device left. A second one still here takes over.
    UPDATE public.online_students o
       SET online = o.other_client IS NOT NULL,
           busy = false,
           client = COALESCE(o.other_client, o.client),
           seen_at = COALESCE(o.other_seen_at, o.seen_at),
           other_client = NULL,
           other_seen_at = NULL,
           untold = o.untold OR o.busy OR o.other_client IS NULL
     WHERE o.student_id = v_me AND o.online AND o.client = v_client;
  ELSE
    INSERT INTO public.online_students AS o (student_id, busy, client, seen_at)
    VALUES (v_me, v_busy, v_client, v_seen)
    ON CONFLICT (student_id) DO UPDATE
       SET online = true, busy = v_busy, client = v_client, seen_at = v_seen,
           other_client = CASE WHEN NOT o.online THEN NULL WHEN o.client = v_client THEN o.other_client ELSE o.client END,
           other_seen_at = CASE WHEN NOT o.online THEN NULL WHEN o.client = v_client THEN o.other_seen_at ELSE o.seen_at END,
           untold = o.untold OR NOT o.online OR o.busy <> v_busy;
  END IF;

  PERFORM public.online_tell();
  RETURN jsonb_build_object('old_app_lobby', COALESCE(public.feature_allowed_for('old_app_lobby', v_me), true));
END;
$function$;

-- p_ids: only { online_ids, busy_ids } of these students (at most 500).
-- Otherwise { count, matches, more, players }: everyone online I may duel (same rules as
-- live_duel_online_players), classmates first, then the closest ratings. p_search looks at the
-- names shown; p_skip and p_limit page through the rest.
CREATE OR REPLACE FUNCTION public.duel_online(
  p_ids uuid[] DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_skip integer DEFAULT 0,
  p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_level text;
  v_centre uuid;
  v_rating integer;
  v_alive timestamptz := now() - interval '75 seconds';
  v_skip integer := GREATEST(COALESCE(p_skip, 0), 0);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
  v_search text := lower(NULLIF(btrim(p_search), ''));
  v_all jsonb;
  v_out jsonb;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT p.level, p.centre_id INTO v_level, v_centre
    FROM public.profiles p WHERE p.id = v_me AND p.role = 'student' AND p.active;

  IF p_ids IS NOT NULL THEN
    SELECT jsonb_build_object(
             'online_ids', COALESCE(jsonb_agg(o.student_id), '[]'::jsonb),
             'busy_ids', COALESCE(jsonb_agg(o.student_id) FILTER (WHERE o.busy), '[]'::jsonb))
      INTO v_out
      FROM public.online_students o
     WHERE v_level IS NOT NULL AND o.student_id = ANY (p_ids[1:500]) AND o.online AND o.seen_at >= v_alive;
    RETURN v_out;
  END IF;

  IF v_level IS NULL THEN
    RETURN jsonb_build_object('count', 0, 'matches', 0, 'more', false, 'open', true, 'players', '[]'::jsonb);
  END IF;

  IF COALESCE(public.feature_allowed_for('open_matchmaking', v_me), true) AND public.live_duel_open_student(v_me) THEN
    v_rating := COALESCE((SELECT r.rating FROM public.duel_ratings r WHERE r.student_id = v_me), 1000);
    WITH here AS MATERIALIZED (
      SELECT o.student_id AS id, o.busy, p.full_name, p.student_code, p.avatar_path, p.level, c.name AS centre_name,
             p.centre_id IS NOT DISTINCT FROM v_centre AS mate, COALESCE(r.rating, 1000) AS rating
        FROM public.online_students o
        JOIN public.profiles p ON p.id = o.student_id AND p.role = 'student' AND p.active
        LEFT JOIN public.centres c ON c.id = p.centre_id
        LEFT JOIN public.duel_ratings r ON r.student_id = o.student_id
       WHERE o.online AND o.seen_at >= v_alive AND o.student_id <> v_me
         AND (p.centre_id IS NULL OR c.status = 'active')
    ), found AS MATERIALIZED (
      SELECT h.* FROM here h
       WHERE v_search IS NULL OR strpos(lower(public.display_name_for(h.full_name, h.student_code)), v_search) > 0
    ), page AS (
      SELECT f.* FROM found f
       ORDER BY f.mate DESC, abs(f.rating - v_rating), f.id OFFSET v_skip LIMIT v_limit
    )
    SELECT jsonb_build_object(
             'count', (SELECT count(*) FROM here),
             'matches', (SELECT count(*) FROM found),
             'more', (SELECT count(*) FROM found) > v_skip + v_limit,
             'open', true,
             'players', COALESCE(jsonb_agg(jsonb_build_object(
               'id', x.id,
               'display_name', public.display_name_for(x.full_name, x.student_code),
               'avatar_path', public.avatar_visible(x.id, x.avatar_path),
               'centre_name', x.centre_name,
               'classmate', x.mate,
               'level', x.level,
               'rating', x.rating,
               'busy', x.busy) ORDER BY x.mate DESC, abs(x.rating - v_rating), x.id), '[]'::jsonb))
      INTO v_out
      FROM page x;
    RETURN v_out;
  END IF;

  -- Open matchmaking off: same level, own or opened centres, decided per pair.
  SELECT COALESCE(jsonb_agg(e.j || jsonb_build_object('busy', o.busy) ORDER BY b.part, e.n), '[]'::jsonb) INTO v_all
    FROM (SELECT q.part, array_agg(q.student_id) AS ids
            FROM (SELECT o.student_id, (row_number() OVER (ORDER BY (p.centre_id IS NOT DISTINCT FROM v_centre) DESC, o.student_id) - 1) / 300 AS part
                    FROM public.online_students o
                    JOIN public.profiles p ON p.id = o.student_id AND p.level = v_level
                   WHERE o.online AND o.seen_at >= v_alive AND o.student_id <> v_me) q
           GROUP BY q.part) b
    CROSS JOIN LATERAL jsonb_array_elements(public.live_duel_online_players(b.ids)) WITH ORDINALITY AS e(j, n)
    JOIN public.online_students o ON o.student_id = (e.j ->> 'id')::uuid;
  SELECT jsonb_build_object(
           'count', jsonb_array_length(v_all),
           'matches', count(*),
           'more', count(*) > v_skip + v_limit,
           'open', false,
           'players', COALESCE(jsonb_agg(f.j ORDER BY f.n) FILTER (WHERE f.n > v_skip AND f.n <= v_skip + v_limit), '[]'::jsonb))
    INTO v_out
    FROM (SELECT a.j, row_number() OVER (ORDER BY a.n) AS n
            FROM jsonb_array_elements(v_all) WITH ORDINALITY AS a(j, n)
           WHERE v_search IS NULL OR strpos(lower(a.j ->> 'display_name'), v_search) > 0) f;
  RETURN v_out;
END;
$function$;

REVOKE ALL ON FUNCTION public.duel_here(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.duel_online(uuid[], text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duel_here(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.duel_online(uuid[], text, integer, integer) TO authenticated;

-- duel-online: any signed-in user may listen, as on duel-lobby (ids only, names come from
-- duel_online). Only the database sends there.
DROP POLICY IF EXISTS live_duel_rt_read ON realtime.messages;
CREATE POLICY live_duel_rt_read ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.topic() = 'duel-user:' || auth.uid()::text
    OR realtime.topic() IN ('duel-lobby', 'duel-online')
    OR (realtime.topic() LIKE 'duel:%' AND public.live_duel_is_player(substr(realtime.topic(), 6), auth.uid()))
  );
