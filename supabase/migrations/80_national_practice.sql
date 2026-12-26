-- 80: National Competition practice (pages/national.html).
--
--   * Scores go into simple_practice_results under their own keys, nat_<level>_<paper>, so
--     the "has this student practised?" checks (auto-pause, practice pulse) already see them.
--   * Two new columns, NULL on every older row: set_no (1 to 14) and skipped (left blank).
--     For these rows `total` is the number of ANSWERED questions: a blank is never wrong.
--   * national_practice_log() is the only way to write them. answered + skipped must be the
--     size of that paper (national_paper_size, the same numbers as js/nationalPractice.js).
--   * No XP, no leaderboard: the browser marks the sheet, like Simple practice.
--   * Switch `national_practice` starts at "Only me".
--
-- simple_practice_log() is not changed: it still accepts only the Simple keys.
-- Backup before applying to prod: backup_pre80.simple_practice_results.
-- Safe to run twice. Rollback: supabase/rollbacks/80_national_practice_rollback.sql

BEGIN;

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('national_practice', 'National Competition practice', 'Practice',
   'Competition papers for every level, laid out like the printed paper, 4 minutes each. Blank answers are not counted as wrong.', 'owner_only', 56)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

ALTER TABLE public.simple_practice_results
  ADD COLUMN IF NOT EXISTS set_no smallint,
  ADD COLUMN IF NOT EXISTS skipped integer;

ALTER TABLE public.simple_practice_results DROP CONSTRAINT IF EXISTS simple_practice_activity_check;
ALTER TABLE public.simple_practice_results ADD CONSTRAINT simple_practice_activity_check CHECK (
  activity_key = ANY (ARRAY[
    'simple_1d4r', 'simple_2d2r', 'simple_3d2r',
    'table_2', 'table_3', 'table_4', 'table_5', 'table_6', 'table_7', 'table_8', 'table_9',
    'mix_2_5', 'mix_2_9',
    'div_table_2', 'div_table_3', 'div_table_4', 'div_table_5',
    'div_table_6', 'div_table_7', 'div_table_8', 'div_table_9',
    'div_mix_2_5', 'div_mix_2_9'
  ])
  OR (activity_key ~ '^nat_(ka1|bud|l[1-6])_[123]$'
      AND set_no BETWEEN 1 AND 14 AND skipped >= 0 AND set_no IS NOT NULL AND skipped IS NOT NULL)
);

-- Questions in each paper: "Ques Breakup to National Competition 2026".
CREATE OR REPLACE FUNCTION public.national_paper_size(p_key text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT s.size FROM (VALUES
    ('nat_ka1_1', 200), ('nat_ka1_2', 200), ('nat_ka1_3', 200),
    ('nat_bud_1', 300), ('nat_bud_2', 400), ('nat_bud_3', 400),
    ('nat_l1_1', 300), ('nat_l1_2', 400), ('nat_l1_3', 400),
    ('nat_l2_1', 160), ('nat_l2_2', 200), ('nat_l2_3', 400),
    ('nat_l3_1', 160), ('nat_l3_2', 200), ('nat_l3_3', 400),
    ('nat_l4_1', 160), ('nat_l4_2', 200), ('nat_l4_3', 200),
    ('nat_l5_1', 160), ('nat_l5_2', 140), ('nat_l5_3', 200),
    ('nat_l6_1', 160), ('nat_l6_2', 140), ('nat_l6_3', 120)
  ) AS s(key, size) WHERE s.key = p_key;
$$;

CREATE OR REPLACE FUNCTION public.national_practice_log(
  p_key text,
  p_set integer,
  p_correct integer,
  p_answered integer,
  p_skipped integer,
  p_time_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile RECORD;
  v_size integer := public.national_paper_size(p_key);
  v_row public.simple_practice_results;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT COALESCE(public.feature_allowed('national_practice'), false) THEN
    RAISE EXCEPTION 'This feature is switched off for now.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.active
     OR (v_profile.role <> 'student'
         AND NOT (public.is_practising_staff(v_uid) AND COALESCE(public.feature_allowed('staff_practice'), false))) THEN
    RAISE EXCEPTION 'Only active students can save scores.' USING ERRCODE = '42501';
  END IF;

  IF v_size IS NULL THEN
    RAISE EXCEPTION 'Unknown National Competition paper.';
  END IF;
  IF p_set IS NULL OR p_set < 1 OR p_set > 14 THEN
    RAISE EXCEPTION 'Set must be from 1 to 14.';
  END IF;
  IF p_answered IS NULL OR p_answered < 1 OR p_skipped IS NULL OR p_skipped < 0 OR p_answered + p_skipped <> v_size THEN
    RAISE EXCEPTION 'The number of questions does not match this paper.';
  END IF;
  IF p_correct IS NULL OR p_correct < 0 OR p_correct > p_answered THEN
    RAISE EXCEPTION 'Correct must be between 0 and the number of answers.';
  END IF;
  IF p_time_seconds IS NULL OR p_time_seconds < 0 OR p_time_seconds > 240 THEN
    RAISE EXCEPTION 'Time must be between 0 and 4 minutes.';
  END IF;
  IF (SELECT count(*) FROM public.simple_practice_results
       WHERE student_id = v_uid AND created_at > now() - interval '1 hour') >= 120 THEN
    RAISE EXCEPTION 'Too many scores saved. Please wait a little.';
  END IF;

  INSERT INTO public.simple_practice_results
    (student_id, activity_key, source, correct, total, skipped, set_no, time_seconds, practiced_on)
  VALUES
    (v_uid, p_key, 'online', p_correct, p_answered, p_skipped, p_set, p_time_seconds,
     (now() AT TIME ZONE 'Asia/Kolkata')::date)
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.national_paper_size(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.national_practice_log(text, integer, integer, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.national_practice_log(text, integer, integer, integer, integer, integer) TO authenticated;

COMMIT;
