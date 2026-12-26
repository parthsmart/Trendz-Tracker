-- Rollback for 82_beta_switches.sql.
-- Put the old website back first. A switch in beta goes to "Only me": nobody gains access.
-- Who was picked for a beta is lost; no practice, class or homework data is touched.
BEGIN;
DROP TRIGGER IF EXISTS feature_guard_homework_assignments ON public.homework_assignments;
UPDATE public.feature_flags SET state = 'owner_only' WHERE state = 'beta';
CREATE OR REPLACE FUNCTION public.feature_flags_list()
RETURNS TABLE (key text, label text, group_name text, description text, state text,
               sort_order integer, updated_at timestamptz, updated_by_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_owner boolean := public.is_owner();
BEGIN
  IF auth.uid() IS NULL OR public.my_role() IS NULL THEN
    RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT f.key, f.label, f.group_name, f.description, f.state, f.sort_order,
           CASE WHEN v_owner THEN f.updated_at END,
           CASE WHEN v_owner THEN (SELECT p.full_name FROM public.profiles p WHERE p.id = f.updated_by) END
      FROM public.feature_flags f
     ORDER BY f.sort_order, f.key;
END
$$;

CREATE OR REPLACE FUNCTION public.feature_allowed(p_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
    WHEN 'off' THEN false
    WHEN 'owner_only' THEN public.is_owner()
    ELSE true END
$$;

CREATE OR REPLACE FUNCTION public.feature_allowed_for(p_key text, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
    WHEN 'off' THEN false
    WHEN 'owner_only' THEN COALESCE((SELECT p.role IN ('owner', 'admin') AND p.active
                                       FROM public.profiles p WHERE p.id = p_user), false)
    ELSE true END
$$;

CREATE OR REPLACE FUNCTION public.feature_flag_set(p_key text, p_state text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before text;
  v_label text;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can change feature switches.' USING ERRCODE = '42501';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('everyone', 'owner_only', 'off') THEN
    RAISE EXCEPTION 'State must be everyone, owner_only or off.' USING ERRCODE = '22023';
  END IF;
  SELECT f.state, f.label INTO v_before, v_label FROM public.feature_flags f WHERE f.key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown feature switch: %', p_key USING ERRCODE = '22023';
  END IF;
  IF v_before IS DISTINCT FROM p_state THEN
    UPDATE public.feature_flags SET state = p_state, updated_by = auth.uid(), updated_at = now()
     WHERE key = p_key;
    INSERT INTO public.feature_flag_audit (actor_id, actor_role, key, before_state, after_state)
    VALUES (auth.uid(), public.my_role(), p_key, v_before, p_state);
  END IF;
  RETURN jsonb_build_object('key', p_key, 'label', v_label, 'state', p_state, 'previous', v_before);
END
$$;

DROP FUNCTION IF EXISTS public.feature_beta_list();
DROP FUNCTION IF EXISTS public.feature_beta_set(text, uuid[], uuid[]);
DROP FUNCTION IF EXISTS public.feature_in_beta(text, uuid);
DROP TABLE IF EXISTS public.feature_beta;
DELETE FROM public.feature_flags WHERE key IN ('live_classes', 'homework', 'weekly_tests', 'resources', 'leaderboard',
  'monthly_report', 'basics', 'flash_anzan', 'elements', 'simple_practice', 'jr_mcwc');
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_state_check;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_state_check CHECK (state IN ('everyone', 'owner_only', 'off'));
COMMIT;
