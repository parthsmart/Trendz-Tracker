-- Rollback for migration 51 (centre reports and suspended centres).
-- Restores is_teacher() and the one-per-week cron index, and removes the new functions.
-- Kept (no data is dropped): staff_report_emails and report_log.centre_id. They are
-- unused once the functions are gone; drop them by hand only if you are sure.
-- Deploy the previous site code first: the new API calls the functions removed here.

CREATE OR REPLACE FUNCTION public.is_teacher(p_uid uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT role = 'teacher' AND active = true
     FROM public.profiles
     WHERE id = p_uid),
    false
  );
$function$;

-- The old index: one scheduled network send per week. Centre rows (if any were sent)
-- are left out of it, so no row has to change. The old code only writes centre_id NULL.
CREATE UNIQUE INDEX IF NOT EXISTS idx_report_log_cron_once
  ON public.report_log (week_start)
  WHERE kind = 'cron' AND status IN ('sending', 'sent') AND centre_id IS NULL;
DROP INDEX IF EXISTS public.idx_report_log_cron_once_centre;

DROP FUNCTION IF EXISTS public.weekly_report_recipients();
DROP FUNCTION IF EXISTS public.weekly_report_data_for_centre(uuid);
DROP FUNCTION IF EXISTS public.set_my_report_email(text);
DROP FUNCTION IF EXISTS public.my_report_email();
DROP FUNCTION IF EXISTS public.my_centre_status();
DROP FUNCTION IF EXISTS public.account_centre_active(uuid);
