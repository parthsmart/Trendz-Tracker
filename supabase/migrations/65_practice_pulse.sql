-- =============================================================================
-- 65: Practice pulse for staff homes: who practised today, this week and last week.
--
--   * practice_pulse(p_centre) tells staff, per student, whether they practised
--     today, in the last 7 days (today included) and in the 7 days before that.
--     The head and owner homes show "16 practised this week, up from 14".
--   * "Practice" is the same as for the 7-day pause (migration 63): scoresheet
--     entries with a total, activity results, skill attempts, drills, simple
--     practice, daily challenge, weekly tests and their practice runs, Journey,
--     live duel answers and Jr.MCWC attempts. Missing tables are skipped.
--   * Who sees what (same as inactivity_overview): owners and directors every
--     centre (or p_centre), heads and vice heads their centre, teachers their
--     assigned students.
--   * Read only: no tables, no writes.
--
-- Safe to run twice. Rollback: supabase/rollbacks/65_practice_pulse_rollback.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Students with any practice between two India-time days (internal)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_practice_between(p_from date, p_to date)
RETURNS TABLE (student_id uuid, practised_on date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- table, IST date expression, extra filter (as student_last_practice in migration 63)
  v_sources text[][] := ARRAY[
    ARRAY['results',                       'entry_date',                                   'COALESCE(total, 0) > 0'],
    ARRAY['activity_results',              '(created_at AT TIME ZONE ''Asia/Kolkata'')::date',   'true'],
    ARRAY['skill_attempts',                '(created_at AT TIME ZONE ''Asia/Kolkata'')::date',   'true'],
    ARRAY['drill_sessions',                '(submitted_at AT TIME ZONE ''Asia/Kolkata'')::date', 'submitted_at IS NOT NULL'],
    ARRAY['simple_practice_results',       '(created_at AT TIME ZONE ''Asia/Kolkata'')::date',   'true'],
    ARRAY['daily_challenge_attempts',      '(submitted_at AT TIME ZONE ''Asia/Kolkata'')::date', 'submitted_at IS NOT NULL'],
    ARRAY['weekly_test_attempts',          '(finished_at AT TIME ZONE ''Asia/Kolkata'')::date',  'finished_at IS NOT NULL'],
    ARRAY['weekly_test_practice_attempts', '(finished_at AT TIME ZONE ''Asia/Kolkata'')::date',  'finished_at IS NOT NULL'],
    ARRAY['journey_sessions',              '(submitted_at AT TIME ZONE ''Asia/Kolkata'')::date', 'submitted_at IS NOT NULL'],
    ARRAY['live_duel_answers',             '(created_at AT TIME ZONE ''Asia/Kolkata'')::date',   'true'],
    ARRAY['jmcwc_attempts',                '(created_at AT TIME ZONE ''Asia/Kolkata'')::date',   'true']
  ];
  v_parts text[] := ARRAY[]::text[];
  i integer;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RETURN;
  END IF;
  FOR i IN 1 .. array_length(v_sources, 1) LOOP
    IF to_regclass('public.' || v_sources[i][1]) IS NOT NULL THEN
      v_parts := v_parts || format(
        'SELECT DISTINCT student_id, %1$s AS d FROM public.%2$I WHERE %3$s AND %1$s BETWEEN $1 AND $2',
        v_sources[i][2], v_sources[i][1], v_sources[i][3]);
    END IF;
  END LOOP;
  IF array_length(v_parts, 1) IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY EXECUTE
    'SELECT DISTINCT q.student_id, q.d::date FROM (' || array_to_string(v_parts, ' UNION ALL ') || ') q '
    || 'WHERE q.student_id IS NOT NULL'
    USING p_from, p_to;
END;
$$;
REVOKE ALL ON FUNCTION public.student_practice_between(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_practice_between(date, date) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The pulse for staff
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.practice_pulse(p_centre uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := auth.uid();
  v_network boolean := public.is_network_admin();
  v_teacher boolean := public.is_teacher(auth.uid());
  v_centre uuid;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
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

  RETURN jsonb_build_object(
    'today', v_today,
    'week_from', v_today - 6,
    'last_week_from', v_today - 13,
    'last_week_to', v_today - 7,
    'students', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id,
               'centre_id', p.centre_id,
               'active', p.active,
               'today', COALESCE(d.today, false),
               'this_week', COALESCE(d.this_week, 0),
               'last_week', COALESCE(d.last_week, 0))
               ORDER BY p.id)
        FROM public.profiles p
        LEFT JOIN (
          SELECT b.student_id,
                 bool_or(b.practised_on = v_today) AS today,
                 count(*) FILTER (WHERE b.practised_on >= v_today - 6)::integer AS this_week,
                 count(*) FILTER (WHERE b.practised_on <= v_today - 7)::integer AS last_week
            FROM public.student_practice_between(v_today - 13, v_today) b
           GROUP BY b.student_id) d ON d.student_id = p.id
       WHERE p.role = 'student' AND p.deleted_at IS NULL
         AND ((v_network AND (v_centre IS NULL OR p.centre_id = v_centre))
           OR (NOT v_network AND v_centre IS NOT NULL AND p.centre_id = v_centre)
           OR (NOT v_network AND v_centre IS NULL AND v_teacher
               AND public.is_teacher_assigned_to_student(v_me, p.id)))), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.practice_pulse(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.practice_pulse(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.practice_pulse(uuid) IS
  'Per student: practised today, practice days in the last 7 days and in the 7 days before (migration 65).';
