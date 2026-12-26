-- 81: Daily tasks for chosen levels or students, and own tasks for the top levels.
--
--   1. daily_tasks.levels: the levels ticked for a task (NULL = none ticked). Such a task has
--      target_scope 'targeted', like a task for named students, and may have both. A student
--      gets it when named in daily_task_recipients OR when their level is in `levels` now.
--      * is_daily_task_recipient() answers for both, so the day's plan, the streak, the read
--        rule and the practice-access exception follow without a change.
--      * flash_start() looked in daily_task_recipients itself; it now asks that function.
--      * save_daily_task_atomic() saves levels (owners and directors only).
--      * Teachers keep seeing level tasks as "Shared".
--      Old rows are not touched: all students, or one level in `level`, work as before.
--   2. student_own_tasks: Graduate, Master and Grandmaster students choose their own daily
--      tasks. Kept apart from daily_tasks on purpose: they never count for the streak, and
--      they never open a practice mode that the student's access closes.
--      Written only through add_own_task() and remove_own_task(). No free text is stored.
--      Switch `own_tasks` ("Everyone").
--
-- Apply before releasing the website. Safe to run twice.
-- Backup before applying to prod: backup_pre81.daily_tasks, backup_pre81.daily_task_recipients.
-- Rollback: supabase/rollbacks/81_task_audience_own_tasks_rollback.sql

BEGIN;

-- 1. Levels on a daily task ----------------------------------------------------------

ALTER TABLE public.daily_tasks ADD COLUMN IF NOT EXISTS levels text[];
ALTER TABLE public.daily_tasks DROP CONSTRAINT IF EXISTS daily_tasks_levels_targeted;
ALTER TABLE public.daily_tasks ADD CONSTRAINT daily_tasks_levels_targeted
  CHECK (levels IS NULL OR (cardinality(levels) > 0 AND target_scope = 'targeted' AND level IS NULL));

CREATE OR REPLACE FUNCTION public.is_daily_task_recipient(p_task_id uuid, p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.daily_task_recipients
    WHERE task_id = p_task_id AND student_id = p_student_id
  ) OR EXISTS (
    SELECT 1 FROM public.daily_tasks t
    JOIN public.profiles p ON p.id = p_student_id AND p.role = 'student'
    WHERE t.id = p_task_id
      AND p.level = ANY (t.levels)
      AND (t.centre_id IS NULL OR t.centre_id = p.centre_id)
  );
$$;

-- Teachers saw every one-level task of their centre before; keep that for ticked levels.
ALTER POLICY daily_tasks_read_policy ON public.daily_tasks USING (
  is_admin() OR (content_centre_visible(centre_id) AND (
    (is_teacher(auth.uid()) AND ((created_by = auth.uid()) OR (target_scope = 'all'::text) OR (levels IS NOT NULL)))
    OR ((active = true) AND (((target_scope = 'targeted'::text) AND is_daily_task_recipient(id, auth.uid()))
        OR ((target_scope = 'all'::text) AND ((level IS NULL)
            OR (lower(TRIM(BOTH FROM level)) = 'everyone'::text)
            OR (lower(TRIM(BOTH FROM level)) = lower(TRIM(BOTH FROM COALESCE(student_level(auth.uid()), ''::text)))))))))));

-- One line of flash_start() changes. The live function is edited in place, so nothing
-- else in it can be undone by an older copy.
DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.flash_start(jsonb)'::regprocedure);
  v_old text := 'NOT EXISTS (SELECT 1 FROM public.daily_task_recipients WHERE task_id = v_task.id AND student_id = auth.uid())';
  v_new text := 'NOT public.is_daily_task_recipient(v_task.id, auth.uid())';
BEGIN
  IF position(v_new IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'flash_start() is not the version this migration expects.';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

CREATE OR REPLACE FUNCTION public.save_daily_task_atomic(
  p_task_id uuid, p_task jsonb, p_recipients uuid[] DEFAULT NULL::uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_is_admin BOOLEAN := false;
  v_title TEXT;
  v_section TEXT;
  v_cat_id UUID;
  v_level TEXT;
  v_active BOOLEAN;
  v_sort_order INT;
  v_required_count INT;
  v_activity_key TEXT;
  v_flash_digits SMALLINT;
  v_flash_count INT;
  v_flash_speed_ms INT;
  v_flash_mode TEXT;
  v_duration_seconds INT;
  v_task_id UUID := p_task_id;
  v_rec_count INT := 0;
  v_deduped_recipients UUID[];
  v_invalid_count INT;
  v_levels TEXT[];
  v_keep_audience BOOLEAN := false;
  v_targeted BOOLEAN;
BEGIN
  -- 1. Authorization check
  IF v_caller IS NULL THEN
    IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
      v_is_admin := true;
    ELSE
      RAISE EXCEPTION 'Unauthorized: Authentication required.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    v_is_admin := public.is_admin();
    IF NOT v_is_admin THEN
      IF NOT (
        public.is_teacher(v_caller)
        AND public.has_teacher_permission(v_caller, 'manage_tasks')
      ) THEN
        RAISE EXCEPTION 'Forbidden: You do not have permission to manage daily tasks.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- 2. Input extraction and validation
  v_title := NULLIF(TRIM(p_task->>'title'), '');
  IF v_title IS NULL THEN
    RAISE EXCEPTION 'Daily task title is required.'
      USING ERRCODE = '22000';
  END IF;

  v_section := LOWER(TRIM(COALESCE(p_task->>'section', '')));
  IF v_section NOT IN ('basics', 'elements', 'flash', 'round', 'memoriad') THEN
    RAISE EXCEPTION 'Invalid daily task section: %', v_section
      USING ERRCODE = '22000';
  END IF;

  v_cat_id := NULLIF(TRIM(COALESCE(p_task->>'category_id', '')), '')::UUID;
  v_level := NULLIF(TRIM(COALESCE(p_task->>'level', '')), '');
  v_active := COALESCE((p_task->>'active')::BOOLEAN, true);
  v_required_count := COALESCE((p_task->>'required_count')::INT, 1);
  v_activity_key := NULLIF(TRIM(COALESCE(p_task->>'activity_key', '')), '');

  IF v_required_count < 1 OR v_required_count > 100 THEN
    RAISE EXCEPTION 'required_count must be between 1 and 100.'
      USING ERRCODE = '22000';
  END IF;

  -- Section-specific field normalization
  IF v_section = 'flash' THEN
    v_flash_digits := (p_task->>'flash_digits')::SMALLINT;
    v_flash_count := (p_task->>'flash_count')::INT;
    v_flash_speed_ms := (p_task->>'flash_speed_ms')::INT;
    v_flash_mode := NULLIF(TRIM(COALESCE(p_task->>'flash_mode', '')), '');
    v_cat_id := NULL;
    v_activity_key := NULL;
    v_duration_seconds := NULL;
  ELSE
    v_flash_digits := NULL;
    v_flash_count := NULL;
    v_flash_speed_ms := NULL;
    v_flash_mode := NULL;

    IF p_task ? 'duration_seconds' AND (p_task->>'duration_seconds') IS NOT NULL AND TRIM(p_task->>'duration_seconds') <> '' THEN
      v_duration_seconds := (p_task->>'duration_seconds')::INT;
      IF v_duration_seconds < 5 OR v_duration_seconds > 3600 THEN
        RAISE EXCEPTION 'duration_seconds must be between 5 and 3600 seconds.'
          USING ERRCODE = '22000';
      END IF;
    ELSE
      v_duration_seconds := NULL;
    END IF;
  END IF;

  IF v_section = 'basics' THEN
    v_activity_key := NULL;
  ELSIF v_section IN ('elements', 'memoriad') THEN
    v_cat_id := NULL;
  END IF;

  -- Recipient deduplication
  IF p_recipients IS NOT NULL THEN
    SELECT array_agg(DISTINCT r) INTO v_deduped_recipients
    FROM unnest(p_recipients) AS r
    WHERE r IS NOT NULL;
  ELSE
    v_deduped_recipients := ARRAY[]::UUID[];
  END IF;

  -- Ticked levels (owners and directors only). They are kept as levels, so a student
  -- who joins or moves up to a ticked level gets the task without editing it.
  IF jsonb_typeof(p_task->'levels') = 'array' THEN
    SELECT array_agg(DISTINCT TRIM(l)) INTO v_levels
    FROM jsonb_array_elements_text(p_task->'levels') AS l
    WHERE TRIM(l) <> '';
  END IF;
  IF v_levels IS NOT NULL AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Forbidden: Teachers choose students, not whole levels.'
      USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_levels) AS l
    WHERE l NOT IN ('KA-1', 'KA-2', 'KA-3', 'Level 1', 'Level 2', 'Level 3', 'Level 4',
                    'Level 5', 'Level 6', 'Graduate', 'Master', 'Grandmaster')
  ) THEN
    RAISE EXCEPTION 'Unknown level.' USING ERRCODE = '22000';
  END IF;

  -- An owner's edit that says nothing about the audience (an old open page) keeps it.
  -- Before migration 81 it silently gave a teacher's task to every student.
  v_keep_audience := v_is_admin AND v_task_id IS NOT NULL
                     AND p_recipients IS NULL AND NOT (p_task ? 'levels');
  v_targeted := NOT v_is_admin OR COALESCE(cardinality(v_deduped_recipients), 0) > 0
                OR v_levels IS NOT NULL;

  IF EXISTS (
    SELECT 1 FROM unnest(v_deduped_recipients) AS sid
    WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = sid AND p.role = 'student')
  ) THEN
    RAISE EXCEPTION 'Daily tasks can only be given to students.' USING ERRCODE = '22000';
  END IF;

  -- Teacher recipient assignment verification
  IF NOT v_is_admin AND cardinality(v_deduped_recipients) > 0 THEN
    SELECT count(*)::INT INTO v_invalid_count
    FROM unnest(v_deduped_recipients) AS sid
    WHERE NOT public.is_teacher_assigned_to_student(v_caller, sid);

    IF v_invalid_count > 0 THEN
      RAISE EXCEPTION 'Forbidden: You may only assign daily tasks to students assigned to you.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 3. Upsert daily task
  IF v_task_id IS NOT NULL THEN
    IF NOT v_is_admin THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.daily_tasks
        WHERE id = v_task_id AND (created_by = v_caller OR v_is_admin)
      ) THEN
        RAISE EXCEPTION 'Forbidden: You may only update daily tasks you created.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    UPDATE public.daily_tasks
    SET title = v_title,
        section = v_section,
        category_id = v_cat_id,
        level = CASE WHEN v_targeted OR (v_keep_audience AND target_scope = 'targeted') THEN NULL ELSE v_level END,
        levels = CASE WHEN v_keep_audience THEN levels ELSE v_levels END,
        active = v_active,
        required_count = v_required_count,
        activity_key = v_activity_key,
        flash_digits = v_flash_digits,
        flash_count = v_flash_count,
        flash_speed_ms = v_flash_speed_ms,
        flash_mode = v_flash_mode,
        duration_seconds = v_duration_seconds,
        sort_order = COALESCE((p_task->>'sort_order')::INT, sort_order),
        target_scope = CASE WHEN v_keep_audience THEN target_scope WHEN v_targeted THEN 'targeted' ELSE 'all' END
    WHERE id = v_task_id;
  ELSE
    v_task_id := gen_random_uuid();
    v_sort_order := COALESCE(
      (p_task->>'sort_order')::INT,
      (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM public.daily_tasks)
    );
    INSERT INTO public.daily_tasks (
      id, title, section, category_id, level, activity_key,
      flash_digits, flash_count, flash_speed_ms, flash_mode, required_count,
      duration_seconds, sort_order, active, created_by, target_scope, levels
    ) VALUES (
      v_task_id, v_title, v_section, v_cat_id, CASE WHEN v_targeted THEN NULL ELSE v_level END, v_activity_key,
      v_flash_digits, v_flash_count, v_flash_speed_ms, v_flash_mode, v_required_count,
      v_duration_seconds, v_sort_order, v_active, v_caller,
      CASE WHEN v_targeted THEN 'targeted' ELSE 'all' END, v_levels
    );
  END IF;

  -- Sync recipients atomically
  IF NOT v_keep_audience THEN
    DELETE FROM public.daily_task_recipients WHERE task_id = v_task_id;
    IF cardinality(v_deduped_recipients) > 0 THEN
      INSERT INTO public.daily_task_recipients (task_id, student_id)
      SELECT v_task_id, sid FROM unnest(v_deduped_recipients) AS sid;
      v_rec_count := cardinality(v_deduped_recipients);
    END IF;
  ELSE
    SELECT count(*)::INT INTO v_rec_count
    FROM public.daily_task_recipients
    WHERE task_id = v_task_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_task_id,
    'task_id', v_task_id,
    'recipient_count', v_rec_count,
    'recipients_count', v_rec_count,
    'duration_seconds', v_duration_seconds
  );
END;
$$;

-- 2. Own tasks -----------------------------------------------------------------------

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('own_tasks', 'Own daily tasks (top levels)', 'Practice',
   'Graduate, Master and Grandmaster students add their own tasks to My Day. They do not affect the streak.', 'everyone', 57)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS public.student_own_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  section text NOT NULL CHECK (section IN ('basics', 'round', 'elements', 'memoriad', 'flash')),
  category_id uuid REFERENCES public.categories(id) ON DELETE CASCADE,
  activity_key text CHECK (activity_key ~ '^[a-z0-9_]{2,40}$'),
  flash_digits smallint CHECK (flash_digits BETWEEN 1 AND 5),
  flash_count integer CHECK (flash_count BETWEEN 2 AND 1000),
  flash_speed_ms integer CHECK (flash_speed_ms BETWEEN 200 AND 5000),
  flash_mode text CHECK (flash_mode IN ('add', 'add_sub', 'simple')),
  required_count integer NOT NULL DEFAULT 1 CHECK (required_count BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CONSTRAINT own_tasks_target CHECK (
    (category_id IS NULL OR section IN ('basics', 'round'))
    AND (activity_key IS NULL OR section IN ('elements', 'memoriad'))
    AND (section = 'flash' OR num_nonnulls(flash_digits, flash_count, flash_speed_ms, flash_mode) = 0))
);
CREATE INDEX IF NOT EXISTS student_own_tasks_open_idx
  ON public.student_own_tasks (student_id) WHERE removed_at IS NULL;

ALTER TABLE public.student_own_tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS student_own_tasks_read ON public.student_own_tasks;
CREATE POLICY student_own_tasks_read ON public.student_own_tasks FOR SELECT TO authenticated
  USING (student_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));
REVOKE ALL ON public.student_own_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_own_tasks TO authenticated;
GRANT ALL ON public.student_own_tasks TO service_role;

CREATE OR REPLACE FUNCTION public.can_choose_own_tasks(p_student uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.feature_allowed('own_tasks'), false) AND EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = p_student AND p.role = 'student' AND p.active
       AND p.level IN ('Graduate', 'Master', 'Grandmaster'));
$$;

-- The caller's own tasks with today's count. Any matching practice of the day counts.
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

-- Removing only hides the task: nothing is deleted.
CREATE OR REPLACE FUNCTION public.remove_own_task(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.student_own_tasks SET removed_at = now()
   WHERE id = p_id AND student_id = auth.uid() AND removed_at IS NULL;
  RETURN public.my_own_tasks();
END;
$$;

REVOKE ALL ON FUNCTION public.can_choose_own_tasks(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.my_own_tasks() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_own_task(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_own_task(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_own_tasks() TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_own_task(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_own_task(uuid) TO authenticated;

COMMIT;
