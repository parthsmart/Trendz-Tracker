-- 82_beta_switches.sql
-- Feature switches, part 2:
--   * a fourth state, 'beta': the owner, and only the students and centres the owner picked;
--   * switches for the features that had none (live classes first).
--
-- Who is "in" a beta (feature_in_beta):
--   * a picked centre: everybody of that centre, students and staff;
--   * a picked student: that student, and the teachers and heads of the student's centre,
--     because features such as live classes need staff to run them.
-- The owner always sees a beta. Directors belong to no centre, so they do not.
--
-- Only the owner is told that a switch is in beta. feature_flags_list() answers everyone
-- else with 'everyone' or 'off', so a website or app version that does not know the new
-- state still does the right thing, and nobody learns who else was picked.
--
-- 'auto_pause_idle' cannot be in beta: a nightly job reads it for all students at once,
-- and it has its own per-student button.
--
-- Safe to run more than once. Existing positions are not changed.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The new state and the picked students / centres
-- ---------------------------------------------------------------------------
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_state_check;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_state_check
  CHECK (state IN ('everyone', 'owner_only', 'beta', 'off'));

CREATE TABLE IF NOT EXISTS public.feature_beta (
  id         bigserial PRIMARY KEY,
  key        text NOT NULL REFERENCES public.feature_flags (key) ON DELETE CASCADE,
  student_id uuid REFERENCES public.profiles (id) ON DELETE CASCADE,
  centre_id  uuid REFERENCES public.centres (id) ON DELETE CASCADE,
  added_by   uuid,
  added_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feature_beta_one_target CHECK (num_nonnulls(student_id, centre_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS feature_beta_student_key ON public.feature_beta (key, student_id) WHERE student_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS feature_beta_centre_key ON public.feature_beta (key, centre_id) WHERE centre_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS feature_beta_student_idx ON public.feature_beta (student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS feature_beta_centre_idx ON public.feature_beta (centre_id) WHERE centre_id IS NOT NULL;
ALTER TABLE public.feature_beta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_beta FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.feature_beta_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Decide
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feature_in_beta(p_key text, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
      JOIN public.feature_beta b ON b.key = p_key
      LEFT JOIN public.profiles s ON s.id = b.student_id
     WHERE p.id = p_user AND p.active
       AND (b.student_id = p.id
            OR b.centre_id = p.centre_id
            OR (p.role IN ('teacher', 'centre_head', 'vice_centre_head') AND s.centre_id = p.centre_id)))
$$;

CREATE OR REPLACE FUNCTION public.feature_allowed(p_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
    WHEN 'off' THEN false
    WHEN 'owner_only' THEN public.is_owner()
    WHEN 'beta' THEN public.is_owner() OR public.feature_in_beta(p_key, auth.uid())
    ELSE true END
$$;

CREATE OR REPLACE FUNCTION public.feature_allowed_for(p_key text, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE f.state
    WHEN 'off' THEN false
    WHEN 'everyone' THEN true
    ELSE COALESCE((SELECT p.role IN ('owner', 'admin') AND p.active FROM public.profiles p WHERE p.id = p_user), false)
         OR (f.state = 'beta' AND public.feature_in_beta(p_key, p_user)) END
    FROM (SELECT COALESCE((SELECT x.state FROM public.feature_flags x WHERE x.key = p_key), 'everyone') AS state) f
$$;

-- Same columns as before. Only the owner reads the word 'beta'.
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
    SELECT f.key, f.label, f.group_name, f.description,
           CASE WHEN f.state = 'beta' AND NOT v_owner
                THEN CASE WHEN public.feature_in_beta(f.key, auth.uid()) THEN 'everyone' ELSE 'off' END
                ELSE f.state END,
           f.sort_order,
           CASE WHEN v_owner THEN f.updated_at END,
           CASE WHEN v_owner THEN (SELECT p.full_name FROM public.profiles p WHERE p.id = f.updated_by) END
      FROM public.feature_flags f
     ORDER BY f.sort_order, f.key;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. Owner writes (audited)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feature_flag_set(p_key text, p_state text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before text;
  v_label text;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can change feature switches.' USING ERRCODE = '42501';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('everyone', 'owner_only', 'beta', 'off') THEN
    RAISE EXCEPTION 'State must be everyone, owner_only, beta or off.' USING ERRCODE = '22023';
  END IF;
  SELECT f.state, f.label INTO v_before, v_label FROM public.feature_flags f WHERE f.key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown feature switch: %', p_key USING ERRCODE = '22023';
  END IF;
  IF p_state = 'beta' THEN
    IF p_key = 'auto_pause_idle' THEN
      RAISE EXCEPTION 'This switch works on all students at once, so it has no beta.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.feature_beta b WHERE b.key = p_key) THEN
      RAISE EXCEPTION 'Pick at least one student or centre for the beta.' USING ERRCODE = '22023';
    END IF;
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

-- Replaces who is in the beta and turns the beta on, in one step.
CREATE OR REPLACE FUNCTION public.feature_beta_set(p_key text, p_students uuid[], p_centres uuid[])
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_students uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_students, '{}')) x WHERE x IS NOT NULL);
  v_centres  uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_centres, '{}')) x WHERE x IS NOT NULL);
  v_changed integer;
  v_removed integer;
  v_out jsonb;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can change feature switches.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.feature_flags f WHERE f.key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown feature switch: %', p_key USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_students) + cardinality(v_centres) = 0 THEN
    RAISE EXCEPTION 'Pick at least one student or centre for the beta.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_students) > 500 THEN
    RAISE EXCEPTION 'Pick at most 500 students. For more, pick their centre.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.profiles p WHERE p.id = ANY (v_students) AND p.role = 'student') <> cardinality(v_students) THEN
    RAISE EXCEPTION 'Some of these students were not found. Refresh and pick again.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.centres c WHERE c.id = ANY (v_centres)) <> cardinality(v_centres) THEN
    RAISE EXCEPTION 'Some of these centres were not found. Refresh and pick again.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.feature_beta b
   WHERE b.key = p_key AND NOT (COALESCE(b.student_id = ANY (v_students), false) OR COALESCE(b.centre_id = ANY (v_centres), false));
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  INSERT INTO public.feature_beta (key, student_id, centre_id, added_by)
  SELECT p_key, x, NULL, auth.uid() FROM unnest(v_students) x
  UNION ALL
  SELECT p_key, NULL, x, auth.uid() FROM unnest(v_centres) x
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  v_out := public.feature_flag_set(p_key, 'beta');
  -- Already in beta: the state did not change, but who is in it did. Keep a record.
  IF v_out ->> 'previous' = 'beta' AND v_removed + v_changed > 0 THEN
    UPDATE public.feature_flags SET updated_by = auth.uid(), updated_at = now() WHERE key = p_key;
    INSERT INTO public.feature_flag_audit (actor_id, actor_role, key, before_state, after_state)
    VALUES (auth.uid(), public.my_role(), p_key, 'beta', 'beta');
  END IF;
  RETURN v_out || jsonb_build_object('students', cardinality(v_students), 'centres', cardinality(v_centres));
END
$$;

-- Who is picked, for the owner page (kept while a switch is in another position).
CREATE OR REPLACE FUNCTION public.feature_beta_list()
RETURNS TABLE (key text, kind text, id uuid, name text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can see who is in a beta.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT b.key, 'centre'::text, c.id, c.name, c.code
      FROM public.feature_beta b JOIN public.centres c ON c.id = b.centre_id
    UNION ALL
    SELECT b.key, 'student'::text, p.id, p.full_name, concat_ws(' · ', p.student_code, p.level)
      FROM public.feature_beta b JOIN public.profiles p ON p.id = b.student_id
     ORDER BY 1, 2, 4;
END
$$;

-- ---------------------------------------------------------------------------
-- 4. Switches for the features that had none (all start as they are today: Everyone)
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('live_classes',    'Live classes',   'Classes',  'The student class list, the class room, the home card, and the staff page that schedules classes.', 'everyone', 1),
  ('homework',        'Homework',       'Classes',  'Homework on the student home and the staff Homework page. Homework already set is kept.',           'everyone', 2),
  ('weekly_tests',    'Weekly tests',   'Classes',  'The student Weekly Test page and its reminders. Staff keep their page, so past results stay.',      'everyone', 3),
  ('resources',       'Resources',      'Classes',  'The Resources page with files and recorded lectures, for students and staff.',                     'everyone', 4),
  ('leaderboard',     'Leaderboard',    'Results',  'The Leaderboard page, for students and staff.',                                                   'everyone', 5),
  ('monthly_report',  'Monthly report', 'Results',  'The Monthly Report page, for students and staff.',                                                'everyone', 6),
  ('basics',          'Basics',         'Practice', 'The Basics page. Tasks, homework, duels and the daily challenge that use Basics still open.',       'everyone', 45),
  ('flash_anzan',     'Flash Anzan',    'Practice', 'The Flash Anzan page. Tasks and homework that use it still open.',                                'everyone', 46),
  ('elements',        'Elements',       'Practice', 'The Elements pages. Tasks and homework that use them still open.',                                'everyone', 47),
  ('simple_practice', 'Simple',         'Practice', 'The Simple practice page.',                                                                       'everyone', 48),
  ('jr_mcwc',         'Jr.MCWC',        'Practice', 'The Jr.MCWC page: practice papers and round scores.',                                             'everyone', 49)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- No new homework while homework is off (service-role writes pass, see feature_guard in 49).
DO $$
BEGIN
  IF to_regclass('public.homework_assignments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS feature_guard_homework_assignments ON public.homework_assignments;
    CREATE TRIGGER feature_guard_homework_assignments BEFORE INSERT ON public.homework_assignments
      FOR EACH ROW EXECUTE FUNCTION public.feature_guard('homework');
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.feature_in_beta(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.feature_beta_set(text, uuid[], uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.feature_beta_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feature_beta_set(text, uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.feature_beta_list() TO authenticated;

COMMIT;
