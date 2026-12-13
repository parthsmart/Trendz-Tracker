-- 69_homework_auto_credit.sql
-- Homework that ticks itself off (top-10 idea 3).
--
-- Today a Basics or Flash homework only counts a session started from the homework
-- card (bound by settings.homework_id). Children mostly practise from the Practice
-- page, so homework stays "not done" although they did the work. With the
-- `homework_auto` switch on, homework_auto_credit() (called by the student's own app)
-- credits matching practice the student already finished:
--   * Basics: same category (if set), session length at least the assigned length,
--     with its saved result in public.results.
--   * Flash: same digits / count / mode / speed where the homework sets them, with its
--     saved result in public.activity_results.
--   * Only submitted drill sessions of the caller, started on or after assigned_date
--     and not after due_date, never credited to any homework before and not bound to
--     another homework. Up to the sessions still needed. Marked "auto" in history.
-- Elements, Memoriad, Main Round and paper homework are unchanged.
-- Switch starts as Only me. Safe to run twice.

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('homework_auto', 'Homework ticks itself off', 'Practice',
   'Basics and Flash homework count matching practice the student already did, not only sessions started from the homework card.', 'owner_only', 96)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

CREATE OR REPLACE FUNCTION public.homework_auto_credit()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_me uuid := auth.uid();
  a record;
  s record;
  v_comp record;
  v_progress integer;
  v_history jsonb;
  v_added integer;
  v_total integer := 0;
  v_done uuid[] := ARRAY[]::uuid[];
  v_now timestamptz := now();
  v_dur integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_me AND role = 'student' AND active) THEN
    RETURN jsonb_build_object('credited', 0, 'completed', '[]'::jsonb);
  END IF;
  IF NOT public.feature_allowed('homework_auto') THEN
    RETURN jsonb_build_object('credited', 0, 'completed', '[]'::jsonb, 'off', true);
  END IF;

  FOR a IN
    SELECT h.* FROM public.homework_assignments h
     WHERE h.activity_type IN ('basics', 'flash')
       AND h.assigned_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date
       AND (h.due_date IS NULL OR h.due_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 1)
       AND public.is_student_homework_recipient(h.id, v_me)
     ORDER BY h.assigned_date, h.created_at
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext(a.id::text), hashtext(v_me::text));
    SELECT * INTO v_comp FROM public.homework_completions
     WHERE assignment_id = a.id AND student_id = v_me FOR UPDATE;
    v_progress := COALESCE(v_comp.progress_count, 0);
    v_history := COALESCE(v_comp.submission_history, '[]'::jsonb);
    CONTINUE WHEN v_comp.status = 'completed' OR v_progress >= COALESCE(a.required_count, 1);
    v_added := 0;

    FOR s IN
      SELECT d.* FROM public.drill_sessions d
       WHERE d.student_id = v_me
         AND d.status = 'submitted'
         AND d.activity_type = CASE a.activity_type WHEN 'flash' THEN 'flash_anzan' ELSE 'basics' END
         AND d.started_at::date >= a.assigned_date
         AND (a.due_date IS NULL OR d.started_at::date <= a.due_date)
         AND (d.result_id IS NOT NULL OR d.result_row_id IS NOT NULL)
         -- never credited to any homework, never bound to another homework
         AND NOT EXISTS (SELECT 1 FROM public.homework_completions hc
                          WHERE hc.session_id = d.id
                             OR hc.submission_history @> jsonb_build_array(jsonb_build_object('session_id', d.id::text)))
         AND NOT EXISTS (SELECT 1 FROM public.homework_bound_sessions b
                          WHERE b.session_id = d.id AND b.assignment_id <> a.id)
         AND (d.settings ->> 'homework_id' IS NULL OR d.settings ->> 'homework_id' = a.id::text)
       ORDER BY d.started_at
    LOOP
      EXIT WHEN v_progress + v_added >= COALESCE(a.required_count, 1);
      IF a.activity_type = 'basics' THEN
        CONTINUE WHEN a.category_id IS NOT NULL
          AND (s.settings ->> 'category_id') IS DISTINCT FROM a.category_id::text;
        IF a.duration_seconds IS NOT NULL THEN
          v_dur := COALESCE(NULLIF(s.settings ->> 'duration_seconds', '')::numeric::int,
                            NULLIF(s.settings ->> 'time_limit_seconds', '')::numeric::int,
                            s.min_seconds::int);
          CONTINUE WHEN v_dur IS NULL OR v_dur < a.duration_seconds;
        END IF;
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.results r
                                   WHERE (r.id = s.result_id OR r.id = s.result_row_id)
                                     AND r.student_id = v_me
                                     AND (a.category_id IS NULL OR r.category_id = a.category_id));
      ELSE
        CONTINUE WHEN a.settings ->> 'digits' IS NOT NULL
          AND (s.settings ->> 'digits') IS DISTINCT FROM (a.settings ->> 'digits');
        CONTINUE WHEN a.settings ->> 'count' IS NOT NULL
          AND (s.settings ->> 'count') IS DISTINCT FROM (a.settings ->> 'count');
        CONTINUE WHEN a.settings ->> 'mode' IS NOT NULL
          AND (s.settings ->> 'mode') IS DISTINCT FROM (a.settings ->> 'mode');
        CONTINUE WHEN a.settings ->> 'speed_ms' IS NOT NULL
          AND (s.settings ->> 'speed_ms') IS DISTINCT FROM (a.settings ->> 'speed_ms');
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.activity_results ar
                                   WHERE (ar.id = s.result_id OR ar.id = s.result_row_id)
                                     AND ar.student_id = v_me AND ar.activity_type = 'flash_anzan');
      END IF;

      v_history := v_history || jsonb_build_array(jsonb_build_object(
        'session_id', s.id::text, 'submitted_at', v_now, 'auto', true, 'score', s.settings -> 'score'));
      v_added := v_added + 1;
    END LOOP;

    IF v_added > 0 THEN
      v_progress := v_progress + v_added;
      INSERT INTO public.homework_completions (assignment_id, student_id, progress_count, status,
                                               submission_history, completed_at, updated_at)
      VALUES (a.id, v_me, v_progress,
              CASE WHEN v_progress >= COALESCE(a.required_count, 1) THEN 'completed' ELSE 'in_progress' END,
              v_history,
              CASE WHEN v_progress >= COALESCE(a.required_count, 1) THEN v_now END, v_now)
      ON CONFLICT (assignment_id, student_id) DO UPDATE SET
        progress_count = EXCLUDED.progress_count,
        status = EXCLUDED.status,
        submission_history = EXCLUDED.submission_history,
        completed_at = COALESCE(homework_completions.completed_at, EXCLUDED.completed_at),
        updated_at = v_now;
      v_total := v_total + v_added;
      IF v_progress >= COALESCE(a.required_count, 1) THEN v_done := v_done || a.id; END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('credited', v_total, 'completed', to_jsonb(v_done));
END;
$$;
REVOKE ALL ON FUNCTION public.homework_auto_credit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.homework_auto_credit() TO authenticated, service_role;
