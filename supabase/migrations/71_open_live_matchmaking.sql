-- 71_open_live_matchmaking.sql
-- Live duel quick match ("Find an opponent") is open to every student of every
-- level and every centre, and pairs players by duel rating (Elo), like Matiks.
--
-- Before this, quick match only paired two students at the same level, and a
-- student of another centre only when both centres had opened duels to each
-- other (migration 43). Questions already follow the players' rating tier
-- ("Mixed ★1..5", shared/liveDuel.js), so level no longer decides difficulty.
--
--   Switch open_matchmaking (Play group, starts 'everyone'):
--     everyone    quick match pairs any two active students who are shown on
--                 leaderboards, in active centres, at any level; closest rating
--                 first, the rating window widens while they wait.
--     off         back to the old rule: same level, same centre or open centres.
--
--   live_duel_matchable(a, b)        live_duel_pairable(a, b), or (switch on and
--                                    both are active, leaderboard-visible students
--                                    of active centres).
--   live_duel_matchable_ids(me, ids) the ids that quick match may pair with me.
--   live_duel_claim_pair(a, b)       now checks live_duel_matchable.
--
-- Unchanged: the lobby list and direct challenges (live_invite / live_duel_respond)
-- still follow migration 43 (same centre or opened centres, same level). Blocks
-- still apply (api/_socialBlocks.js). Ghost runs stay at the student's level.
-- No table changes and no data changes.
-- Rollback: supabase/rollbacks/71_open_live_matchmaking_rollback.sql

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('open_matchmaking', 'Open matchmaking', 'Play',
   'Find an opponent pairs students of every level and every centre by duel rating. Off: same level, own centre (or opened centres) only.',
   'everyone', 16)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label,
      group_name = EXCLUDED.group_name,
      description = EXCLUDED.description,
      sort_order = EXCLUDED.sort_order;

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

CREATE OR REPLACE FUNCTION public.live_duel_matchable(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p_a IS NOT NULL AND p_b IS NOT NULL AND p_a <> p_b
     AND (
       public.live_duel_pairable(p_a, p_b)
       OR (COALESCE(public.feature_allowed_for('open_matchmaking', p_a), true)
           AND COALESCE(public.feature_allowed_for('open_matchmaking', p_b), true)
           AND public.live_duel_open_student(p_a)
           AND public.live_duel_open_student(p_b))
     );
$function$;

CREATE OR REPLACE FUNCTION public.live_duel_matchable_ids(p_me uuid, p_ids uuid[])
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(array_agg(o.id ORDER BY o.id), '{}'::uuid[])
    FROM (SELECT DISTINCT u AS id FROM unnest(p_ids[1:300]) AS u) o
   WHERE public.live_duel_matchable(p_me, o.id);
$function$;

CREATE OR REPLACE FUNCTION public.live_duel_claim_pair(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n integer;
BEGIN
  IF NOT public.live_duel_matchable(p_a, p_b) THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.live_duel_queue WHERE student_id IN (p_a, p_b) ORDER BY student_id FOR UPDATE;
  IF (SELECT count(*) FROM public.live_duel_queue WHERE student_id IN (p_a, p_b)) <> 2 THEN
    RETURN false;
  END IF;
  DELETE FROM public.live_duel_queue WHERE student_id IN (p_a, p_b);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 2;
END;
$function$;

REVOKE ALL ON FUNCTION public.live_duel_open_student(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.live_duel_matchable(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.live_duel_matchable_ids(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.live_duel_claim_pair(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.live_duel_open_student(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.live_duel_matchable(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.live_duel_matchable_ids(uuid, uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.live_duel_claim_pair(uuid, uuid) TO service_role;
