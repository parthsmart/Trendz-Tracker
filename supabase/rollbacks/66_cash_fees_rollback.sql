-- Rollback for 66_cash_fees.sql
-- Puts back the owner/director-only fee lists of migration 56 and removes cash recording.
-- The method / receipt_no / recorded_by columns and the UPI-or-cash check stay: cash rows
-- already saved must not be lost (no hard deletes), and the old "utr is 12 digits" rule
-- would reject them.
DROP FUNCTION IF EXISTS public.fee_record_cash(uuid, integer, date, text);
DROP FUNCTION IF EXISTS public.fee_payments_list(text);

CREATE OR REPLACE FUNCTION public.fee_payments_list(p_status text DEFAULT 'pending')
RETURNS TABLE (id uuid, student_id uuid, student_name text, student_code text, centre_id uuid, centre_name text,
               amount integer, utr text, paid_on date, screenshot_path text, status text, reject_reason text,
               period_start date, paid_until date, decided_by_name text, decided_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_network_admin() THEN
    RAISE EXCEPTION 'Only the owner or a director can see fee payments.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT f.id, f.student_id, p.full_name, p.student_code, p.centre_id, c.name,
         f.amount, f.utr, f.paid_on, f.screenshot_path, f.status, f.reject_reason,
         f.period_start, f.paid_until, d.full_name, f.decided_at, f.created_at
    FROM public.fee_payments f
    JOIN public.profiles p ON p.id = f.student_id
    LEFT JOIN public.centres c ON c.id = p.centre_id
    LEFT JOIN public.profiles d ON d.id = f.decided_by
   WHERE COALESCE(p_status, 'all') = 'all' OR f.status = p_status
   ORDER BY f.created_at DESC
   LIMIT 2000;
END;
$$;

-- One row per active student with the facts needed for Due / Pending / Paid.
CREATE OR REPLACE FUNCTION public.fee_overview()
RETURNS TABLE (student_id uuid, student_name text, student_code text, level text, centre_id uuid, centre_name text,
               paid_until date, pending_id uuid, last_status text, last_reject_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_network_admin() THEN
    RAISE EXCEPTION 'Only the owner or a director can see fee payments.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.student_code, p.level, p.centre_id, c.name,
         (SELECT max(f.paid_until) FROM public.fee_payments f WHERE f.student_id = p.id AND f.status = 'approved'),
         (SELECT f.id FROM public.fee_payments f WHERE f.student_id = p.id AND f.status = 'pending' LIMIT 1),
         l.status, l.reject_reason
    FROM public.profiles p
    LEFT JOIN public.centres c ON c.id = p.centre_id
    LEFT JOIN LATERAL (
      SELECT f.status, f.reject_reason FROM public.fee_payments f
       WHERE f.student_id = p.id ORDER BY f.created_at DESC LIMIT 1) l ON true
   WHERE p.role = 'student' AND p.active AND p.deleted_at IS NULL
   ORDER BY c.name NULLS LAST, p.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.fee_payments_list(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_overview() FROM PUBLIC, anon;

DROP FUNCTION IF EXISTS public.fee_staff_centre();
GRANT EXECUTE ON FUNCTION public.fee_payments_list(text), public.fee_overview() TO authenticated, service_role;
