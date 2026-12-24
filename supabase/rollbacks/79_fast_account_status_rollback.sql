-- Rollback for 79_fast_account_status.sql: puts back the function from migration 78.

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
