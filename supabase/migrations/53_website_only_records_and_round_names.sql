-- Migration 53: highest records count website practice only; Jr.MCWC and Calling rounds names.
--
-- 1. Highest records (practice_highest_records) and personal bests (student_xp_events) count
--    only practice completed on the website. Offline-logged scores (results.source = 'typed':
--    typed by a student or teacher, imported, paper scores) stay stored and still show in the
--    student's history and staff reports as "Logged offline", but never count toward a record
--    or a best, even after a teacher verifies them.
--    - practice_highest_records: the Basics branch accepted `r.verified = true` (teacher-verified
--      typed rows). It now needs r.source = 'site' plus a submitted drill session. Flash, Elements
--      and Memoriad already required a submitted drill session.
--    - xp_from_result: offline rows still earn XP but can no longer set a personal best
--      (pb_score NULL, so no best and no +25 best bonus).
--    - Existing XP events from rows without proof of website practice lose their best markers
--      (pb_score, is_personal_best, first_best, prev_best_label). XP amounts are not changed.
-- 2. Display names: "Main round" becomes "Jr.MCWC" and "Oral round(s)" becomes "Calling round(s)"
--    in stored display text only (feature switch labels, journey stage titles, a badge
--    description, XP event labels). Keys, enum values, URLs and column names are unchanged.
--
-- Backups of everything replaced or updated go to schema backup_pre53 first.
-- Rollback: supabase/rollbacks/53_website_only_records_and_round_names_rollback.sql

-- ---------------------------------------------------------------------------
-- 0. Backups
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS backup_pre53;
REVOKE ALL ON SCHEMA backup_pre53 FROM PUBLIC;

CREATE TABLE IF NOT EXISTS backup_pre53.function_defs (
  signature text PRIMARY KEY,
  definition text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO backup_pre53.function_defs (signature, definition)
SELECT s, pg_get_functiondef(to_regprocedure(s))
  FROM unnest(ARRAY[
    'public.practice_highest_records(text,jsonb)',
    'public.xp_from_result(public.results,timestamp with time zone)',
    'public.xp_from_jmcwc(public.jmcwc_scores,timestamp with time zone)'
  ]) AS s
 WHERE to_regprocedure(s) IS NOT NULL
ON CONFLICT (signature) DO NOTHING;

CREATE TABLE IF NOT EXISTS backup_pre53.student_xp_events AS
SELECT e.id, e.label, e.pb_score, e.is_personal_best, e.first_best, e.prev_best_label
  FROM public.student_xp_events e
 WHERE (e.source = 'result'
        AND NOT EXISTS (SELECT 1 FROM public.results r WHERE r.id::text = e.source_id AND r.source = 'site'))
    OR e.label LIKE 'Main round%';

CREATE TABLE IF NOT EXISTS backup_pre53.feature_flags AS
SELECT key, label, description FROM public.feature_flags WHERE key IN ('excel_main_round', 'oral_rounds');

CREATE TABLE IF NOT EXISTS backup_pre53.journey_stages AS
SELECT level, ord, title FROM public.journey_stages
 WHERE title IN ('Excel-style main round', 'Oral set (checked)');

CREATE TABLE IF NOT EXISTS backup_pre53.badge_catalogue AS
SELECT key, description FROM public.badge_catalogue WHERE description ~* 'main round';

-- ---------------------------------------------------------------------------
-- 1a. practice_highest_records: Basics no longer accepts teacher-verified typed rows.
--     Patched in place so it keeps every other change made by earlier migrations.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_sig regprocedure := to_regprocedure('public.practice_highest_records(text,jsonb)');
  v_def text;
  v_old text := E'        AND (\n          r.verified = true\n          OR EXISTS (';
  v_new text := E'        AND r.source = ''site''\n        AND (\n          EXISTS (';
BEGIN
  IF v_sig IS NULL THEN
    RAISE NOTICE 'practice_highest_records not found; nothing to patch';
    RETURN;
  END IF;
  v_def := pg_get_functiondef(v_sig);
  IF position(v_old IN v_def) = 0 THEN
    IF position('r.verified = true' IN v_def) = 0 AND position('r.source = ''site''' IN v_def) > 0 THEN
      RAISE NOTICE 'practice_highest_records already website-only';
      RETURN;
    END IF;
    RAISE EXCEPTION 'practice_highest_records: Basics eligibility clause not found, patch by hand';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END;
$$;

-- ---------------------------------------------------------------------------
-- 1b. xp_from_result: offline rows earn XP but never set a personal best.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.xp_from_result(r public.results, p_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_name text;
  v_key text;
  v_label text;
  v_time numeric := r.time_seconds;
  v_timed boolean := false;
BEGIN
  IF NOT COALESCE(r.verified, false) OR COALESCE(r.total, 0) <= 0 OR r.correct IS NULL THEN
    RETURN;
  END IF;
  SELECT c.name INTO v_name FROM public.categories c WHERE c.id = r.category_id;
  v_name := COALESCE(v_name, 'Practice');

  IF r.source = 'site' AND COALESCE(r.practice_mode, 'timed') = 'timed' AND v_time IS NOT NULL THEN
    v_timed := true;
    v_key := 'cat:' || r.category_id || ':t' || round(v_time)::integer;
    v_label := v_name || ' · ' || CASE WHEN round(v_time) % 60 = 0
                                       THEN (round(v_time) / 60)::integer || ' min'
                                       ELSE round(v_time)::integer || ' s' END;
  ELSIF r.source = 'site' THEN
    v_key := 'cat:' || r.category_id || ':unlimited';
    v_label := v_name || ' · practice';
  ELSE
    v_key := 'cat:' || r.category_id || ':typed';
    v_label := v_name;
  END IF;

  PERFORM public.xp_award(
    r.student_id, 'result', r.id::text, v_key, v_label, r.correct, r.total,
    CASE WHEN v_timed THEN NULL ELSE v_time END,
    COALESCE(r.entry_date, public.today_ist()), false,
    -- Website practice only: offline-logged rows never set a personal best.
    CASE WHEN r.source = 'site' THEN r.correct::numeric END,
    r.correct || '/' || r.total || CASE WHEN v_time IS NOT NULL AND NOT v_timed
                                        THEN ' in ' || round(v_time)::integer || 's' ELSE '' END,
    p_at
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 1c. Existing XP events without proof of website practice stop counting as bests.
-- ---------------------------------------------------------------------------
UPDATE public.student_xp_events e
   SET pb_score = NULL, is_personal_best = false, first_best = false, prev_best_label = NULL
 WHERE e.source = 'result'
   AND NOT EXISTS (SELECT 1 FROM public.results r WHERE r.id::text = e.source_id AND r.source = 'site')
   AND (e.pb_score IS NOT NULL OR e.is_personal_best OR e.first_best OR e.prev_best_label IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 2. Display names
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.xp_from_jmcwc(sc public.jmcwc_scores, p_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_att record;
  v_cat text;
  v_attempted integer;
BEGIN
  SELECT a.student_id, a.group_key, a.category_key, a.active_ms INTO v_att
    FROM public.jmcwc_attempts a WHERE a.id = sc.attempt_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_attempted := COALESCE(sc.correct, 0) + COALESCE(sc.partial, 0) + COALESCE(sc.wrong, 0);
  IF v_attempted <= 0 THEN RETURN; END IF;

  IF v_att.category_key IS NOT NULL THEN
    SELECT c.label INTO v_cat FROM public.jmcwc_categories c WHERE c.key = v_att.category_key;
  END IF;

  PERFORM public.xp_award(
    v_att.student_id, 'jmcwc', sc.attempt_id::text,
    'jm:' || COALESCE(v_att.group_key, '?') || ':' || COALESCE(v_att.category_key, 'all'),
    'Jr.MCWC · ' || initcap(regexp_replace(COALESCE(v_att.group_key, ''), '([a-z])([0-9])', '\1 \2'))
      || COALESCE(' · ' || COALESCE(v_cat, v_att.category_key), ''),
    COALESCE(sc.correct, 0), v_attempted,
    CASE WHEN v_att.active_ms IS NOT NULL THEN round(v_att.active_ms / 1000.0) END,
    (COALESCE(sc.created_at, now()) AT TIME ZONE 'Asia/Kolkata')::date, true,
    sc.marks, COALESCE(sc.marks::text, '0') || ' marks', p_at
  );
END;
$function$;

UPDATE public.student_xp_events
   SET label = 'Jr.MCWC' || substr(label, length('Main round') + 1)
 WHERE label LIKE 'Main round%';

UPDATE public.feature_flags
   SET label = 'Excel-style Jr.MCWC', description = 'Online Jr.MCWC practice (the Excel-style paper).'
 WHERE key = 'excel_main_round';
UPDATE public.feature_flags
   SET label = 'Calling rounds', description = 'Calling round practice.'
 WHERE key = 'oral_rounds';

UPDATE public.journey_stages SET title = 'Excel-style Jr.MCWC' WHERE title = 'Excel-style main round';
UPDATE public.journey_stages SET title = 'Calling set (checked)' WHERE title = 'Oral set (checked)';

UPDATE public.badge_catalogue
   SET description = regexp_replace(description, '\mmain round\M', 'Jr.MCWC', 'gi')
 WHERE description ~* '\mmain round\M';
