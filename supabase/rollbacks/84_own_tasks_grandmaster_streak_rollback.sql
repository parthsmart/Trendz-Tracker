-- Rollback for 84_own_tasks_grandmaster_streak.sql.
-- Put the old website back first. The own_done column stays (nothing reads it any more).
BEGIN;

DROP TRIGGER IF EXISTS trg_daily_todo_log_own_done ON public.daily_todo_log;
DROP FUNCTION IF EXISTS public.trg_daily_todo_log_own_done();
DROP FUNCTION IF EXISTS public.own_task_done_today(uuid);

UPDATE public.feature_flags
   SET label = 'Own daily tasks (top levels)',
       description = 'Graduate, Master and Grandmaster students add their own tasks to My Day. They do not affect the streak.'
 WHERE key = 'own_tasks';

CREATE OR REPLACE FUNCTION public.can_choose_own_tasks(p_student uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.feature_allowed('own_tasks'), false) AND EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = p_student AND p.role = 'student' AND p.active
       AND p.level IN ('Graduate', 'Master', 'Grandmaster'));
$$;

CREATE OR REPLACE FUNCTION public.my_own_tasks()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', t.id, 'section', t.section, 'category_id', t.category_id, 'activity_key', t.activity_key,
           'flash_digits', t.flash_digits, 'flash_count', t.flash_count,
           'flash_speed_ms', t.flash_speed_ms, 'flash_mode', t.flash_mode,
           'required_count', t.required_count, 'done_count', d.n, 'done', d.n >= t.required_count)
           ORDER BY t.created_at, t.id), '[]'::jsonb)
    FROM public.student_own_tasks t
    CROSS JOIN LATERAL (
      SELECT CASE
        WHEN t.section = 'basics' THEN
          (SELECT count(*) FROM public.results r JOIN public.categories c ON c.id = r.category_id
            WHERE r.student_id = t.student_id AND r.entry_date = public.today_ist()
              AND c.section = 'basics' AND COALESCE(r.total, 0) > 0
              AND (t.category_id IS NULL OR r.category_id = t.category_id))
        WHEN t.section = 'round' THEN
          (SELECT count(DISTINCT r.student_round_id) FROM public.results r JOIN public.categories c ON c.id = r.category_id
            WHERE r.student_id = t.student_id AND r.entry_date = public.today_ist()
              AND c.section = 'round' AND COALESCE(r.total, 0) > 0
              AND (t.category_id IS NULL OR r.category_id = t.category_id))
        ELSE
          (SELECT count(*) FROM public.activity_results a
            WHERE a.student_id = t.student_id AND COALESCE(a.total, 0) > 0
              AND a.created_at >= (public.today_ist()::timestamp AT TIME ZONE 'Asia/Kolkata')
              AND a.created_at < ((public.today_ist() + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
              AND CASE t.section
                WHEN 'elements' THEN a.activity_type = 'element'
                  AND (t.activity_key IS NULL OR a.settings ->> 'drill' = t.activity_key)
                WHEN 'memoriad' THEN a.activity_type = 'memoriad'
                  AND (t.activity_key IS NULL OR a.settings ->> 'module' = t.activity_key)
                ELSE a.activity_type = 'flash_anzan'
                  AND (t.flash_digits IS NULL OR a.settings ->> 'digits' = t.flash_digits::text)
                  AND (t.flash_count IS NULL OR a.settings ->> 'count' = t.flash_count::text)
                  AND (t.flash_speed_ms IS NULL OR a.settings ->> 'speed_ms' = t.flash_speed_ms::text)
                  AND (t.flash_mode IS NULL OR a.settings ->> 'mode' = t.flash_mode)
              END)
      END::integer AS n) d
   WHERE t.student_id = auth.uid() AND t.removed_at IS NULL
     AND public.can_choose_own_tasks(auth.uid());
$$;
DROP FUNCTION IF EXISTS public.own_task_count_today(public.student_own_tasks);

CREATE OR REPLACE FUNCTION public.add_own_task(p_task jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_section text := lower(btrim(COALESCE(p_task ->> 'section', '')));
  v_cat uuid := NULLIF(btrim(COALESCE(p_task ->> 'category_id', '')), '')::uuid;
  v_key text := NULLIF(btrim(COALESCE(p_task ->> 'activity_key', '')), '');
BEGIN
  IF v_uid IS NULL OR NOT public.can_choose_own_tasks(v_uid) THEN
    RAISE EXCEPTION 'Only Graduate, Master and Grandmaster students can add their own tasks.' USING ERRCODE = '42501';
  END IF;
  -- One at a time per student, so two quick taps cannot pass the limit together.
  PERFORM pg_advisory_xact_lock(hashtext('own_tasks'), hashtext(v_uid::text));
  IF (SELECT count(*) FROM public.student_own_tasks WHERE student_id = v_uid AND removed_at IS NULL) >= 10 THEN
    RAISE EXCEPTION 'You can have up to 10 own tasks. Remove one first.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.student_own_tasks WHERE student_id = v_uid AND created_at > now() - interval '1 day') >= 50 THEN
    RAISE EXCEPTION 'Too many changes today. Please try again tomorrow.' USING ERRCODE = '22023';
  END IF;
  IF v_cat IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c WHERE c.id = v_cat AND c.section = v_section AND c.active
  ) THEN
    RAISE EXCEPTION 'This activity is not available.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.student_own_tasks
    (student_id, section, category_id, activity_key, flash_digits, flash_count, flash_speed_ms, flash_mode, required_count)
  VALUES
    (v_uid, v_section, v_cat, v_key,
     (p_task ->> 'flash_digits')::smallint, (p_task ->> 'flash_count')::integer,
     (p_task ->> 'flash_speed_ms')::integer, NULLIF(p_task ->> 'flash_mode', ''),
     COALESCE((p_task ->> 'required_count')::integer, 1));
  RETURN public.my_own_tasks();
END;
$$;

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

CREATE OR REPLACE FUNCTION public.streak_calc(p_student uuid)
 RETURNS TABLE(current_streak integer, best_streak integer, shields integer, active_today boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_today date := public.today_ist();
  v_rule_start date;
  v_streak integer := 0;
  v_best integer := 0;
  v_shields integer := 0;
  v_today_counts boolean := false;
  r record;
BEGIN
  IF p_student IS NULL THEN
    RETURN QUERY SELECT 0, 0, 0, false;
    RETURN;
  END IF;

  -- Before this day (and always for staff) any practice counts.
  IF NOT public.is_practising_staff(p_student) THEN
    SELECT cs.value::date INTO v_rule_start
      FROM public.competition_settings cs WHERE cs.key = 'todo_streak_start';
  END IF;

  FOR r IN
    WITH days AS (
      SELECT x.entry_date AS dt FROM public.results x
       WHERE x.student_id = p_student AND COALESCE(x.total, 0) > 0
      UNION
      SELECT (a.created_at AT TIME ZONE 'Asia/Kolkata')::date FROM public.activity_results a
       WHERE a.student_id = p_student AND COALESCE(a.total, 0) > 0
    )
    SELECT g.d::date AS d, (days.dt IS NOT NULL) AS practised, l.tasks_total, l.all_done,
           (l.student_id IS NOT NULL) AS logged
      FROM generate_series((SELECT min(dt) FROM days), v_today, interval '1 day') AS g(d)
      LEFT JOIN days ON days.dt = g.d::date
      LEFT JOIN public.daily_todo_log l ON l.student_id = p_student AND l.day = g.d::date
     ORDER BY g.d
  LOOP
    DECLARE
      v_counts boolean;
    BEGIN
      IF r.d = v_today THEN
        v_counts := public.streak_day_counts(p_student, r.d, r.practised);
        v_today_counts := v_counts;
      ELSIF v_rule_start IS NULL OR r.d < v_rule_start THEN
        v_counts := r.practised;
      ELSIF NOT r.logged THEN
        v_counts := false;
      ELSIF r.tasks_total = 0 THEN
        v_counts := r.practised;
      ELSE
        v_counts := COALESCE(r.all_done, false);
      END IF;

      IF v_counts THEN
        v_streak := v_streak + 1;
        v_best := GREATEST(v_best, v_streak);
        IF v_streak % 7 = 0 THEN v_shields := 1; END IF;  -- 1 shield every 7 days, capped at 1
      ELSIF r.d < v_today THEN
        IF v_shields > 0 THEN v_shields := v_shields - 1; ELSE v_streak := 0; END IF;
      END IF;
    END;
  END LOOP;

  RETURN QUERY SELECT v_streak, v_best, v_shields, v_today_counts;
END;
$function$;

COMMIT;
