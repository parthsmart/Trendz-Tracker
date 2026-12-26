-- Rollback for 81_task_audience_own_tasks.sql.
-- Put the old website back first. The student_own_tasks rows and the `levels` column stay.
-- A task with ticked levels is given to the students who are in those levels now, by name,
-- so nobody loses a task.
BEGIN;

INSERT INTO public.daily_task_recipients (task_id, student_id)
SELECT t.id, p.id
  FROM public.daily_tasks t
  JOIN public.profiles p ON p.role = 'student' AND p.level = ANY (t.levels)
   AND (t.centre_id IS NULL OR t.centre_id = p.centre_id)
ON CONFLICT DO NOTHING;
UPDATE public.daily_tasks SET levels = NULL WHERE levels IS NOT NULL;
ALTER TABLE public.daily_tasks DROP CONSTRAINT IF EXISTS daily_tasks_levels_targeted;

CREATE OR REPLACE FUNCTION public.is_daily_task_recipient(p_task_id uuid, p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.daily_task_recipients
    WHERE task_id = p_task_id AND student_id = p_student_id
  );
$$;

ALTER POLICY daily_tasks_read_policy ON public.daily_tasks USING (
  is_admin() OR (content_centre_visible(centre_id) AND (
    (is_teacher(auth.uid()) AND ((created_by = auth.uid()) OR (target_scope = 'all'::text)))
    OR ((active = true) AND (((target_scope = 'targeted'::text) AND is_daily_task_recipient(id, auth.uid()))
        OR ((target_scope = 'all'::text) AND ((level IS NULL)
            OR (lower(TRIM(BOTH FROM level)) = 'everyone'::text)
            OR (lower(TRIM(BOTH FROM level)) = lower(TRIM(BOTH FROM COALESCE(student_level(auth.uid()), ''::text)))))))))));

-- flash_start() may keep asking is_daily_task_recipient(): the answer is the same again.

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
        level = v_level,
        active = v_active,
        required_count = v_required_count,
        activity_key = v_activity_key,
        flash_digits = v_flash_digits,
        flash_count = v_flash_count,
        flash_speed_ms = v_flash_speed_ms,
        flash_mode = v_flash_mode,
        duration_seconds = v_duration_seconds,
        sort_order = COALESCE((p_task->>'sort_order')::INT, sort_order),
        target_scope = CASE WHEN NOT v_is_admin OR cardinality(v_deduped_recipients) > 0 THEN 'targeted' ELSE 'all' END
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
      duration_seconds, sort_order, active, created_by, target_scope
    ) VALUES (
      v_task_id, v_title, v_section, v_cat_id, v_level, v_activity_key,
      v_flash_digits, v_flash_count, v_flash_speed_ms, v_flash_mode, v_required_count,
      v_duration_seconds, v_sort_order, v_active, v_caller,
      CASE WHEN NOT v_is_admin OR cardinality(v_deduped_recipients) > 0 THEN 'targeted' ELSE 'all' END
    );
  END IF;

  -- Sync recipients atomically
  IF NOT v_is_admin OR p_recipients IS NOT NULL THEN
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

DROP FUNCTION IF EXISTS public.my_own_tasks();
DROP FUNCTION IF EXISTS public.add_own_task(jsonb);
DROP FUNCTION IF EXISTS public.remove_own_task(uuid);
DROP FUNCTION IF EXISTS public.can_choose_own_tasks(uuid);
DELETE FROM public.feature_flags WHERE key = 'own_tasks';

COMMIT;
