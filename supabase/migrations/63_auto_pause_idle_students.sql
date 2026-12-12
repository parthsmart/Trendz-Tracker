-- =============================================================================
-- 63: Pause students who have not practised for 7 days; teachers switch them back on.
--
--   * A student who has not practised for 7 full days (India time) is deactivated
--     by a nightly job (00:10 IST). Nothing is deleted: profiles.active becomes false,
--     exactly like a staff deactivation, so every page that already skips inactive
--     students skips them. All results, XP and history stay.
--   * "Practice" is any practice in the app: scoresheet entries (results with a
--     total), activity results, skill attempts, drills, simple practice, daily
--     challenge, weekly tests and their practice runs, Journey, live duel answers and
--     Jr.MCWC attempts. Tables that do not exist on a database are skipped.
--   * The clock starts at the latest of: last practice day, the day the account was
--     made, the day it was last switched back on, and the day the switch was turned on.
--     So new students, reactivated students and everyone on launch day get 7 fresh days.
--   * Switch: feature_flags key auto_pause_idle (starts Off).
--       everyone   the nightly job pauses idle students
--       owner_only dry run: lists show who would be paused, nobody is paused
--       off        nothing happens; turning it on again gives everyone 7 fresh days
--                  (use Off during holidays)
--   * Teachers can activate and deactivate their own assigned students
--     (set_student_active); centre heads and vice heads their centre's students;
--     owners and directors everyone. Every change, by anyone, is written to
--     student_activation_log with a reason (inactivity or staff).
--   * On login a paused student is told to ask their teacher (my_account_status()).
--
-- Safe to run twice. Rollback: supabase/rollbacks/63_auto_pause_idle_students_rollback.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tables (no policies: read and written only through the functions below)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inactivity_settings (
  id           boolean PRIMARY KEY DEFAULT true CHECK (id),
  idle_days    integer NOT NULL DEFAULT 7 CHECK (idle_days BETWEEN 3 AND 60),
  started_on   date,
  last_run_at  timestamptz,
  last_run_paused integer,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.inactivity_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.inactivity_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inactivity_settings FROM PUBLIC, anon, authenticated;

-- Per student: when the 7-day clock last restarted, and why they were last deactivated.
CREATE TABLE IF NOT EXISTS public.student_activity_state (
  student_id         uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  clock_from         date,
  deactivated_reason text CHECK (deactivated_reason IN ('inactivity', 'staff')),
  deactivated_at     timestamptz,
  deactivated_by     uuid,
  updated_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.student_activity_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_activity_state FROM PUBLIC, anon, authenticated;

-- Append-only history of every activate / deactivate of a student.
CREATE TABLE IF NOT EXISTS public.student_activation_log (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id   uuid,
  action     text NOT NULL CHECK (action IN ('activate', 'deactivate')),
  reason     text NOT NULL CHECK (reason IN ('inactivity', 'staff')),
  idle_days  integer
);
CREATE INDEX IF NOT EXISTS student_activation_log_student_idx ON public.student_activation_log (student_id, at DESC);
ALTER TABLE public.student_activation_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_activation_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.student_activation_log_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Switch (state is only set on first insert)
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order)
VALUES ('auto_pause_idle', 'Pause idle students', 'Students',
        'Deactivate a student who has not practised for 7 days, their teacher switches them back on. Only me = dry run (lists only). Off, then on again = everyone gets 7 fresh days.',
        'off', 80)
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
  description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 3. Last practice day per student (IST)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_last_practice()
RETURNS TABLE (student_id uuid, last_day date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- table, IST date expression, extra filter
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
  FOR i IN 1 .. array_length(v_sources, 1) LOOP
    IF to_regclass('public.' || v_sources[i][1]) IS NOT NULL THEN
      v_parts := v_parts || format('SELECT student_id, max(%s) AS d FROM public.%I WHERE %s GROUP BY student_id',
                                   v_sources[i][2], v_sources[i][1], v_sources[i][3]);
    END IF;
  END LOOP;
  IF array_length(v_parts, 1) IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY EXECUTE
    'SELECT q.student_id, max(q.d)::date FROM (' || array_to_string(v_parts, ' UNION ALL ') || ') q '
    || 'WHERE q.student_id IS NOT NULL GROUP BY q.student_id';
END;
$$;
REVOKE ALL ON FUNCTION public.student_last_practice() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_last_practice() TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Idle status of every student (internal)
--    days_missed = full days without practice since the clock started (today not counted)
--    days_left   = days of no practice still allowed before the nightly pause
--                  (1 = practise today or be paused tonight)
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 5. Keep the state and the log in step with every change of profiles.active
--    (centre panel, network page, Students page, set_student_active, nightly job).
--    The job marks its own changes with SET LOCAL trendz.deactivate_reason = 'inactivity'.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.student_active_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reason text := CASE WHEN current_setting('trendz.deactivate_reason', true) = 'inactivity'
                        THEN 'inactivity' ELSE 'staff' END;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_idle integer := NULLIF(current_setting('trendz.idle_days', true), '')::integer;
BEGIN
  IF NEW.role <> 'student' OR NEW.active IS NOT DISTINCT FROM OLD.active THEN
    RETURN NEW;
  END IF;
  IF NEW.active THEN
    INSERT INTO public.student_activity_state AS s (student_id, clock_from, deactivated_reason, deactivated_at, deactivated_by, updated_at)
    VALUES (NEW.id, v_today, NULL, NULL, NULL, now())
    ON CONFLICT (student_id) DO UPDATE
      SET clock_from = v_today, deactivated_reason = NULL, deactivated_at = NULL, deactivated_by = NULL, updated_at = now();
    INSERT INTO public.student_activation_log (student_id, actor_id, action, reason)
    VALUES (NEW.id, auth.uid(), 'activate', 'staff');
  ELSE
    INSERT INTO public.student_activity_state AS s (student_id, deactivated_reason, deactivated_at, deactivated_by, updated_at)
    VALUES (NEW.id, v_reason, now(), auth.uid(), now())
    ON CONFLICT (student_id) DO UPDATE
      SET deactivated_reason = v_reason, deactivated_at = now(), deactivated_by = auth.uid(), updated_at = now();
    INSERT INTO public.student_activation_log (student_id, actor_id, action, reason, idle_days)
    VALUES (NEW.id, auth.uid(), 'deactivate', v_reason, CASE WHEN v_reason = 'inactivity' THEN v_idle END);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.student_active_changed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_active_changed ON public.profiles;
CREATE TRIGGER student_active_changed
  AFTER UPDATE OF active ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.student_active_changed();

-- ---------------------------------------------------------------------------
-- 6. Who may switch a student on or off
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_set_student_active(p_student uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT p.role = 'student' AND p.deleted_at IS NULL AND (
             public.is_network_admin()
          OR public.is_centre_admin(p.centre_id)
          OR (public.is_teacher(auth.uid())
              AND public.is_teacher_assigned_to_student(auth.uid(), p.id)
              AND public.has_teacher_permission(auth.uid(), 'view_students')))
      FROM public.profiles p WHERE p.id = p_student), false)
$$;
REVOKE ALL ON FUNCTION public.can_set_student_active(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_set_student_active(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_student_active(p_student uuid, p_active boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  IF p_active IS NULL THEN
    RAISE EXCEPTION 'Choose active or inactive.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.profiles WHERE id = p_student FOR UPDATE;
  IF NOT FOUND OR v_row.role <> 'student' OR v_row.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Student not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.can_set_student_active(p_student) THEN
    RAISE EXCEPTION 'You can only switch your own students on or off.' USING ERRCODE = '42501';
  END IF;
  IF v_row.active IS DISTINCT FROM p_active THEN
    UPDATE public.profiles SET active = p_active WHERE id = p_student;
  END IF;
  RETURN jsonb_build_object('id', p_student, 'active', p_active);
END;
$$;
REVOKE ALL ON FUNCTION public.set_student_active(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_student_active(uuid, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Lists for staff: who is paused, who is close, who would be paused tonight
--    Owners/directors: every centre (or p_centre). Heads/vice heads: their centre.
--    Teachers: their assigned students.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 8. The signed-in student's own status: login message and "practise today" nudge.
--    Works while the account is inactive (called right after sign-in).
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 9. The nightly job. Only the database scheduler / service role runs it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_inactivity_pause()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_state text := COALESCE((SELECT f.state FROM public.feature_flags f WHERE f.key = 'auto_pause_idle'), 'off');
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_set public.inactivity_settings;
  v_ids uuid[] := ARRAY[]::uuid[];
  r record;
BEGIN
  SELECT * INTO v_set FROM public.inactivity_settings WHERE id FOR UPDATE;

  IF v_state <> 'everyone' THEN
    -- Off or dry run: forget the start day, so switching on gives 7 fresh days.
    UPDATE public.inactivity_settings SET started_on = NULL, last_run_at = now(), last_run_paused = 0, updated_at = now() WHERE id;
    RETURN jsonb_build_object('state', v_state, 'paused', 0, 'students', '[]'::jsonb);
  END IF;

  IF v_set.started_on IS NULL THEN
    -- First run after switching on: the clock starts today for everyone.
    UPDATE public.inactivity_settings SET started_on = v_today, last_run_at = now(), last_run_paused = 0, updated_at = now() WHERE id;
    RETURN jsonb_build_object('state', v_state, 'paused', 0, 'started_on', v_today, 'students', '[]'::jsonb);
  END IF;

  PERFORM set_config('trendz.deactivate_reason', 'inactivity', true);
  FOR r IN SELECT s.student_id, s.days_missed FROM public.student_idle_status() s WHERE s.due LOOP
    PERFORM set_config('trendz.idle_days', r.days_missed::text, true);
    UPDATE public.profiles SET active = false WHERE id = r.student_id AND active;
    IF FOUND THEN v_ids := v_ids || r.student_id; END IF;
  END LOOP;
  PERFORM set_config('trendz.deactivate_reason', '', true);
  PERFORM set_config('trendz.idle_days', '', true);

  UPDATE public.inactivity_settings
     SET last_run_at = now(), last_run_paused = COALESCE(array_length(v_ids, 1), 0), updated_at = now() WHERE id;
  RETURN jsonb_build_object('state', v_state, 'paused', COALESCE(array_length(v_ids, 1), 0), 'students', to_jsonb(v_ids));
END;
$$;
REVOKE ALL ON FUNCTION public.run_inactivity_pause() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_inactivity_pause() TO service_role;

-- Owner only: change how many days count as idle.
CREATE OR REPLACE FUNCTION public.inactivity_set_days(p_days integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can change this.' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days < 3 OR p_days > 60 THEN
    RAISE EXCEPTION 'Choose between 3 and 60 days.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.inactivity_settings SET idle_days = p_days, updated_at = now() WHERE id;
  RETURN jsonb_build_object('idle_days', p_days);
END;
$$;
REVOKE ALL ON FUNCTION public.inactivity_set_days(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inactivity_set_days(integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10. Nightly schedule: 18:40 UTC = 00:10 IST. Skipped where pg_cron is not available.
-- ---------------------------------------------------------------------------
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'trendz_pause_idle_students';
    PERFORM cron.schedule('trendz_pause_idle_students', '40 18 * * *', 'SELECT public.run_inactivity_pause()');
  END IF;
END
$cron$;
