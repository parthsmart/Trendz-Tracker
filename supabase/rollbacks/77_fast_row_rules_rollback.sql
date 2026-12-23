-- Rollback for 77_fast_row_rules.sql: the same read rules, checked per row as before.

ALTER POLICY results_select_policy ON public.results USING (
  (student_id = auth.uid()) OR public.is_admin()
    OR (public.is_teacher(auth.uid())
      AND (public.has_teacher_permission(auth.uid(), 'view_students'::text) OR public.has_teacher_permission(auth.uid(), 'review_scores'::text) OR public.has_teacher_permission(auth.uid(), 'generate_reports'::text))
      AND public.is_teacher_assigned_to_student(auth.uid(), student_id))
);

ALTER POLICY activity_results_select_policy ON public.activity_results USING (
  (student_id = auth.uid()) OR public.is_admin()
    OR (public.is_teacher(auth.uid())
      AND (public.has_teacher_permission(auth.uid(), 'view_students'::text) OR public.has_teacher_permission(auth.uid(), 'review_scores'::text) OR public.has_teacher_permission(auth.uid(), 'generate_reports'::text))
      AND public.is_teacher_assigned_to_student(auth.uid(), student_id))
);

ALTER POLICY student_xp_events_select ON public.student_xp_events USING (
  (student_id = auth.uid()) OR public.is_admin()
    OR (public.is_teacher(auth.uid())
      AND public.is_teacher_assigned_to_student(auth.uid(), student_id)
      AND (public.has_teacher_permission(auth.uid(), 'view_students'::text) OR public.has_teacher_permission(auth.uid(), 'generate_reports'::text)))
);

ALTER POLICY simple_practice_results_select ON public.simple_practice_results USING (
  (student_id = auth.uid()) OR public.is_admin()
    OR (public.is_teacher(auth.uid())
      AND public.is_teacher_assigned_to_student(auth.uid(), student_id))
);

ALTER POLICY drill_sessions_admin_read ON public.drill_sessions USING (
  public.is_admin()
);

ALTER POLICY student_rounds_select ON public.student_rounds USING (
  (student_id = auth.uid()) OR public.is_admin()
);

ALTER POLICY student_rounds_teacher_select ON public.student_rounds USING (
  public.is_teacher(auth.uid())
      AND (public.has_teacher_permission(auth.uid(), 'view_students'::text) OR public.has_teacher_permission(auth.uid(), 'review_scores'::text) OR public.has_teacher_permission(auth.uid(), 'generate_reports'::text))
      AND public.is_teacher_assigned_to_student(auth.uid(), student_id)
);

ALTER POLICY attendance_read ON public.attendance USING (
  (student_id = auth.uid()) OR public.is_admin()
    OR (public.is_teacher(auth.uid())
      AND (public.has_teacher_permission(auth.uid(), 'mark_attendance'::text) OR public.has_teacher_permission(auth.uid(), 'correct_attendance'::text) OR public.has_teacher_permission(auth.uid(), 'view_students'::text) OR public.has_teacher_permission(auth.uid(), 'generate_reports'::text))
      AND public.is_teacher_assigned_to_student(auth.uid(), student_id))
);

ALTER POLICY profiles_select_policy ON public.profiles USING (
  (deleted_at IS NULL)
      AND ((id = auth.uid()) OR public.is_admin()
    OR (public.is_teacher(auth.uid())
      AND public.has_teacher_permission(auth.uid(), 'view_students'::text)
      AND public.is_teacher_assigned_to_student(auth.uid(), id)))
);
