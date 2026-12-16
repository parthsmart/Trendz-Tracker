-- 70: Teachers and above practise for themselves; only the Streak leaderboard shows them.
--
--   * Teachers, centre heads, vice heads, directors and owners can use every practice mode
--     (Basics, Flash Anzan, Elements, Memoriad, Calling rounds, Simple, Rush, Abacus) with
--     full access: get_student_effective_access() gives staff the default full access
--     instead of their level's student preset.
--   * Their practice counts ONLY for the Streak board of leaderboard(): no XP (so no
--     badges, leagues, coins or feed posts), no fair-play reviews, and their streak is
--     plain practice days (student daily to-do tasks never apply to staff).
--   * leaderboard() gains a staff_role column ('teacher', 'centre_head', ...; NULL for
--     students). On the Streak board, active and visible staff of the caller's centre
--     (owners and directors on every centre) appear on every level's board.
--   * simple_practice_log() accepts staff.
--   * Switch `staff_practice` (everyone): off hides the staff practice link, refuses staff
--     API practice and takes staff off the Streak board.
-- Safe to run twice. Rollback: supabase/rollbacks/70_staff_practice_rollback.sql

-- 1. Switch -------------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('staff_practice', 'Staff practice', 'Practice',
   'Teachers, heads and owners practise every mode for themselves. Their practice days show on the Streak leaderboard only.', 'everyone', 55)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- 2. Who counts as practising staff ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_practising_staff(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((SELECT p.role IN ('teacher', 'centre_head', 'vice_centre_head', 'owner', 'director', 'admin')
                     FROM public.profiles p WHERE p.id = p_user), false)
$function$;

REVOKE ALL ON FUNCTION public.is_practising_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_practising_staff(uuid) TO authenticated, service_role;

-- 3. Practice access: staff get full access ------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_student_effective_access(p_student_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_caller UUID := auth.uid();
  v_role TEXT := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.role(), ''),
    NULLIF(current_setting('role', true), ''),
    ''
  );
  v_is_service_role BOOLEAN := (v_role = 'service_role');
  v_student_level TEXT;
  v_override_record RECORD;
  v_level_record RECORD;
  v_is_eligible BOOLEAN := false;
BEGIN
  -- Caller authorization check:
  -- Allowed:
  -- 1. Explicitly trusted server role: v_is_service_role
  -- 2. Student themselves: v_caller = p_student_id
  -- 3. Admin: public.is_admin()
  -- 4. Authorized assigned teacher: public.is_teacher(v_caller) AND public.is_teacher_assigned_to_student(v_caller, p_student_id) AND public.has_teacher_permission(v_caller, 'manage_tasks')
  IF v_is_service_role THEN
    NULL;
  ELSIF v_caller IS NULL THEN
    RAISE EXCEPTION 'Access denied: Missing caller identification.'
      USING ERRCODE = '42501';
  ELSIF v_caller = p_student_id THEN
    -- Student reading own access
    NULL;
  ELSIF public.is_admin() THEN
    -- Admin reading any student access
    NULL;
  ELSIF public.is_teacher(v_caller) AND public.is_teacher_assigned_to_student(v_caller, p_student_id) AND public.has_teacher_permission(v_caller, 'manage_tasks') THEN
    -- Authorized assigned teacher reading student access
    NULL;
  ELSE
    RAISE EXCEPTION 'Access denied: You are not authorized to view practice access for this student.'
      USING ERRCODE = '42501';
  END IF;
  -- 1. Fetch student's profile level
  SELECT level INTO v_student_level
  FROM public.profiles
  WHERE id = p_student_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Student profile not found.'
    );
  END IF;

  -- 1b. Staff practising for themselves (migration 70): full access, never a level preset.
  IF public.is_practising_staff(p_student_id) THEN
    RETURN jsonb_build_object(
      'ok', true,
      'student_id', p_student_id,
      'level', COALESCE(v_student_level, ''),
      'scope', 'staff',
      'source_label', 'Staff (Full access)',
      'has_override', false,
      'settings', jsonb_build_object(
        'basics', jsonb_build_object('all', true, 'categories', '[]'::jsonb),
        'elements', jsonb_build_object('all', true, 'drills', '[]'::jsonb),
        'flash', jsonb_build_object('allowed', true),
        'memoriad', jsonb_build_object('all', true, 'modules', '[]'::jsonb, 'calendar_variants', jsonb_build_array(25, 50, 75, 100, 125)),
        'main_round', jsonb_build_object('all', true, 'categories', '[]'::jsonb)
      ),
      'main_round_eligible', false,
      'updated_at', null
    );
  END IF;

  -- 2. Check competition eligibility (jmcwc_assignments or competition settings)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'jmcwc_assignments') THEN
    SELECT EXISTS (
      SELECT 1 FROM public.jmcwc_assignments WHERE student_id = p_student_id
    ) INTO v_is_eligible;
  END IF;

  -- 3. Check for student override
  SELECT * INTO v_override_record
  FROM public.student_practice_access
  WHERE scope = 'student' AND student_id = p_student_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'student_id', p_student_id,
      'level', COALESCE(v_student_level, ''),
      'scope', 'student',
      'source_label', 'Student override',
      'has_override', true,
      'settings', v_override_record.settings,
      'main_round_eligible', v_is_eligible,
      'updated_at', v_override_record.updated_at
    );
  END IF;

  -- 4. Check for level default
  IF v_student_level IS NOT NULL AND trim(v_student_level) <> '' THEN
    SELECT * INTO v_level_record
    FROM public.student_practice_access
    WHERE scope = 'level' AND lower(trim(level)) = lower(trim(v_student_level))
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'ok', true,
        'student_id', p_student_id,
        'level', v_student_level,
        'scope', 'level',
        'source_label', 'From ' || v_student_level,
        'has_override', false,
        'settings', v_level_record.settings,
        'main_round_eligible', v_is_eligible,
        'updated_at', v_level_record.updated_at
      );
    END IF;
  END IF;

  -- 5. Fallback: Default full access (preserve current access until staff save a rule)
  RETURN jsonb_build_object(
    'ok', true,
    'student_id', p_student_id,
    'level', COALESCE(v_student_level, ''),
    'scope', 'default',
    'source_label', CASE
      WHEN v_student_level IS NOT NULL AND trim(v_student_level) <> '' THEN 'From ' || v_student_level || ' (Default)'
      ELSE 'Default (Full access)'
    END,
    'has_override', false,
    'settings', jsonb_build_object(
      'basics', jsonb_build_object('all', true, 'categories', '[]'::jsonb),
      'elements', jsonb_build_object('all', true, 'drills', '[]'::jsonb),
      'flash', jsonb_build_object('allowed', true),
      'memoriad', jsonb_build_object('all', true, 'modules', '[]'::jsonb, 'calendar_variants', jsonb_build_array(25, 50, 75, 100, 125)),
      'main_round', jsonb_build_object('all', true, 'categories', '[]'::jsonb)
    ),
    'main_round_eligible', v_is_eligible,
    'updated_at', null
  );
END;
$function$;

-- 4. Streak: a staff day counts when they practised (no student to-do tasks) ---------------
CREATE OR REPLACE FUNCTION public.streak_day_counts(p_student uuid, p_day date, p_has_practice boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_start DATE;
  v_log RECORD;
  v_total INTEGER;
  v_done INTEGER;
BEGIN
  IF p_student IS NULL OR p_day IS NULL THEN
    RETURN false;
  END IF;

  -- Staff (migration 70): any practice that day counts.
  IF public.is_practising_staff(p_student) THEN
    RETURN COALESCE(p_has_practice, false);
  END IF;

  SELECT cs.value::DATE INTO v_start
    FROM public.competition_settings cs WHERE cs.key = 'todo_streak_start';

  -- Before the daily-todo rule start date, any practice counts
  IF v_start IS NULL OR p_day < v_start THEN
    RETURN COALESCE(p_has_practice, false);
  END IF;

  -- Past days on or after todo_streak_start MUST use stored daily_todo_log.
  -- We do NOT infer historical assignments from current state for unlogged past days.
  IF p_day < public.today_ist() THEN
    SELECT l.tasks_total, l.all_done INTO v_log
      FROM public.daily_todo_log l
     WHERE l.student_id = p_student AND l.day = p_day;
    IF FOUND THEN
      IF v_log.tasks_total = 0 THEN
        RETURN COALESCE(p_has_practice, false);
      END IF;
      RETURN COALESCE(v_log.all_done, false);
    END IF;

    -- Unlogged past day on or after todo_streak_start: return false rather than
    -- inferring historical assignments from current task/profile state.
    RETURN false;
  END IF;

  -- For today: evaluate current required tasks
  SELECT count(*)::INTEGER,
         (count(*) FILTER (WHERE x.done))::INTEGER
    INTO v_total, v_done
    FROM public._todo_status_on_internal(p_student, p_day) x;

  -- If student has active required tasks, ALL must be completed
  IF v_total > 0 THEN
    RETURN (v_done = v_total);
  END IF;

  -- If no tasks are assigned, fall back to whether student practiced that day
  RETURN COALESCE(p_has_practice, false);
END;
$function$;

-- 5. No XP for staff practice (so no badges, leagues, coins or feed posts) -----------------
CREATE OR REPLACE FUNCTION public.trg_xp_results()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.student_xp_events WHERE source = 'result' AND source_id = OLD.id::text;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.verified IS NOT DISTINCT FROM OLD.verified
       AND NEW.correct IS NOT DISTINCT FROM OLD.correct
       AND NEW.total IS NOT DISTINCT FROM OLD.total
       AND NEW.time_seconds IS NOT DISTINCT FROM OLD.time_seconds
       AND NEW.category_id IS NOT DISTINCT FROM OLD.category_id
       AND NEW.entry_date IS NOT DISTINCT FROM OLD.entry_date
       AND NEW.student_id IS NOT DISTINCT FROM OLD.student_id THEN
      RETURN NEW;
    END IF;
    DELETE FROM public.student_xp_events WHERE source = 'result' AND source_id = OLD.id::text;
  END IF;
  -- Staff practice (migration 70) counts for the Streak board only.
  IF public.is_practising_staff(NEW.student_id) THEN
    RETURN NEW;
  END IF;
  PERFORM public.xp_from_result(NEW, now());
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- XP must never block saving a score.
  RAISE WARNING 'xp award skipped for result %: %', COALESCE(NEW.id, OLD.id), SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_xp_activity_results()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.student_xp_events WHERE source = 'activity' AND source_id = OLD.id::text;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.correct IS NOT DISTINCT FROM OLD.correct
       AND NEW.total IS NOT DISTINCT FROM OLD.total
       AND NEW.settings IS NOT DISTINCT FROM OLD.settings
       AND NEW.student_id IS NOT DISTINCT FROM OLD.student_id THEN
      RETURN NEW;
    END IF;
    DELETE FROM public.student_xp_events WHERE source = 'activity' AND source_id = OLD.id::text;
  END IF;
  -- Staff practice (migration 70) counts for the Streak board only.
  IF public.is_practising_staff(NEW.student_id) THEN
    RETURN NEW;
  END IF;
  PERFORM public.xp_from_activity(NEW, now());
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'xp award skipped for activity %: %', COALESCE(NEW.id, OLD.id), SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

-- 6. No fair-play reviews for staff practice ------------------------------------------------
CREATE OR REPLACE FUNCTION public.fair_play_results_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_browser boolean := current_user IN ('authenticated', 'anon');
  v_self boolean := v_browser AND auth.uid() IS NOT NULL AND auth.uid() = NEW.student_id;
  v_kind text;
  v_section text;
  v_recent integer;
BEGIN
  IF v_browser THEN
    IF TG_OP = 'INSERT' THEN
      NEW.fair_play_status := NULL;
    ELSE
      NEW.fair_play_status := OLD.fair_play_status;
    END IF;
  END IF;

  IF NOT v_self OR COALESCE(NEW.source, '') = 'site' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT count(*) INTO v_recent FROM public.results
     WHERE student_id = NEW.student_id AND created_at > now() - interval '1 hour';
    IF v_recent >= 300 THEN
      RAISE EXCEPTION 'You have saved a lot of scores in the last hour. Please wait a little and try again.'
        USING ERRCODE = 'P0001', HINT = 'rate_limited';
    END IF;
  ELSIF NEW.correct IS NOT DISTINCT FROM OLD.correct AND NEW.total IS NOT DISTINCT FROM OLD.total
        AND NEW.time_seconds IS NOT DISTINCT FROM OLD.time_seconds THEN
    RETURN NEW;
  END IF;

  -- Staff practice (migration 70) is never sent for review.
  IF public.is_practising_staff(NEW.student_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.fair_play_status = 'voided' THEN
    RETURN NEW;
  END IF;

  SELECT c.section INTO v_section FROM public.categories c WHERE c.id = NEW.category_id;
  v_kind := CASE WHEN v_section = 'basics' THEN 'typed_basics' ELSE 'typed_round' END;
  IF array_length(public.fair_play_typed_reasons(v_kind, NEW.correct, NEW.total, NEW.time_seconds), 1) > 0 THEN
    NEW.fair_play_status := 'review';
  ELSIF TG_OP = 'UPDATE' AND OLD.fair_play_status = 'review' THEN
    NEW.fair_play_status := 'review';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fair_play_open_review(p_student uuid, p_source_table text, p_source_id uuid, p_kind text, p_key text, p_label text, p_reasons text[], p_detail jsonb DEFAULT '{}'::jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id bigint;
BEGIN
  IF p_source_table NOT IN ('results', 'activity_results') OR p_source_id IS NULL THEN
    RAISE EXCEPTION 'Unknown result source.';
  END IF;
  -- Staff practice (migration 70) is never sent for review.
  IF public.is_practising_staff(p_student) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.fair_play_reviews (student_id, source_table, source_id, kind, activity_key, label, reasons, detail)
  VALUES (p_student, p_source_table, p_source_id, p_kind, p_key, p_label,
          COALESCE(p_reasons, '{}'), COALESCE(p_detail, '{}'::jsonb))
  ON CONFLICT (source_table, source_id) DO UPDATE
     SET reasons = EXCLUDED.reasons, detail = EXCLUDED.detail,
         status = 'open', decided_at = NULL, decided_by = NULL, decision_note = NULL,
         created_at = CASE WHEN public.fair_play_reviews.status = 'open'
                           THEN public.fair_play_reviews.created_at ELSE now() END
   WHERE public.fair_play_reviews.status <> 'voided'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.fair_play_reviews WHERE source_table = p_source_table AND source_id = p_source_id;
    RETURN v_id;
  END IF;

  IF p_source_table = 'results' THEN
    UPDATE public.results SET fair_play_status = 'review'
     WHERE id = p_source_id AND fair_play_status IS DISTINCT FROM 'voided';
  ELSE
    UPDATE public.activity_results SET fair_play_status = 'review'
     WHERE id = p_source_id AND fair_play_status IS DISTINCT FROM 'voided';
  END IF;

  INSERT INTO public.fair_play_audit (review_id, action, snapshot)
  VALUES (v_id, 'opened', jsonb_build_object('reasons', to_jsonb(COALESCE(p_reasons, '{}')), 'detail', p_detail));
  RETURN v_id;
END;
$function$;

-- 7. Simple practice accepts staff ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.simple_practice_log(p_activity_key text, p_source text, p_correct integer, p_total integer, p_time_seconds integer DEFAULT NULL::integer, p_practiced_on date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  IF NOT FOUND OR NOT v_profile.active
     OR (v_profile.role <> 'student'
         AND NOT (public.is_practising_staff(v_uid) AND COALESCE(public.feature_allowed('staff_practice'), false))) THEN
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
$function$;

-- 8. Streak board shows staff ----------------------------------------------------------------
-- The return type changes (new staff_role column), so the function is dropped and created again.
DROP FUNCTION IF EXISTS public.leaderboard(text, text, text, integer, text);
CREATE FUNCTION public.leaderboard(p_board text, p_period text DEFAULT 'week'::text, p_level text DEFAULT NULL::text, p_limit integer DEFAULT 10, p_scope text DEFAULT 'level'::text)
 RETURNS TABLE(rank integer, student_id uuid, display_name text, value numeric, is_me boolean, level text, avatar_path text, centre_code text, staff_role text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_admin BOOLEAN := public.is_admin();
  v_me UUID := auth.uid();
  v_centre UUID := public.my_centre();
  v_all BOOLEAN;
  v_level TEXT;
  v_from DATE;
  v_to DATE;
  v_wt_mult NUMERIC;
  v_att_pts NUMERIC;
  v_min_entries INTEGER;
  v_limit INTEGER;
  v_today DATE := public.today_ist();
  -- Staff who practise appear on the Streak board only, while staff_practice lets this viewer see it.
  v_staff_on BOOLEAN := (p_board = 'streak' AND COALESCE(public.feature_allowed('staff_practice'), false));
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_board NOT IN ('points', 'streak', 'practice_days', 'improved', 'todo', 'xp') THEN
    RAISE EXCEPTION 'Unknown board';
  END IF;
  IF COALESCE(p_scope, 'level') NOT IN ('level', 'global') THEN
    RAISE EXCEPTION 'Unknown scope';
  END IF;

  SELECT b.d_from, b.d_to INTO v_from, v_to FROM public.period_bounds(COALESCE(p_period, 'week')) b;
  SELECT r.weekly_test_multiplier, r.attendance_present_points, r.improved_min_entries
    INTO v_wt_mult, v_att_pts, v_min_entries
    FROM public.competition_rules() r;

  IF v_admin THEN
    v_all := (p_level IS NULL OR lower(p_level) = 'all' OR COALESCE(p_scope, 'level') = 'global');
    v_level := CASE WHEN v_all THEN NULL ELSE p_level END;
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  ELSE
    IF COALESCE(p_scope, 'level') = 'global' THEN
      IF NOT public.global_leaderboard_enabled() THEN
        RAISE EXCEPTION 'The global leaderboard is switched off.';
      END IF;
      v_all := true;
      v_level := NULL;
    ELSE
      v_all := false;
      SELECT p.level INTO v_level FROM public.profiles p WHERE p.id = v_me;
    END IF;
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 10);
  END IF;

  RETURN QUERY
  WITH elig AS (
    SELECT p.id, p.level AS lvl, public.display_name_for(p.full_name, p.student_code) AS dn,
           public.avatar_visible(p.id, p.avatar_path) AS av,
           CASE WHEN p.centre_id IS DISTINCT FROM v_centre
                THEN (SELECT c.code FROM public.centres c WHERE c.id = p.centre_id) END AS cc,
           NULL::text AS sr
      FROM public.profiles p
     WHERE p.role = 'student' AND p.active AND p.leaderboard_visible
       AND (v_admin OR p.centre_id = v_centre OR public.is_network_level(p.level))
       AND (v_all OR p.level IS NOT DISTINCT FROM v_level)
    UNION ALL
    -- Staff of this centre (owners and directors of every centre) on the Streak board,
    -- on every level's board. No level and no centre chip: they are labelled by role.
    SELECT p.id, NULL::text, public.display_name_for(p.full_name, p.student_code),
           public.avatar_visible(p.id, p.avatar_path), NULL::text, p.role
      FROM public.profiles p
     WHERE v_staff_on
       AND p.role IN ('teacher', 'centre_head', 'vice_centre_head', 'owner', 'director', 'admin')
       AND p.active AND p.leaderboard_visible
       AND (v_admin OR p.centre_id = v_centre OR p.role IN ('owner', 'director', 'admin'))
  ),
  vals AS (
    SELECT e.id, e.dn, e.lvl, e.av, e.cc, e.sr,
      (CASE p_board
        WHEN 'points' THEN
          COALESCE((SELECT sum(GREATEST(0, 2 * s.correct - s.total))
                      FROM public.weekly_test_scores s
                      JOIN public.weekly_tests t ON t.id = s.test_id
                     WHERE s.student_id = e.id AND t.test_date BETWEEN v_from AND v_to), 0) * v_wt_mult
          + COALESCE((SELECT count(*)
                        FROM public.attendance a
                        JOIN public.attendance_sessions x ON x.id = a.session_id
                       WHERE a.student_id = e.id AND a.status = 'present'
                         AND x.session_date BETWEEN v_from AND v_to), 0) * v_att_pts
        WHEN 'streak' THEN
          (SELECT sc.current_streak FROM public.streak_calc(e.id) sc)
        WHEN 'practice_days' THEN
          public.practice_days_for(e.id, v_from, v_to)
        WHEN 'improved' THEN
          (SELECT CASE WHEN w.n1 >= v_min_entries AND w.n0 >= v_min_entries AND w.t1 > 0 AND w.t0 > 0
                       THEN round(100.0 * w.c1 / w.t1 - 100.0 * w.c0 / w.t0, 1) END
             FROM (
               SELECT
                 count(*) FILTER (WHERE r.entry_date > v_today - 7) AS n1,
                 sum(r.correct) FILTER (WHERE r.entry_date > v_today - 7) AS c1,
                 sum(r.total) FILTER (WHERE r.entry_date > v_today - 7) AS t1,
                 count(*) FILTER (WHERE r.entry_date <= v_today - 7) AS n0,
                 sum(r.correct) FILTER (WHERE r.entry_date <= v_today - 7) AS c0,
                 sum(r.total) FILTER (WHERE r.entry_date <= v_today - 7) AS t0
               FROM (SELECT * FROM public.results WHERE fair_play_status IS DISTINCT FROM 'voided' AND (fair_play_status IS DISTINCT FROM 'review' OR student_id = auth.uid())) r
              WHERE r.student_id = e.id AND r.total > 0 AND r.correct IS NOT NULL
                AND r.entry_date > v_today - 14 AND r.entry_date <= v_today
             ) w)
        WHEN 'todo' THEN
          COALESCE((SELECT count(*) FROM public.daily_todo_log l
                     WHERE l.student_id = e.id AND l.day BETWEEN v_from AND v_to
                       AND l.tasks_total > 0 AND l.all_done), 0)
          + CASE WHEN v_today BETWEEN v_from AND v_to
                      AND public.todo_all_done_on(e.id, v_today) THEN 1 ELSE 0 END
        WHEN 'xp' THEN
          COALESCE((SELECT sum(x.xp) FROM public.student_xp_events x
                     WHERE x.student_id = e.id AND x.day BETWEEN (SELECT CASE WHEN COALESCE(p_period, 'week') = 'month' THEN sb.s_from ELSE v_from END FROM public.season_bounds(v_today) sb) AND (SELECT CASE WHEN COALESCE(p_period, 'week') = 'month' THEN sb.s_to ELSE v_to END FROM public.season_bounds(v_today) sb)), 0)
      END)::numeric AS v
    FROM elig e
  ),
  ranked AS (
    SELECT (rank() OVER (ORDER BY vv.v DESC))::integer AS rk, vv.id, vv.dn, vv.lvl, vv.v, vv.av, vv.cc, vv.sr
      FROM vals vv
     WHERE vv.v IS NOT NULL AND vv.v > 0
  )
  SELECT r.rk, CASE WHEN v_admin AND r.sr IS NULL THEN r.id END, r.dn, r.v, (r.id = v_me), r.lvl, r.av, r.cc, r.sr
    FROM ranked r
   WHERE r.rk <= v_limit OR r.id = v_me
   ORDER BY r.rk, r.dn;
END;
$function$;

REVOKE ALL ON FUNCTION public.leaderboard(text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leaderboard(text, text, text, integer, text) TO authenticated, service_role;
