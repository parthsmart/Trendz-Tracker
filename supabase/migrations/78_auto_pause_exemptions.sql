-- =============================================================================
-- 78: Who is never paused for not practising (follow-up to migration 63).
--
--   * Master, Grandmaster and Graduate students are never auto-paused.
--   * A teacher of the student, a centre head / vice head of their centre, or an
--     owner / director can turn the auto-pause off (or back on) for one student:
--     set_student_auto_pause(student, on). Stored in student_activity_state.exempt.
--   * Both kinds show in inactivity_overview() as exempt = true with
--     exempt_reason 'level' or 'staff'; the nightly job skips them.
--   * Students of those levels who are paused right now for inactivity are switched
--     back on (7 fresh days, logged). Nothing else changes; nothing is deleted.
--   * Every per-student change is logged in student_activation_log
--     (action auto_pause_off / auto_pause_on, reason staff).
--
-- Safe to run twice. Rollback: supabase/rollbacks/78_auto_pause_exemptions_rollback.sql
-- =============================================================================

ALTER TABLE public.student_activity_state ADD COLUMN IF NOT EXISTS exempt boolean NOT NULL DEFAULT false;
ALTER TABLE public.student_activity_state ADD COLUMN IF NOT EXISTS exempt_by uuid;
ALTER TABLE public.student_activity_state ADD COLUMN IF NOT EXISTS exempt_at timestamptz;

ALTER TABLE public.student_activation_log DROP CONSTRAINT IF EXISTS student_activation_log_action_check;
ALTER TABLE public.student_activation_log ADD CONSTRAINT student_activation_log_action_check
  CHECK (action IN ('activate', 'deactivate', 'auto_pause_off', 'auto_pause_on'));

-- Levels that never auto-pause.
CREATE OR REPLACE FUNCTION public.auto_pause_exempt_level(p_level text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(COALESCE(p_level, ''))) IN ('master', 'grandmaster', 'graduate')
$$;
REVOKE ALL ON FUNCTION public.auto_pause_exempt_level(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_pause_exempt_level(text) TO authenticated, service_role;

-- Same as migration 63, plus exempt / exempt_reason; exempt students are never due.
DROP FUNCTION IF EXISTS public.student_idle_status();
CREATE FUNCTION public.student_idle_status()
RETURNS TABLE (student_id uuid, centre_id uuid, active boolean, last_practice date, clock_from date,
               days_missed integer, days_left integer, due boolean,
               deactivated_reason text, deactivated_at timestamptz,
               exempt boolean, exempt_reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH f AS (SELECT COALESCE((SELECT state FROM public.feature_flags WHERE key = 'auto_pause_idle'), 'off') AS state),
       s AS (SELECT idle_days,
                    CASE WHEN (SELECT state FROM f) = 'everyone'
                         THEN COALESCE(started_on, (now() AT TIME ZONE 'Asia/Kolkata')::date) END AS start_day
               FROM public.inactivity_settings WHERE id),
       t AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
       lp AS (SELECT * FROM public.student_last_practice())
  SELECT p.id, p.centre_id, p.active, lp.last_day, c.clock_from,
         (t.today - c.clock_from - 1)::integer,
         GREATEST(s.idle_days - (t.today - c.clock_from - 1), 0)::integer,
         p.active AND NOT x.exempt AND (t.today - c.clock_from - 1) >= s.idle_days,
         st.deactivated_reason, st.deactivated_at,
         x.exempt, x.reason
    FROM public.profiles p
    CROSS JOIN s CROSS JOIN t
    LEFT JOIN lp ON lp.student_id = p.id
    LEFT JOIN public.student_activity_state st ON st.student_id = p.id
    CROSS JOIN LATERAL (
      SELECT GREATEST(lp.last_day,
                      (p.created_at AT TIME ZONE 'Asia/Kolkata')::date,
                      st.clock_from,
                      s.start_day) AS clock_from) c
    CROSS JOIN LATERAL (
      SELECT (public.auto_pause_exempt_level(p.level) OR COALESCE(st.exempt, false)) AS exempt,
             CASE WHEN public.auto_pause_exempt_level(p.level) THEN 'level'
                  WHEN COALESCE(st.exempt, false) THEN 'staff' END AS reason) x
   WHERE p.role = 'student' AND p.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.student_idle_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_idle_status() TO service_role;

-- Turn the auto-pause off (p_on = false) or back on (p_on = true) for one student.
CREATE OR REPLACE FUNCTION public.set_student_auto_pause(p_student uuid, p_on boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.profiles;
  v_was boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  IF p_on IS NULL THEN
    RAISE EXCEPTION 'Choose on or off.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.profiles WHERE id = p_student;
  IF NOT FOUND OR v_row.role <> 'student' OR v_row.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Student not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.can_set_student_active(p_student) THEN
    RAISE EXCEPTION 'You can only change this for your own students.' USING ERRCODE = '42501';
  END IF;
  SELECT exempt INTO v_was FROM public.student_activity_state WHERE student_id = p_student;
  IF COALESCE(v_was, false) IS DISTINCT FROM NOT p_on THEN
    INSERT INTO public.student_activity_state (student_id, exempt, exempt_by, exempt_at, updated_at)
    VALUES (p_student, NOT p_on, auth.uid(), now(), now())
    ON CONFLICT (student_id) DO UPDATE
      SET exempt = NOT p_on, exempt_by = auth.uid(), exempt_at = now(), updated_at = now();
    INSERT INTO public.student_activation_log (student_id, actor_id, action, reason)
    VALUES (p_student, auth.uid(), CASE WHEN p_on THEN 'auto_pause_on' ELSE 'auto_pause_off' END, 'staff');
  END IF;
  RETURN jsonb_build_object('id', p_student, 'auto_pause', p_on,
                            'level_exempt', public.auto_pause_exempt_level(v_row.level));
END;
$$;
REVOKE ALL ON FUNCTION public.set_student_auto_pause(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_student_auto_pause(uuid, boolean) TO authenticated, service_role;

-- Staff lists: same as migration 63, plus exempt / exempt_reason per student.
CREATE OR REPLACE FUNCTION public.inactivity_overview(p_centre uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := auth.uid();
  v_network boolean := public.is_network_admin();
  v_teacher boolean := public.is_teacher(auth.uid());
  v_centre uuid;
  v_set public.inactivity_settings;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  IF v_network THEN
    v_centre := p_centre;
  ELSIF public.my_role() IN ('centre_head', 'vice_centre_head') THEN
    v_centre := public.my_centre();
    IF v_centre IS NULL OR NOT public.is_centre_admin(v_centre) THEN
      RAISE EXCEPTION 'You can only see your own centre.' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT v_teacher THEN
    RAISE EXCEPTION 'Only staff can see this.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_set FROM public.inactivity_settings WHERE id;

  RETURN jsonb_build_object(
    'state', COALESCE((SELECT f.state FROM public.feature_flags f WHERE f.key = 'auto_pause_idle'), 'off'),
    'idle_days', v_set.idle_days,
    'started_on', v_set.started_on,
    'last_run_at', v_set.last_run_at,
    'last_run_paused', v_set.last_run_paused,
    'today', (now() AT TIME ZONE 'Asia/Kolkata')::date,
    'students', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.student_id, 'active', s.active, 'last_practice', s.last_practice,
               'days_missed', s.days_missed, 'days_left', s.days_left, 'due', s.due,
               'reason', s.deactivated_reason, 'deactivated_at', s.deactivated_at,
               'exempt', s.exempt, 'exempt_reason', s.exempt_reason)
               ORDER BY s.days_left, s.student_id)
        FROM public.student_idle_status() s
       WHERE (v_network AND (v_centre IS NULL OR s.centre_id = v_centre))
          OR (NOT v_network AND v_centre IS NOT NULL AND s.centre_id = v_centre)
          OR (NOT v_network AND v_centre IS NULL AND v_teacher
              AND public.is_teacher_assigned_to_student(v_me, s.student_id))), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.inactivity_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inactivity_overview(uuid) TO authenticated, service_role;

-- The student's own status: no "practise today" warning for exempt students.
CREATE OR REPLACE FUNCTION public.my_account_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_state text := COALESCE((SELECT f.state FROM public.feature_flags f WHERE f.key = 'auto_pause_idle'), 'off');
  r record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  SELECT s.*, (SELECT idle_days FROM public.inactivity_settings WHERE id) AS idle_days
    INTO r FROM public.student_idle_status() s WHERE s.student_id = auth.uid();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('student', false);
  END IF;
  RETURN jsonb_build_object(
    'student', true,
    'active', r.active,
    'reason', r.deactivated_reason,
    'idle_days', r.idle_days,
    'exempt', r.exempt,
    'days_left', CASE WHEN v_state = 'everyone' AND r.active AND NOT r.exempt THEN r.days_left END);
END;
$$;
REVOKE ALL ON FUNCTION public.my_account_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_status() TO authenticated, service_role;

-- Switch back on the Master / Grandmaster / Graduate students paused for inactivity.
UPDATE public.profiles p
   SET active = true
  FROM public.student_activity_state s
 WHERE s.student_id = p.id
   AND s.deactivated_reason = 'inactivity'
   AND p.role = 'student' AND p.deleted_at IS NULL AND NOT p.active
   AND public.auto_pause_exempt_level(p.level);
