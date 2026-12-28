-- Rollback for 83_live_duel_try.sql.
-- Put the old website back first: the new page needs live_duel_try() and `digits`.
-- No scores change. The two columns stay; nothing else reads them.
BEGIN;

DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.live_duel_state(uuid)'::regprocedure);
BEGIN
  v_def := replace(v_def, $q$
    'digits', CASE WHEN v_started THEN (SELECT jsonb_agg(length(e.v) ORDER BY e.n)
      FROM public.live_duel_keys k, jsonb_array_elements_text(k.expected) WITH ORDINALITY e(v, n)
     WHERE k.duel_id = d.id) END,$q$, '');
  v_def := replace(v_def, $q$
      'position', public.live_duel_position(d.id, v_me),$q$, '');
  EXECUTE v_def;
END
$do$;

DROP FUNCTION IF EXISTS public.live_duel_try(uuid, integer, text);
DROP FUNCTION IF EXISTS public.live_duel_position(uuid, uuid);

COMMIT;
