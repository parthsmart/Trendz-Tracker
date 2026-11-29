-- 56_upi_fees.sql
-- Yearly fee collection through plain UPI (no payment gateway, no fees).
--
-- * fee_settings (one row): payee UPI ID, payee name, yearly amount. The owner types
--   these in on /pages/fee-settings.html. Nothing is hard-coded here.
-- * fee_notify_emails (one row): addresses that get an email for each new claim.
--   Only the owner can read or change them (directors and students never see them).
-- * fee_payments: one row per "I've paid" claim (12-digit UTR, payment date, optional
--   screenshot in the private fee-proofs bucket). Owner / director approve or reject.
--   Approving sets paid_until one year on (from the payment date, or from the current
--   paid-until date when the student renews early, so nobody loses days).
-- * Every approve / reject / settings change is written to role_audit.
-- * All access goes through SECURITY DEFINER RPCs; the tables have RLS on and no
--   policies, so a direct select or write from the site is refused.
-- * Feature switches: fees (owner_only) and fee_due_banner (off).
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_settings (
  id            smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  payee_upi     text CHECK (payee_upi IS NULL OR payee_upi ~ '^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$'),
  payee_name    text CHECK (payee_name IS NULL OR char_length(payee_name) BETWEEN 1 AND 60),
  annual_amount integer NOT NULL DEFAULT 1200 CHECK (annual_amount BETWEEN 1 AND 1000000),
  period        text NOT NULL DEFAULT 'yearly' CHECK (period IN ('yearly')),
  updated_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.fee_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.fee_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fee_settings FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.fee_notify_emails (
  id         smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  emails     text[] NOT NULL DEFAULT '{}' CHECK (cardinality(emails) <= 5),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.fee_notify_emails (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.fee_notify_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fee_notify_emails FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.fee_payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount          integer NOT NULL CHECK (amount > 0),
  utr             text NOT NULL CHECK (utr ~ '^[0-9]{12}$'),
  paid_on         date NOT NULL,
  screenshot_path text CHECK (screenshot_path IS NULL OR char_length(screenshot_path) <= 200),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reject_reason   text CHECK (reject_reason IS NULL OR char_length(reject_reason) <= 300),
  period_start    date,
  paid_until      date,
  decided_by      uuid,
  decided_at      timestamptz,
  notified_at     timestamptz,
  receipt_sent_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'approved' OR (paid_until IS NOT NULL AND period_start IS NOT NULL)),
  CHECK (status <> 'rejected' OR reject_reason IS NOT NULL)
);
-- A UTR can back only one live claim. A rejected claim frees its UTR (for example
-- when the centre rejected it because of a typo elsewhere in the claim).
CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_utr_live_idx ON public.fee_payments (utr) WHERE status <> 'rejected';
-- At most one claim waiting for a check per student.
CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_one_pending_idx ON public.fee_payments (student_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS fee_payments_student_idx ON public.fee_payments (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS fee_payments_status_idx ON public.fee_payments (status, created_at DESC);
ALTER TABLE public.fee_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fee_payments FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------
-- One year on, clamped to the month end (29 Feb 2028 -> 28 Feb 2029).
-- Mirrored by addOneYear() in shared/fees.js.
CREATE OR REPLACE FUNCTION public.fee_add_year(p_date date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT (p_date + interval '1 year')::date
$$;

CREATE OR REPLACE FUNCTION public.fee_today()
RETURNS date LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date
$$;

-- Latest approved paid-until date of a student (NULL when never paid).
CREATE OR REPLACE FUNCTION public.fee_paid_until(p_student uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT max(paid_until) FROM public.fee_payments WHERE student_id = p_student AND status = 'approved'
$$;

-- ---------------------------------------------------------------------------
-- 3. Settings
-- ---------------------------------------------------------------------------
-- What a payer needs (no notification emails). Any signed-in active account.
CREATE OR REPLACE FUNCTION public.fee_public_settings()
RETURNS TABLE (payee_upi text, payee_name text, annual_amount integer, period text, configured boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.payee_upi, s.payee_name, s.annual_amount, s.period,
         (s.payee_upi IS NOT NULL AND s.payee_name IS NOT NULL)
    FROM public.fee_settings s
   WHERE s.id = 1 AND public.my_role() IS NOT NULL
$$;

-- Settings page: owner and director. notify_emails is returned to the owner only.
CREATE OR REPLACE FUNCTION public.fee_settings_get()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.fee_settings;
BEGIN
  IF NOT public.is_network_admin() THEN
    RAISE EXCEPTION 'Only the owner or a director can open fee settings.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.fee_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'payee_upi', s.payee_upi,
    'payee_name', s.payee_name,
    'annual_amount', s.annual_amount,
    'period', s.period,
    'updated_at', s.updated_at,
    'can_edit', public.is_owner(),
    'notify_emails', CASE WHEN public.is_owner()
      THEN to_jsonb((SELECT e.emails FROM public.fee_notify_emails e WHERE e.id = 1)) END);
END;
$$;

CREATE OR REPLACE FUNCTION public.fee_settings_save(
  p_payee_upi text, p_payee_name text, p_annual_amount integer, p_notify_emails text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_upi    text := NULLIF(btrim(COALESCE(p_payee_upi, '')), '');
  v_name   text := NULLIF(regexp_replace(btrim(COALESCE(p_payee_name, '')), '\s+', ' ', 'g'), '');
  v_emails text[];
  v_bad    text;
  v_before jsonb;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can change fee settings.' USING ERRCODE = '42501';
  END IF;
  IF v_upi IS NOT NULL AND v_upi !~ '^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$' THEN
    RAISE EXCEPTION 'That does not look like a UPI ID (it should look like name@bank).' USING ERRCODE = '22023';
  END IF;
  IF v_name IS NOT NULL AND char_length(v_name) > 60 THEN
    RAISE EXCEPTION 'Payee name is too long (60 letters at most).' USING ERRCODE = '22023';
  END IF;
  IF p_annual_amount IS NULL OR p_annual_amount < 1 OR p_annual_amount > 1000000 THEN
    RAISE EXCEPTION 'Enter a yearly fee between 1 and 10,00,000 rupees.' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT e ORDER BY e), '{}') INTO v_emails
    FROM (SELECT lower(btrim(x)) AS e FROM unnest(COALESCE(p_notify_emails, '{}')) x) t
   WHERE e <> '';
  SELECT e INTO v_bad FROM unnest(v_emails) e
   WHERE e !~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' OR char_length(e) > 254 LIMIT 1;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'One of the notification emails is not a valid address.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_emails) > 5 THEN
    RAISE EXCEPTION 'Add at most 5 notification emails.' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object('payee_upi', payee_upi, 'payee_name', payee_name, 'annual_amount', annual_amount)
    INTO v_before FROM public.fee_settings WHERE id = 1;
  UPDATE public.fee_settings
     SET payee_upi = v_upi, payee_name = v_name, annual_amount = p_annual_amount,
         updated_by = auth.uid(), updated_at = now()
   WHERE id = 1;
  UPDATE public.fee_notify_emails
     SET emails = v_emails, updated_by = auth.uid(), updated_at = now()
   WHERE id = 1;
  -- The audit keeps the count of addresses, never the addresses (directors read role_audit).
  INSERT INTO public.role_audit (actor_id, actor_role, target_id, centre_id, action, before, after)
  VALUES (auth.uid(), public.my_role(), NULL, NULL, 'fee_settings_update', v_before,
          jsonb_build_object('payee_upi', v_upi, 'payee_name', v_name, 'annual_amount', p_annual_amount,
                             'notify_email_count', cardinality(v_emails)));
  RETURN public.fee_settings_get();
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Student side
-- ---------------------------------------------------------------------------
-- The signed-in student's own claims, newest first.
CREATE OR REPLACE FUNCTION public.fee_my_claims()
RETURNS TABLE (id uuid, amount integer, utr text, paid_on date, screenshot_path text, status text,
               reject_reason text, period_start date, paid_until date, decided_at timestamptz, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.id, f.amount, f.utr, f.paid_on, f.screenshot_path, f.status, f.reject_reason,
         f.period_start, f.paid_until, f.decided_at, f.created_at
    FROM public.fee_payments f
   WHERE f.student_id = auth.uid() AND public.my_role() IS NOT NULL
   ORDER BY f.created_at DESC
   LIMIT 50
$$;

CREATE OR REPLACE FUNCTION public.fee_submit_claim(p_utr text, p_paid_on date, p_screenshot_path text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_utr    text := regexp_replace(COALESCE(p_utr, ''), '\s', '', 'g');
  v_path   text := NULLIF(btrim(COALESCE(p_screenshot_path, '')), '');
  v_amount integer;
  v_id     uuid;
BEGIN
  IF v_uid IS NULL OR public.my_role() IS DISTINCT FROM 'student' THEN
    RAISE EXCEPTION 'Only a signed-in student can report a fee payment.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.feature_allowed('fees') THEN
    RAISE EXCEPTION 'This feature is switched off for now.' USING ERRCODE = '42501';
  END IF;
  IF v_utr !~ '^[0-9]{12}$' THEN
    RAISE EXCEPTION 'The UTR / UPI reference must be exactly 12 digits.' USING ERRCODE = '22023';
  END IF;
  IF p_paid_on IS NULL OR p_paid_on > public.fee_today() OR p_paid_on < public.fee_today() - 120 THEN
    RAISE EXCEPTION 'Enter the date you paid (today or within the last 120 days).' USING ERRCODE = '22023';
  END IF;
  IF v_path IS NOT NULL AND (split_part(v_path, '/', 1) <> v_uid::text OR v_path ~ '\.\.' OR v_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$') THEN
    RAISE EXCEPTION 'The screenshot upload is not valid. Please attach it again.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fee_payments WHERE student_id = v_uid AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a payment waiting to be checked.' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fee_payments WHERE utr = v_utr AND status <> 'rejected') THEN
    RAISE EXCEPTION 'This UTR has already been used for a fee payment.' USING ERRCODE = '23505';
  END IF;
  SELECT annual_amount INTO v_amount FROM public.fee_settings WHERE id = 1;
  BEGIN
    INSERT INTO public.fee_payments (student_id, amount, utr, paid_on, screenshot_path)
    VALUES (v_uid, COALESCE(v_amount, 1200), v_utr, p_paid_on, v_path)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This UTR has already been used for a fee payment.' USING ERRCODE = '23505';
  END;
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Owner / director side
-- ---------------------------------------------------------------------------
-- Claims with student, centre and decision details. p_status: pending | approved | rejected | all.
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

-- Approve or reject a pending claim. Approving sets paid_until one year on.
CREATE OR REPLACE FUNCTION public.fee_decide(p_id uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f        public.fee_payments;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_prev   date;
  v_start  date;
  v_until  date;
BEGIN
  IF NOT public.is_network_admin() THEN
    RAISE EXCEPTION 'Only the owner or a director can approve fee payments.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO f FROM public.fee_payments WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That payment was not found.' USING ERRCODE = 'P0002';
  END IF;
  IF f.status <> 'pending' THEN
    RAISE EXCEPTION 'That payment was already %.', f.status USING ERRCODE = '55000';
  END IF;

  IF p_approve THEN
    v_prev := public.fee_paid_until(f.student_id);
    -- Renewing early carries on from the current paid-until date.
    v_start := GREATEST(f.paid_on, COALESCE(v_prev, f.paid_on));
    v_until := public.fee_add_year(v_start);
    UPDATE public.fee_payments
       SET status = 'approved', period_start = v_start, paid_until = v_until, reject_reason = NULL,
           decided_by = auth.uid(), decided_at = now()
     WHERE id = p_id RETURNING * INTO f;
  ELSE
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'Please give a reason so the family knows what to fix.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.fee_payments
       SET status = 'rejected', reject_reason = left(v_reason, 300), decided_by = auth.uid(), decided_at = now()
     WHERE id = p_id RETURNING * INTO f;
  END IF;

  INSERT INTO public.role_audit (actor_id, actor_role, target_id, centre_id, action, before, after)
  VALUES (auth.uid(), public.my_role(), f.student_id, public.profile_centre(f.student_id),
          CASE WHEN p_approve THEN 'fee_approve' ELSE 'fee_reject' END,
          jsonb_build_object('payment_id', f.id, 'status', 'pending', 'utr', f.utr, 'amount', f.amount, 'paid_on', f.paid_on),
          jsonb_build_object('payment_id', f.id, 'status', f.status, 'paid_until', f.paid_until,
                             'period_start', f.period_start, 'reason', f.reject_reason));
  RETURN jsonb_build_object('id', f.id, 'student_id', f.student_id, 'status', f.status,
                            'period_start', f.period_start, 'paid_until', f.paid_until, 'reject_reason', f.reject_reason);
END;
$$;

-- Recent fee decisions from role_audit (owner / director).
CREATE OR REPLACE FUNCTION public.fee_audit_recent(p_limit integer DEFAULT 50)
RETURNS TABLE (at timestamptz, actor_name text, action text, student_name text, student_code text, after jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_network_admin() THEN
    RAISE EXCEPTION 'Only the owner or a director can see the fee log.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.at, ap.full_name, a.action, tp.full_name, tp.student_code, a.after
    FROM public.role_audit a
    LEFT JOIN public.profiles ap ON ap.id = a.actor_id
    LEFT JOIN public.profiles tp ON tp.id = a.target_id
   WHERE a.action IN ('fee_approve', 'fee_reject', 'fee_settings_update')
   ORDER BY a.at DESC
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants: signed-in users only (each RPC checks the role itself)
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.fee_add_year(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_today() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_paid_until(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fee_public_settings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_settings_get() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_settings_save(text, text, integer, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_my_claims() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_submit_claim(text, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_payments_list(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_overview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_decide(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fee_audit_recent(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fee_add_year(date), public.fee_today(), public.fee_public_settings(),
  public.fee_settings_get(), public.fee_settings_save(text, text, integer, text[]), public.fee_my_claims(),
  public.fee_submit_claim(text, date, text), public.fee_payments_list(text), public.fee_overview(),
  public.fee_decide(uuid, boolean, text), public.fee_audit_recent(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fee_paid_until(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Private bucket for payment screenshots (own folder; owner / director read)
-- ---------------------------------------------------------------------------
DO $storage$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RETURN;  -- local test databases have no storage schema
  END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('fee-proofs', 'fee-proofs', false, 1048576, ARRAY['image/jpeg', 'image/png', 'image/webp'])
  ON CONFLICT (id) DO UPDATE
    SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

  EXECUTE 'DROP POLICY IF EXISTS fee_proofs_insert_own ON storage.objects';
  EXECUTE $p$CREATE POLICY fee_proofs_insert_own ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'fee-proofs' AND (storage.foldername(name))[1] = auth.uid()::text)$p$;
  EXECUTE 'DROP POLICY IF EXISTS fee_proofs_select_own_or_network ON storage.objects';
  EXECUTE $p$CREATE POLICY fee_proofs_select_own_or_network ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'fee-proofs' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_network_admin()))$p$;
  EXECUTE 'DROP POLICY IF EXISTS fee_proofs_delete_network ON storage.objects';
  EXECUTE $p$CREATE POLICY fee_proofs_delete_network ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'fee-proofs' AND public.is_network_admin())$p$;
END
$storage$;

-- ---------------------------------------------------------------------------
-- 8. Feature switches (state is only set on first insert)
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('fees',           'Fees (UPI)',       'Fees', 'Fees page for students and parents: UPI QR, pay button and the I have paid form.', 'owner_only', 120),
  ('fee_due_banner', 'Fee due banner',   'Fees', 'A gentle Fee due banner on the student home. Practice is never locked.',              'off',        121)
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
  description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;
