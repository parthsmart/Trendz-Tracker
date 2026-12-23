-- Rollback for 78_auto_pause_exemptions.sql: removes set_student_auto_pause() and the
-- level helper, and puts back the migration 63 versions of student_idle_status(),
-- inactivity_overview() and my_account_status(). The exempt columns and log rows are
-- kept (no data is deleted). Students switched back on by 78 stay on.
DROP FUNCTION IF EXISTS public.set_student_auto_pause(uuid, boolean);
DROP FUNCTION IF EXISTS public.student_idle_status();
CREATE OR REPLACE FUNCTION public.student_idle_status()
RETURNS TABLE (student_id uuid, centre_id uuid, active boolean, last_practice date, clock_from date,
               days_missed integer, days_left integer, due boolean,
               deactivated_reason text, deactivated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH f AS (SELECT COALESCE((SELECT state FROM public.feature_flags WHERE key = 'auto_pause_idle'), 'off') AS state),
       s AS (SELECT idle_days,
                    -- Pausing on: the start day (today until the first nightly run).
                    -- Off / dry run: ignore it, so the lists show how idle students really are.
                    CASE WHEN (SELECT state FROM f) = 'everyone'
                         THEN COALESCE(started_on, (now() AT TIME ZONE 'Asia/Kolkata')::date) END AS start_day
               FROM public.inactivity_settings WHERE id),
       t AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
       lp AS (SELECT * FROM public.student_last_practice())
  SELECT p.id, p.centre_id, p.active, lp.last_day, c.clock_from,
         (t.today - c.clock_from - 1)::integer,
         GREATEST(s.idle_days - (t.today - c.clock_from - 1), 0)::integer,
         p.active AND (t.today - c.clock_from - 1) >= s.idle_days,
         st.deactivated_reason, st.deactivated_at
    FROM public.profiles p
    CROSS JOIN s CROSS JOIN t
    LEFT JOIN lp ON lp.student_id = p.id
    LEFT JOIN public.student_activity_state st ON st.student_id = p.id
    CROSS JOIN LATERAL (
      SELECT GREATEST(lp.last_day,
                      (p.created_at AT TIME ZONE 'Asia/Kolkata')::date,
                      st.clock_from,
                      s.start_day) AS clock_from) c
   WHERE p.role = 'student' AND p.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.student_idle_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_idle_status() TO service_role;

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
               'reason', s.deactivated_reason, 'deactivated_at', s.deactivated_at)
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
    -- days_left only while pausing is really on, so nobody is warned during a dry run
    'days_left', CASE WHEN v_state = 'everyone' AND r.active THEN r.days_left END);
END;
$$;
REVOKE ALL ON FUNCTION public.my_account_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_status() TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.auto_pause_exempt_level(text);
