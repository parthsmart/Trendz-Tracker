-- 83_live_duel_try.sql
--
-- Live duels without Enter, and no way past a wrong answer (Parth, 2026-12-28).
--
--   1. live_duel_try(): marks one try. A right answer opens the next question. A wrong
--      one keeps the same question and closes the box for one second, so that guessing
--      1, 2, 3... is slower than working the sum out. A wrong try still counts in
--      `attempted`, which keeps accuracy, XP and "nobody played" as they were.
--      Only right answers get a row in live_duel_answers, so a run replays as a ghost.
--   2. live_duel_state() also returns `digits` (how long each answer is, never the answer),
--      so the page knows when to check, and me.position (the question I am on).
--
-- live_duel_answer() is not changed: the Android app and pages opened before the release
-- keep using it, also against somebody on the new page.
--
-- Apply before releasing the website. Safe to run twice. Adds two empty columns; no old
-- row changes. Rollback: supabase/rollbacks/83_live_duel_try_rollback.sql

BEGIN;

ALTER TABLE public.live_duels ADD COLUMN IF NOT EXISTS a_last_wrong_at timestamptz;
ALTER TABLE public.live_duels ADD COLUMN IF NOT EXISTS b_last_wrong_at timestamptz;

-- The question a player is on: one past the last one they answered.
CREATE OR REPLACE FUNCTION public.live_duel_position(p_duel uuid, p_student uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(max(q_index) + 1, 0)::integer FROM public.live_duel_answers
   WHERE duel_id = p_duel AND student_id = p_student;
$function$;

CREATE OR REPLACE FUNCTION public.live_duel_try(p_duel uuid, p_index integer, p_answer text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  d public.live_duels%ROWTYPE;
  v_side text;
  v_position integer;
  v_last_wrong timestamptz;
  v_ms integer;
  v_expected text;
  v_pool integer;
  v_ok boolean;
  v_correct integer;
  v_attempted integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO d FROM public.live_duels WHERE id = p_duel FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
  v_side := CASE WHEN d.a_id = v_me THEN 'a' WHEN d.b_id = v_me THEN 'b' END;
  IF v_side IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
  IF d.status <> 'live' OR d.start_at IS NULL OR now() < d.start_at THEN
    RETURN jsonb_build_object('ok', false, 'code', CASE WHEN d.status = 'live' THEN 'NOT_STARTED' ELSE 'TIME_UP' END);
  END IF;
  IF now() > d.end_at + interval '2 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TIME_UP');
  END IF;
  v_position := public.live_duel_position(d.id, v_me);
  IF p_index IS NULL OR p_index <> v_position THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OUT_OF_ORDER', 'position', v_position);
  END IF;
  SELECT k.expected ->> p_index, jsonb_array_length(k.expected) INTO v_expected, v_pool
    FROM public.live_duel_keys k WHERE k.duel_id = d.id;
  IF v_pool IS NULL OR p_index >= v_pool THEN
    RETURN jsonb_build_object('ok', false, 'code', 'POOL_DONE');
  END IF;
  IF length(COALESCE(p_answer, '')) > 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_ANSWER');
  END IF;
  v_ms := LEAST(d.seconds * 1000, GREATEST(0, floor(extract(epoch FROM (now() - d.start_at)) * 1000)::integer));
  IF v_ms < (p_index + 1) * 250 THEN
    UPDATE public.live_duels SET flagged = true WHERE id = d.id;
    RETURN jsonb_build_object('ok', false, 'code', 'TOO_FAST');
  END IF;
  v_last_wrong := CASE v_side WHEN 'a' THEN d.a_last_wrong_at ELSE d.b_last_wrong_at END;
  IF now() < v_last_wrong + interval '1 second' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WAIT');
  END IF;

  v_ok := public.live_duel_grade(p_answer, v_expected);
  IF v_ok THEN
    INSERT INTO public.live_duel_answers (duel_id, student_id, q_index, answer, correct, ms)
      VALUES (d.id, v_me, p_index, p_answer, true, v_ms);
  END IF;
  IF v_side = 'a' THEN
    UPDATE public.live_duels
       SET a_attempted = a_attempted + 1, a_correct = a_correct + v_ok::int,
           a_last_correct_ms = CASE WHEN v_ok THEN v_ms ELSE a_last_correct_ms END,
           a_last_wrong_at = CASE WHEN v_ok THEN a_last_wrong_at ELSE now() END
     WHERE id = d.id RETURNING a_correct, a_attempted INTO v_correct, v_attempted;
  ELSE
    UPDATE public.live_duels
       SET b_attempted = b_attempted + 1, b_correct = b_correct + v_ok::int,
           b_last_correct_ms = CASE WHEN v_ok THEN v_ms ELSE b_last_correct_ms END,
           b_last_wrong_at = CASE WHEN v_ok THEN b_last_wrong_at ELSE now() END
     WHERE id = d.id RETURNING b_correct, b_attempted INTO v_correct, v_attempted;
  END IF;
  PERFORM public.live_duel_send('duel:' || d.id, 'progress',
    jsonb_build_object('side', v_side, 'correct', v_correct, 'attempted', v_attempted));
  RETURN jsonb_build_object('ok', true, 'correct', v_ok, 'my_correct', v_correct,
    'my_attempted', v_attempted, 'position', p_index + v_ok::int);
END;
$function$;

REVOKE ALL ON FUNCTION public.live_duel_position(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.live_duel_try(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.live_duel_try(uuid, integer, text) TO authenticated;

-- Two additions to live_duel_state(). The live function is edited in place, so nothing
-- else in it can be undone by an older copy.
DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.live_duel_state(uuid)'::regprocedure);
  v_questions text := $q$'questions', CASE WHEN v_started THEN d.questions END,$q$;
  v_me text := $q$'me', jsonb_build_object($q$;
BEGIN
  IF position('live_duel_position' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_questions IN v_def) = 0 OR position(v_me IN v_def) = 0 THEN
    RAISE EXCEPTION 'live_duel_state() is not the version this migration expects.';
  END IF;
  v_def := replace(v_def, v_questions, v_questions || $q$
    'digits', CASE WHEN v_started THEN (SELECT jsonb_agg(length(e.v) ORDER BY e.n)
      FROM public.live_duel_keys k, jsonb_array_elements_text(k.expected) WITH ORDINALITY e(v, n)
     WHERE k.duel_id = d.id) END,$q$);
  v_def := replace(v_def, v_me, v_me || $q$
      'position', public.live_duel_position(d.id, v_me),$q$);
  EXECUTE v_def;
END
$do$;

COMMIT;
