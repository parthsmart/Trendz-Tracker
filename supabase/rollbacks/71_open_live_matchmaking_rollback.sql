-- Rollback for 71_open_live_matchmaking.sql: quick match goes back to migration 43
-- (live_duel_pairable: same centre, or both centres opened to each other). The API
-- falls back to live_duel_pairable_ids and same-level pairing when
-- live_duel_matchable_ids is missing. The open_matchmaking switch row is removed.

CREATE OR REPLACE FUNCTION public.live_duel_claim_pair(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n integer;
BEGIN
  IF NOT public.live_duel_pairable(p_a, p_b) THEN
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

DROP FUNCTION IF EXISTS public.live_duel_matchable_ids(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.live_duel_matchable(uuid, uuid);
DROP FUNCTION IF EXISTS public.live_duel_open_student(uuid);
DELETE FROM public.feature_flags WHERE key = 'open_matchmaking';
