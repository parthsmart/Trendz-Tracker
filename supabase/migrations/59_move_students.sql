-- =============================================================================
-- 59: Move a student to another teacher or another centre.
--
--   * move_student(student, teacher, centre) is the one way to do both:
--       - change teacher: centre heads and vice heads for students of their own
--         centre; owners and directors for any student. The student ends up with
--         exactly that teacher (or none when teacher is NULL).
--       - change centre: owners and directors only. It goes through
--         set_person_role(), so the profiles guard, the "transfer" row in
--         role_audit and the "centre must be active" check all still apply.
--         Teachers of the old centre lose the student; a teacher of the new
--         centre can be chosen in the same call.
--   * Nothing else moves or is deleted. The login ID never changes. XP, practice
--     results, attendance, fees, homework and test scores are kept by student
--     id, so they follow the student; leaderboards use profiles.centre_id, so the
--     student shows up in the new centre at once. Past centre league awards keep
--     the centre they were won in.
--   * Every teacher change is written to teacher_audit_log
--     (assign_students / unassign_students with via = 'move_student').
--
-- Safe to run twice. Rollback: supabase/rollbacks/59_move_students_rollback.sql.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.move_student(p_student uuid, p_teacher uuid DEFAULT NULL, p_centre uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor   uuid := auth.uid();
  v_s       public.profiles;
  v_t       public.profiles;
  v_from    uuid;
  v_to      uuid;
  v_removed uuid[];
  v_added   boolean := false;
  v_tid     uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_s FROM public.profiles WHERE id = p_student FOR UPDATE;
  IF NOT FOUND OR v_s.role <> 'student' OR v_s.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Student not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_s.centre_id IS NULL OR NOT public.is_centre_admin(v_s.centre_id)
     OR NOT public.can_manage_profile(v_s.id) THEN
    RAISE EXCEPTION 'You can only move students of your own centre.' USING ERRCODE = '42501';
  END IF;

  v_from := v_s.centre_id;
  v_to := COALESCE(p_centre, v_from);

  -- The teacher must belong to the centre the student ends up in.
  IF p_teacher IS NOT NULL THEN
    SELECT * INTO v_t FROM public.profiles WHERE id = p_teacher;
    IF NOT FOUND OR v_t.role <> 'teacher' OR NOT v_t.active OR v_t.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Choose an active teacher.' USING ERRCODE = '23503';
    END IF;
    IF v_t.centre_id IS DISTINCT FROM v_to THEN
      RAISE EXCEPTION 'That teacher is not in the centre the student is moving to.' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF v_to IS DISTINCT FROM v_from THEN
    IF NOT public.is_network_admin() THEN
      RAISE EXCEPTION 'Only the owner or a director can move a student to another centre.' USING ERRCODE = '42501';
    END IF;
    -- Checks rank, that the new centre is active, and writes the transfer audit row.
    PERFORM public.set_person_role(p_student, 'student', v_to);
  END IF;

  -- Take the student away from every other teacher.
  SELECT COALESCE(array_agg(a.teacher_id), ARRAY[]::uuid[]) INTO v_removed
    FROM public.teacher_student_assignments a
   WHERE a.student_id = p_student AND a.teacher_id IS DISTINCT FROM p_teacher;
  DELETE FROM public.teacher_student_assignments
   WHERE student_id = p_student AND teacher_id IS DISTINCT FROM p_teacher;

  IF p_teacher IS NOT NULL THEN
    INSERT INTO public.teacher_student_assignments (teacher_id, student_id, assigned_by)
    VALUES (p_teacher, p_student, v_actor)
    ON CONFLICT (teacher_id, student_id) DO NOTHING;
    v_added := FOUND;
  END IF;

  FOREACH v_tid IN ARRAY v_removed LOOP
    INSERT INTO public.teacher_audit_log (teacher_id, actor_id, action, details)
    VALUES (v_tid, v_actor, 'unassign_students',
            jsonb_build_object('student_ids', jsonb_build_array(p_student), 'via', 'move_student',
                               'to_teacher', p_teacher, 'from_centre', v_from, 'to_centre', v_to));
  END LOOP;
  IF v_added THEN
    INSERT INTO public.teacher_audit_log (teacher_id, actor_id, action, details)
    VALUES (p_teacher, v_actor, 'assign_students',
            jsonb_build_object('student_ids', jsonb_build_array(p_student), 'via', 'move_student',
                               'assigned_count', 1, 'from_centre', v_from, 'to_centre', v_to));
  END IF;

  RETURN jsonb_build_object(
    'student_id', p_student,
    'centre_id', v_to,
    'moved_centre', v_to IS DISTINCT FROM v_from,
    'teacher_id', p_teacher,
    'removed_teacher_ids', to_jsonb(v_removed));
END;
$$;

COMMENT ON FUNCTION public.move_student(uuid, uuid, uuid) IS
  'Moves a student to one teacher (or none) and, for owners/directors, to another centre. History stays with the student.';

REVOKE ALL ON FUNCTION public.move_student(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_student(uuid, uuid, uuid) TO authenticated, service_role;
