-- Phase 64: Division on the Simple page.
--
--   * Ten new Simple activities, the multiplication tables turned round:
--     div_table_2 .. div_table_9 (one divisor), div_mix_2_5 and div_mix_2_9 (mixed).
--     Questions come from the multiplication facts (n x 1 .. n x 10), so every answer
--     is a whole number. The student picks the format on the page ("18 / 2 = _" or
--     "2 x _ = 18"); the format is not stored, scores are saved per activity.
--   * simple_practice_results.activity_key check and simple_practice_log accept the
--     new keys. The function body is the live production definition (2026-12-12) with
--     only the key list changed.
--   * Practice access: students and levels whose simple_practice rule already allows
--     every one of the 13 old activities also get the 10 division activities, so
--     "full Simple access" stays full. Narrower rules are left alone (teachers can tick
--     Division in the access editor). A missing rule already means full access.
--
-- Backup before applying to prod: backup_pre64.student_practice_access.
-- Rollback: supabase/rollbacks/64_simple_division_rollback.sql

BEGIN;

ALTER TABLE public.simple_practice_results DROP CONSTRAINT IF EXISTS simple_practice_activity_check;
ALTER TABLE public.simple_practice_results ADD CONSTRAINT simple_practice_activity_check CHECK (activity_key = ANY (ARRAY[
    'simple_1d4r', 'simple_2d2r', 'simple_3d2r',
    'table_2', 'table_3', 'table_4', 'table_5', 'table_6', 'table_7', 'table_8', 'table_9',
    'mix_2_5', 'mix_2_9',
    'div_table_2', 'div_table_3', 'div_table_4', 'div_table_5',
    'div_table_6', 'div_table_7', 'div_table_8', 'div_table_9',
    'div_mix_2_5', 'div_mix_2_9'
]));

CREATE OR REPLACE FUNCTION public.simple_practice_log(
  p_activity_key text,
  p_source text,
  p_correct integer,
  p_total integer,
  p_time_seconds integer DEFAULT NULL,
  p_practiced_on date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile RECORD;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_day date := COALESCE(p_practiced_on, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_key text := lower(trim(COALESCE(p_activity_key, '')));
  v_access jsonb;
  v_rule jsonb;
  v_row public.simple_practice_results;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.active OR v_profile.role <> 'student' THEN
    RAISE EXCEPTION 'Only active students can save Simple scores.' USING ERRCODE = '42501';
  END IF;

  IF p_source IS NULL OR p_source NOT IN ('online', 'offline') THEN
    RAISE EXCEPTION 'Unknown entry type.';
  END IF;
  IF v_key NOT IN (
    'simple_1d4r', 'simple_2d2r', 'simple_3d2r',
    'table_2', 'table_3', 'table_4', 'table_5', 'table_6', 'table_7', 'table_8', 'table_9',
    'mix_2_5', 'mix_2_9',
    'div_table_2', 'div_table_3', 'div_table_4', 'div_table_5',
    'div_table_6', 'div_table_7', 'div_table_8', 'div_table_9',
    'div_mix_2_5', 'div_mix_2_9'
  ) THEN
    RAISE EXCEPTION 'Unknown Simple activity.';
  END IF;
  IF p_total IS NULL OR p_total < 1 OR p_total > 1000 THEN
    RAISE EXCEPTION 'Questions must be a whole number from 1 to 1000.';
  END IF;
  IF p_correct IS NULL OR p_correct < 0 OR p_correct > p_total THEN
    RAISE EXCEPTION 'Correct must be between 0 and the number of questions.';
  END IF;
  IF p_time_seconds IS NOT NULL AND (p_time_seconds < 0 OR p_time_seconds > 14400) THEN
    RAISE EXCEPTION 'Time must be between 0 seconds and 4 hours.';
  END IF;
  IF v_day > v_today THEN
    RAISE EXCEPTION 'The date cannot be in the future.';
  END IF;
  IF v_day < v_today - 7 THEN
    RAISE EXCEPTION 'You can log practice from the last 7 days only.';
  END IF;

  IF (SELECT count(*) FROM public.simple_practice_results
       WHERE student_id = v_uid AND created_at > now() - interval '1 hour') >= 120 THEN
    RAISE EXCEPTION 'Too many scores saved. Please wait a little.';
  END IF;

  -- Practice access: a missing simple_practice key means full access.
  v_access := public.get_student_effective_access(v_uid);
  IF v_access IS NULL OR (v_access ->> 'ok')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'Practice access lookup failed. Please try again.' USING ERRCODE = '53000';
  END IF;
  v_rule := v_access -> 'settings' -> 'simple_practice';
  IF v_rule IS NOT NULL AND jsonb_typeof(v_rule) = 'object' THEN
    IF v_rule ->> 'allowed' = 'false' THEN
      RAISE EXCEPTION 'Simple practice is not turned on for you.' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(v_rule -> 'activities') = 'array' AND NOT ((v_rule -> 'activities') ? v_key) THEN
      RAISE EXCEPTION 'This activity is not turned on for you.' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.simple_practice_results
    (student_id, activity_key, source, correct, total, time_seconds, practiced_on)
  VALUES
    (v_uid, v_key, p_source, p_correct, p_total, p_time_seconds, v_day)
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.simple_practice_log(text, text, integer, integer, integer, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.simple_practice_log(text, text, integer, integer, integer, date) TO authenticated;

UPDATE public.student_practice_access
   SET settings = jsonb_set(
         settings,
         '{simple_practice,activities}',
         (settings -> 'simple_practice' -> 'activities') || to_jsonb(ARRAY[
    'div_table_2', 'div_table_3', 'div_table_4', 'div_table_5',
    'div_table_6', 'div_table_7', 'div_table_8', 'div_table_9',
    'div_mix_2_5', 'div_mix_2_9'
         ]::text[])
       ),
       updated_at = now()
 WHERE jsonb_typeof(settings -> 'simple_practice' -> 'activities') = 'array'
   AND (settings -> 'simple_practice' -> 'activities') ?& ARRAY[
    'simple_1d4r', 'simple_2d2r', 'simple_3d2r',
    'table_2', 'table_3', 'table_4', 'table_5', 'table_6', 'table_7', 'table_8', 'table_9',
    'mix_2_5', 'mix_2_9'
       ]
   AND NOT ((settings -> 'simple_practice' -> 'activities') ? 'div_table_2');

COMMIT;
