-- Rollback for 63_auto_pause_idle_students.sql.
-- Stops the nightly job and removes the functions and trigger. Student accounts keep
-- whatever active state they have; switch paused students back on first if wanted:
--   UPDATE public.profiles p SET active = true FROM public.student_activity_state s
--    WHERE s.student_id = p.id AND s.deactivated_reason = 'inactivity' AND NOT p.active;
-- The three tables are kept (no data is deleted); drop them by hand once not needed.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'trendz_pause_idle_students';
  END IF;
END $$;
DROP TRIGGER IF EXISTS student_active_changed ON public.profiles;
DROP FUNCTION IF EXISTS public.student_active_changed();
DROP FUNCTION IF EXISTS public.run_inactivity_pause();
DROP FUNCTION IF EXISTS public.inactivity_set_days(integer);
DROP FUNCTION IF EXISTS public.my_account_status();
DROP FUNCTION IF EXISTS public.inactivity_overview(uuid);
DROP FUNCTION IF EXISTS public.set_student_active(uuid, boolean);
DROP FUNCTION IF EXISTS public.can_set_student_active(uuid);
DROP FUNCTION IF EXISTS public.student_idle_status();
DROP FUNCTION IF EXISTS public.student_last_practice();
UPDATE public.feature_flags SET state = 'off' WHERE key = 'auto_pause_idle';
