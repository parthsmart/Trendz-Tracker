-- ==============================================================================
-- 77_fast_row_rules.sql
-- Faster reads for staff pages. Who can see what does not change.
--
-- The read rules on these tables asked "is this person an admin / a teacher?" again
-- for every row. The owner's home page reads the latest 2,000 results, so the question
-- was asked about 11,000 times. Inside (SELECT ...) Postgres asks once per request and
-- reuses the answer. The conditions themselves are the same, in the same order.
-- Only the per-row check, "is this student assigned to me?", still runs per row.
-- Does not depend on migrations 74 to 76.
-- Rollback: supabase/rollbacks/77_fast_row_rules_rollback.sql
-- ==============================================================================

ALTER POLICY results_select_policy ON public.results USING (
  (student_id = (SELECT auth.uid())) OR (SELECT public.is_admin())
    OR ((SELECT public.is_teacher(auth.uid()))
      AND ((SELECT public.has_teacher_permission(auth.uid(), 'view_students')) OR (SELECT public.has_teacher_permission(auth.uid(), 'review_scores')) OR (SELECT public.has_teacher_permission(auth.uid(), 'generate_reports')))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), student_id))
);

ALTER POLICY activity_results_select_policy ON public.activity_results USING (
  (student_id = (SELECT auth.uid())) OR (SELECT public.is_admin())
    OR ((SELECT public.is_teacher(auth.uid()))
      AND ((SELECT public.has_teacher_permission(auth.uid(), 'view_students')) OR (SELECT public.has_teacher_permission(auth.uid(), 'review_scores')) OR (SELECT public.has_teacher_permission(auth.uid(), 'generate_reports')))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), student_id))
);

ALTER POLICY student_xp_events_select ON public.student_xp_events USING (
  (student_id = (SELECT auth.uid())) OR (SELECT public.is_admin())
    OR ((SELECT public.is_teacher(auth.uid()))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), student_id)
      AND ((SELECT public.has_teacher_permission(auth.uid(), 'view_students')) OR (SELECT public.has_teacher_permission(auth.uid(), 'generate_reports'))))
);

ALTER POLICY simple_practice_results_select ON public.simple_practice_results USING (
  (student_id = (SELECT auth.uid())) OR (SELECT public.is_admin())
    OR ((SELECT public.is_teacher(auth.uid()))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), student_id))
);

ALTER POLICY drill_sessions_admin_read ON public.drill_sessions USING (
  (SELECT public.is_admin())
);

ALTER POLICY student_rounds_select ON public.student_rounds USING (
  (student_id = (SELECT auth.uid())) OR (SELECT public.is_admin())
);

ALTER POLICY student_rounds_teacher_select ON public.student_rounds USING (
  (SELECT public.is_teacher(auth.uid()))
      AND ((SELECT public.has_teacher_permission(auth.uid(), 'view_students')) OR (SELECT public.has_teacher_permission(auth.uid(), 'review_scores')) OR (SELECT public.has_teacher_permission(auth.uid(), 'generate_reports')))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), student_id)
);

ALTER POLICY attendance_read ON public.attendance USING (
  (student_id = (SELECT auth.uid())) OR (SELECT public.is_admin())
    OR ((SELECT public.is_teacher(auth.uid()))
      AND ((SELECT public.has_teacher_permission(auth.uid(), 'mark_attendance')) OR (SELECT public.has_teacher_permission(auth.uid(), 'correct_attendance')) OR (SELECT public.has_teacher_permission(auth.uid(), 'view_students')) OR (SELECT public.has_teacher_permission(auth.uid(), 'generate_reports')))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), student_id))
);

ALTER POLICY profiles_select_policy ON public.profiles USING (
  (deleted_at IS NULL)
      AND ((id = (SELECT auth.uid())) OR (SELECT public.is_admin())
    OR ((SELECT public.is_teacher(auth.uid()))
      AND (SELECT public.has_teacher_permission(auth.uid(), 'view_students'))
      AND public.is_teacher_assigned_to_student((SELECT auth.uid()), id)))
);
