-- Multi-centre step 5e: each centre's weekly email goes to its heads, and people of a
-- suspended or archived centre can't work in the app.
--
--   * staff_report_emails: a head or vice head saves the address their centre's weekly
--     report goes to (sign-in addresses are not real inboxes). Read and written only
--     through my_report_email() / set_my_report_email().
--   * weekly_report_data_for_centre(centre): the weekly report for one centre's
--     students. weekly_report_data() (the network report) is not changed.
--   * weekly_report_recipients(): active centres with the addresses of their active
--     heads and vice heads. Service role only.
--   * report_log.centre_id: one scheduled send per week per centre (NULL = the network
--     report, exactly as before).
--   * account_centre_active(person) and my_centre_status(): owners, directors and people
--     without a centre are always fine; everyone else needs an active centre.
--     is_teacher() now also needs it, so a suspended centre's teachers lose their staff
--     rights in the database too (my_role() already did this for heads).
--
-- Nothing is deleted. With one active centre (production today) nobody loses access.
-- Rollback: supabase/rollbacks/51_centre_reports_and_suspension_rollback.sql

-- 1. Centre status -----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.account_centre_active(p_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.profiles p
      JOIN public.centres c ON c.id = p.centre_id
     WHERE p.id = p_uid
       AND p.role NOT IN ('owner', 'director', 'admin')
       AND c.status <> 'active');
$function$;

REVOKE ALL ON FUNCTION public.account_centre_active(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_centre_active(uuid) TO service_role;

-- 'active', 'suspended' or 'archived' for the signed-in person (NULL when signed out).
CREATE OR REPLACE FUNCTION public.my_centre_status()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
           WHEN p.id IS NULL THEN NULL
           WHEN p.role IN ('owner', 'director', 'admin') OR p.centre_id IS NULL THEN 'active'
           ELSE COALESCE(c.status, 'active')
         END
    FROM (SELECT auth.uid() AS uid) me
    LEFT JOIN public.profiles p ON p.id = me.uid
    LEFT JOIN public.centres c ON c.id = p.centre_id;
$function$;

REVOKE ALL ON FUNCTION public.my_centre_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_centre_status() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_teacher(p_uid uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT role = 'teacher' AND active = true AND public.account_centre_active(p_uid)
     FROM public.profiles
     WHERE id = p_uid),
    false
  );
$function$;

-- 2. Where each head's weekly report goes ------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_report_emails (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (length(email) <= 120 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_report_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_report_emails FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_report_emails TO service_role;

CREATE OR REPLACE FUNCTION public.my_report_email()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT e.email FROM public.staff_report_emails e WHERE e.profile_id = auth.uid();
$function$;

-- Saves (or, with an empty value, removes) the caller's report address.
-- Only an active centre head or vice head can have one.
CREATE OR REPLACE FUNCTION public.set_my_report_email(p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_email text := lower(trim(COALESCE(p_email, '')));
BEGIN
  IF v_me IS NULL OR COALESCE(public.my_role(), '') NOT IN ('centre_head', 'vice_centre_head') THEN
    RAISE EXCEPTION 'Only a centre head or vice head can set this.' USING ERRCODE = '42501';
  END IF;
  IF v_email = '' THEN
    DELETE FROM public.staff_report_emails WHERE profile_id = v_me;
    RETURN NULL;
  END IF;
  IF length(v_email) > 120 OR v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.' USING ERRCODE = '22023';
  END IF;
  IF v_email LIKE '%@trendz.local' THEN
    RAISE EXCEPTION 'Please use a real inbox, not a sign-in address.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.staff_report_emails (profile_id, email, updated_at)
  VALUES (v_me, v_email, now())
  ON CONFLICT (profile_id) DO UPDATE SET email = EXCLUDED.email, updated_at = now();
  RETURN v_email;
END;
$function$;

REVOKE ALL ON FUNCTION public.my_report_email() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_report_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_report_email() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_report_email(text) TO authenticated, service_role;

-- 3. One centre's weekly report ----------------------------------------------------------
-- Same shape as weekly_report_data(), plus 'centre'. Students, needs attention and
-- milestones are the centre's students; sessions and weekly tests count only them.

CREATE OR REPLACE FUNCTION public.weekly_report_data_for_centre(p_centre uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_from date;
  v_to date;
  v_today date := public.today_ist();
  v_centre record;
BEGIN
  SELECT id, name, code INTO v_centre FROM public.centres WHERE id = p_centre;
  IF NOT FOUND THEN RAISE EXCEPTION 'Centre not found.'; END IF;
  SELECT b.d_from, b.d_to INTO v_from, v_to FROM public.period_bounds('week') b;

  RETURN jsonb_build_object(
    'centre', jsonb_build_object('id', v_centre.id, 'name', v_centre.name, 'code', v_centre.code),
    'week_start', v_from,
    'week_end', v_to,
    'generated_on', v_today,
    'summary', (
      SELECT jsonb_build_object(
        'active_students', (SELECT count(*) FROM public.profiles p
                             WHERE p.role = 'student' AND p.active AND p.centre_id = p_centre),
        'students_with_entries', (
          SELECT count(*) FROM public.profiles p
           WHERE p.role = 'student' AND p.active AND p.centre_id = p_centre
             AND EXISTS (SELECT 1 FROM public.results r
                          WHERE r.student_id = p.id AND r.entry_date BETWEEN v_from AND v_to AND r.total > 0)),
        'accuracy', (
          SELECT CASE WHEN sum(r.total) > 0 THEN round(100.0 * sum(r.correct) / sum(r.total), 1) END
            FROM public.results r JOIN public.profiles p ON p.id = r.student_id
           WHERE p.role = 'student' AND p.active AND p.centre_id = p_centre
             AND r.entry_date BETWEEN v_from AND v_to AND r.total > 0 AND r.correct IS NOT NULL))),
    'students', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'code', p.student_code, 'name', p.full_name, 'level', p.level,
               'practice_days', public.practice_days_for(p.id, v_from, v_to),
               'entries', ps.n_entries, 'accuracy', ps.accuracy_pct, 'qpm', ps.qpm,
               'streak', sc.current_streak,
               'points', public.points_for(p.id, v_from, v_to))
             ORDER BY p.level NULLS LAST, p.full_name)
        FROM public.profiles p
        CROSS JOIN LATERAL public.practice_stats_for(p.id, v_from, v_to) ps
        CROSS JOIN LATERAL public.streak_calc(p.id) sc
       WHERE p.role = 'student' AND p.active AND p.centre_id = p_centre), '[]'::jsonb),
    'needs_attention', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'code', p.student_code, 'name', p.full_name, 'level', p.level,
               'last_entry', le.d,
               'days_ago', CASE WHEN le.d IS NULL THEN NULL ELSE v_today - le.d END)
             ORDER BY le.d NULLS FIRST, p.full_name)
        FROM public.profiles p
        CROSS JOIN LATERAL (SELECT max(r.entry_date) AS d FROM public.results r WHERE r.student_id = p.id) le
       WHERE p.role = 'student' AND p.active AND p.centre_id = p_centre
         AND (le.d IS NULL OR v_today - le.d >= 3)), '[]'::jsonb),
    'milestones', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'code', m.student_code, 'name', m.full_name, 'level', m.level,
               'milestone', m.milestone, 'streak', m.current_streak)
             ORDER BY m.milestone DESC, m.full_name)
        FROM public.milestones_recent(7) m
        JOIN public.profiles mp ON mp.id = m.student_id
       WHERE mp.centre_id = p_centre), '[]'::jsonb),
    'sessions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'date', s.session_date, 'title', s.title, 'type', s.session_type,
               'present', c.n_p, 'absent', c.n_a, 'excused', c.n_e)
             ORDER BY s.session_date)
        FROM public.attendance_sessions s
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE a.status = 'present') AS n_p,
                 count(*) FILTER (WHERE a.status = 'absent') AS n_a,
                 count(*) FILTER (WHERE a.status = 'excused') AS n_e,
                 count(*) AS n_all
            FROM public.attendance a
            JOIN public.profiles ap ON ap.id = a.student_id
           WHERE a.session_id = s.id AND ap.centre_id = p_centre) c
       WHERE s.session_date BETWEEN v_from AND v_to AND c.n_all > 0), '[]'::jsonb),
    'weekly_tests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'date', t.test_date, 'title', t.title,
               'scores', (SELECT count(*) FROM public.weekly_test_scores s
                            JOIN public.profiles sp ON sp.id = s.student_id
                           WHERE s.test_id = t.id AND sp.centre_id = p_centre))
             ORDER BY t.test_date)
        FROM public.weekly_tests t
       WHERE t.test_date BETWEEN v_from AND v_to
         AND (t.centre_id IS NULL OR t.centre_id = p_centre)), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.weekly_report_data_for_centre(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.weekly_report_data_for_centre(uuid) TO service_role;

-- 4. Who gets each centre's report -------------------------------------------------------

CREATE OR REPLACE FUNCTION public.weekly_report_recipients()
 RETURNS TABLE(centre_id uuid, centre_name text, centre_code text, emails text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id, c.name, c.code, array_agg(DISTINCT e.email ORDER BY e.email)
    FROM public.centres c
    JOIN public.profiles p ON p.centre_id = c.id
    JOIN public.staff_report_emails e ON e.profile_id = p.id
   WHERE c.status = 'active'
     AND p.role IN ('centre_head', 'vice_centre_head')
     AND p.active AND p.deleted_at IS NULL
   GROUP BY c.id, c.name, c.code
   ORDER BY c.code;
$function$;

REVOKE ALL ON FUNCTION public.weekly_report_recipients() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.weekly_report_recipients() TO service_role;

-- 5. report_log: one scheduled send per week per centre ----------------------------------

ALTER TABLE public.report_log ADD COLUMN IF NOT EXISTS centre_id uuid REFERENCES public.centres(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_report_log_cron_once_centre
  ON public.report_log (week_start, COALESCE(centre_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE kind = 'cron' AND status IN ('sending', 'sent');
DROP INDEX IF EXISTS public.idx_report_log_cron_once;
