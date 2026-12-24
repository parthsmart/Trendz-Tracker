-- 79_fast_account_status.sql
-- my_account_status() runs on every student page. It worked out the last practice day of every
-- student to answer for one. Now it looks up only the caller. Same answer as migration 78,
-- including who is never paused. Needs 74 (student_last_practice_of) and 78.
-- Rollback: supabase/rollbacks/79_fast_account_status_rollback.sql

CREATE OR REPLACE FUNCTION public.my_account_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_state text := COALESCE((SELECT f.state FROM public.feature_flags f WHERE f.key = 'auto_pause_idle'), 'off');
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_clock date;
  r record;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  SELECT p.active, (p.created_at AT TIME ZONE 'Asia/Kolkata')::date AS joined,
         st.clock_from, st.deactivated_reason, s.idle_days,
         (public.auto_pause_exempt_level(p.level) OR COALESCE(st.exempt, false)) AS exempt,
         CASE WHEN v_state = 'everyone' THEN COALESCE(s.started_on, v_today) END AS start_day
    INTO r
    FROM public.profiles p
    CROSS JOIN (SELECT idle_days, started_on FROM public.inactivity_settings WHERE id) s
    LEFT JOIN public.student_activity_state st ON st.student_id = p.id
   WHERE p.id = v_me AND p.role = 'student' AND p.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('student', false);
  END IF;
  IF v_state = 'everyone' AND r.active AND NOT r.exempt THEN
    v_clock := GREATEST(public.student_last_practice_of(v_me), r.joined, r.clock_from, r.start_day);
  END IF;
  RETURN jsonb_build_object(
    'student', true,
    'active', r.active,
    'reason', r.deactivated_reason,
    'idle_days', r.idle_days,
    'exempt', r.exempt,
    'days_left', CASE WHEN v_clock IS NOT NULL
                      THEN GREATEST(r.idle_days - (v_today - v_clock - 1), 0)::integer END);
END;
$function$;
REVOKE ALL ON FUNCTION public.my_account_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_status() TO authenticated, service_role;
