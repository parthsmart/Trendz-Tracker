-- =============================================================================
-- 66: Fees paid in cash. Heads record them; UPI stays as it is.
--
--   * fee_payments gets method ('upi' | 'cash'), receipt_no and recorded_by.
--     A cash row has no UTR (utr is now NULL for cash, still 12 digits for UPI).
--   * fee_record_cash(student, amount, paid_on, receipt_no) saves an approved cash
--     payment straight away (the person taking the money is the check). Paid-until
--     moves on one year exactly as an approved UPI claim does (renewing early carries
--     on from the current paid-until date). Logged in role_audit as 'fee_cash'.
--     Owners and directors: any student. Centre heads and vice heads: students of
--     their own centre. Refused while the student has a UPI claim waiting for a check.
--   * fee_overview() and fee_payments_list() now also open for centre heads and vice
--     heads, limited to their centre, so they can see who is due and record cash.
--     Approving or rejecting UPI claims stays with the owner and directors.
--
-- Safe to run twice. Rollback: supabase/rollbacks/66_cash_fees_rollback.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.fee_payments ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'upi';
ALTER TABLE public.fee_payments ADD COLUMN IF NOT EXISTS receipt_no text;
ALTER TABLE public.fee_payments ADD COLUMN IF NOT EXISTS recorded_by uuid;
ALTER TABLE public.fee_payments ALTER COLUMN utr DROP NOT NULL;

-- The old "utr is 12 digits" check becomes "12 digits for UPI, empty for cash".
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.fee_payments'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%utr%'
       AND conname NOT IN ('fee_payments_method_utr_check')
  LOOP
    EXECUTE format('ALTER TABLE public.fee_payments DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.fee_payments DROP CONSTRAINT IF EXISTS fee_payments_method_check;
ALTER TABLE public.fee_payments ADD CONSTRAINT fee_payments_method_check CHECK (method IN ('upi', 'cash'));
ALTER TABLE public.fee_payments DROP CONSTRAINT IF EXISTS fee_payments_method_utr_check;
ALTER TABLE public.fee_payments ADD CONSTRAINT fee_payments_method_utr_check CHECK (
  (method = 'upi' AND utr IS NOT NULL AND utr ~ '^[0-9]{12}$') OR (method = 'cash' AND utr IS NULL));
ALTER TABLE public.fee_payments DROP CONSTRAINT IF EXISTS fee_payments_receipt_check;
ALTER TABLE public.fee_payments ADD CONSTRAINT fee_payments_receipt_check CHECK (
  receipt_no IS NULL OR char_length(receipt_no) BETWEEN 1 AND 40);

COMMENT ON COLUMN public.fee_payments.method IS 'upi (family sent a UTR) or cash (recorded by staff, migration 66).';
COMMENT ON COLUMN public.fee_payments.receipt_no IS 'Paper receipt number for a cash payment, if the centre gives one.';

-- ---------------------------------------------------------------------------
-- 2. Who may handle fees for a student (internal)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fee_staff_centre()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_centre uuid;
BEGIN
  -- NULL for owners / directors (every centre); the own centre for heads; error otherwise.
  IF public.is_network_admin() THEN
    RETURN NULL;
  END IF;
  IF public.my_role() IN ('centre_head', 'vice_centre_head') THEN
    v_centre := public.my_centre();
    IF v_centre IS NOT NULL AND public.is_centre_admin(v_centre) THEN
      RETURN v_centre;
    END IF;
  END IF;
  RAISE EXCEPTION 'Only the owner, a director or a centre head can see fee payments.' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.fee_staff_centre() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Record a cash payment
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fee_record_cash(p_student uuid, p_amount integer, p_paid_on date,
                                                  p_receipt_no text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_centre  uuid;
  v_stu     public.profiles;
  v_receipt text := NULLIF(btrim(COALESCE(p_receipt_no, '')), '');
  v_prev    date;
  v_start   date;
  v_until   date;
  f         public.fee_payments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  v_centre := public.fee_staff_centre();
  SELECT * INTO v_stu FROM public.profiles WHERE id = p_student FOR UPDATE;
  IF NOT FOUND OR v_stu.role <> 'student' OR v_stu.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Student not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_centre IS NOT NULL AND v_stu.centre_id IS DISTINCT FROM v_centre THEN
    RAISE EXCEPTION 'You can only record fees for students of your centre.' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount < 1 OR p_amount > 1000000 THEN
    RAISE EXCEPTION 'Enter an amount between 1 and 10,00,000 rupees.' USING ERRCODE = '22023';
  END IF;
  IF p_paid_on IS NULL OR p_paid_on > public.fee_today() OR p_paid_on < public.fee_today() - 400 THEN
    RAISE EXCEPTION 'Enter the day the cash was paid (not in the future, at most about a year ago).' USING ERRCODE = '22023';
  END IF;
  IF v_receipt IS NOT NULL AND char_length(v_receipt) > 40 THEN
    RAISE EXCEPTION 'The receipt number is too long (40 characters at most).' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fee_payments WHERE student_id = p_student AND status = 'pending') THEN
    RAISE EXCEPTION 'This student has a UPI payment waiting for a check. It must be approved or rejected first.' USING ERRCODE = '55000';
  END IF;

  v_prev := public.fee_paid_until(p_student);
  v_start := GREATEST(p_paid_on, COALESCE(v_prev, p_paid_on));
  v_until := public.fee_add_year(v_start);

  INSERT INTO public.fee_payments (student_id, amount, utr, paid_on, status, period_start, paid_until,
                                   decided_by, decided_at, method, receipt_no, recorded_by)
  VALUES (p_student, p_amount, NULL, p_paid_on, 'approved', v_start, v_until,
          auth.uid(), now(), 'cash', v_receipt, auth.uid())
  RETURNING * INTO f;

  INSERT INTO public.role_audit (actor_id, actor_role, target_id, centre_id, action, before, after)
  VALUES (auth.uid(), public.my_role(), p_student, v_stu.centre_id, 'fee_cash',
          jsonb_build_object('paid_until', v_prev),
          jsonb_build_object('payment_id', f.id, 'method', 'cash', 'amount', f.amount, 'paid_on', f.paid_on,
                             'receipt_no', f.receipt_no, 'period_start', f.period_start, 'paid_until', f.paid_until));

  RETURN jsonb_build_object('id', f.id, 'student_id', f.student_id, 'status', f.status, 'method', f.method,
                            'period_start', f.period_start, 'paid_until', f.paid_until);
END;
$$;
REVOKE ALL ON FUNCTION public.fee_record_cash(uuid, integer, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fee_record_cash(uuid, integer, date, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Lists open for heads (their centre); method and receipt shown
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fee_payments_list(text);
CREATE FUNCTION public.fee_payments_list(p_status text DEFAULT 'pending')
RETURNS TABLE (id uuid, student_id uuid, student_name text, student_code text, centre_id uuid, centre_name text,
               amount integer, utr text, paid_on date, screenshot_path text, status text, reject_reason text,
               period_start date, paid_until date, decided_by_name text, decided_at timestamptz, created_at timestamptz,
               method text, receipt_no text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_centre uuid := public.fee_staff_centre();
BEGIN
  RETURN QUERY
  SELECT f.id, f.student_id, p.full_name, p.student_code, p.centre_id, c.name,
         f.amount, f.utr, f.paid_on, f.screenshot_path, f.status, f.reject_reason,
         f.period_start, f.paid_until, d.full_name, f.decided_at, f.created_at,
         f.method, f.receipt_no
    FROM public.fee_payments f
    JOIN public.profiles p ON p.id = f.student_id
    LEFT JOIN public.centres c ON c.id = p.centre_id
    LEFT JOIN public.profiles d ON d.id = f.decided_by
   WHERE (COALESCE(p_status, 'all') = 'all' OR f.status = p_status)
     AND (v_centre IS NULL OR p.centre_id = v_centre)
   ORDER BY f.created_at DESC
   LIMIT 2000;
END;
$$;
REVOKE ALL ON FUNCTION public.fee_payments_list(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fee_payments_list(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fee_overview()
RETURNS TABLE (student_id uuid, student_name text, student_code text, level text, centre_id uuid, centre_name text,
               paid_until date, pending_id uuid, last_status text, last_reject_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_centre uuid := public.fee_staff_centre();
BEGIN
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
     AND (v_centre IS NULL OR p.centre_id = v_centre)
   ORDER BY c.name NULLS LAST, p.full_name;
END;
$$;
REVOKE ALL ON FUNCTION public.fee_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fee_overview() TO authenticated, service_role;
