-- =============================================================================
-- 58: Simple user IDs - BAR_01 for students, BAR_T01 for staff, TZ_01 for the network.
--
--   * Login IDs (profiles.student_code) are now handed out by the database:
--       students                    <CENTRE_CODE>_<nn>   e.g. BAR_01, BAR_02 ... BAR_100
--       staff in a centre           <CENTRE_CODE>_T<nn>  e.g. BAR_T01
--       owners / directors / admin  TZ_<nn>              e.g. TZ_01
--     Two digits, more once a list passes 99. Each prefix has its own counter
--     (user_code_counters); next_user_code() takes the next number under a row
--     lock, so two people added at the same moment never get the same ID.
--     Numbers are never reused, even if an account creation fails half way.
--   * An ID never changes after it is given, also when the person moves centre.
--   * Every existing person gets a new ID, in the order they joined (deleted
--     people too, so a restore still works). Their old ID moves to
--     profiles.legacy_code and still works at login.
--   * TEACH_02, TEACH_03 and TEACH_04 at Baran were added as students by mistake;
--     they become teachers (confirmed by Parth 2026-12-12) before the renumbering,
--     so they get staff IDs. Their past practice results are kept.
--   * Sign-in emails in auth.users are NOT changed. login_email_for() turns an
--     old or new ID into the sign-in email, for @trendz.local accounts only
--     (real email addresses are never handed out to anonymous callers).
--
-- Safe to run twice: the renumbering only runs while no counter exists yet.
-- Rollback: supabase/rollbacks/58_simple_user_ids_rollback.sql (puts old IDs back).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Old ID column and the counters
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS legacy_code text;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_legacy_code_key
  ON public.profiles (upper(legacy_code)) WHERE legacy_code IS NOT NULL;

COMMENT ON COLUMN public.profiles.legacy_code IS
  'The login ID this person had before migration 58. Still accepted at login.';

CREATE TABLE IF NOT EXISTS public.user_code_counters (
  prefix     text PRIMARY KEY CHECK (prefix ~ '^[A-Z0-9]{2,8}_T?$'),
  last_seq   integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.user_code_counters IS
  'Last number handed out per login ID prefix (BAR_, BAR_T, TZ_). Only next_user_code() writes it.';

-- Server-only: no policies, so only the service role and SECURITY DEFINER functions reach it.
ALTER TABLE public.user_code_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_code_counters FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Prefix and next ID
-- ---------------------------------------------------------------------------
-- The prefix for a role in a centre. A NULL centre means the default centre,
-- except for network roles, who belong to every centre and get TZ_.
CREATE OR REPLACE FUNCTION public.user_code_prefix(p_role text, p_centre uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text;
BEGIN
  IF p_role IN ('owner', 'director', 'admin') THEN
    RETURN 'TZ_';
  END IF;

  IF p_centre IS NOT NULL THEN
    SELECT code INTO v_code FROM public.centres WHERE id = p_centre;
  END IF;
  IF v_code IS NULL THEN
    SELECT code INTO v_code FROM public.centres WHERE is_default LIMIT 1;
  END IF;
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'No centre found to make a login ID.' USING ERRCODE = '22023';
  END IF;

  RETURN upper(v_code) || CASE WHEN p_role = 'student' THEN '_' ELSE '_T' END;
END;
$$;

-- Hands out the next free ID for this role and centre. Skips any number whose
-- ID is already someone's current or old ID.
CREATE OR REPLACE FUNCTION public.next_user_code(p_role text, p_centre uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefix text := public.user_code_prefix(COALESCE(p_role, 'student'), p_centre);
  v_seq    integer;
  v_code   text;
BEGIN
  LOOP
    INSERT INTO public.user_code_counters AS c (prefix, last_seq)
    VALUES (v_prefix, 1)
    ON CONFLICT (prefix) DO UPDATE
      SET last_seq = c.last_seq + 1, updated_at = now()
    RETURNING c.last_seq INTO v_seq;

    v_code := v_prefix || CASE WHEN v_seq < 10 THEN '0' ELSE '' END || v_seq::text;

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles
       WHERE upper(student_code) = v_code OR upper(legacy_code) = v_code
    );
  END LOOP;
  RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.user_code_prefix(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.next_user_code(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_code_prefix(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.next_user_code(text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Login: old or new ID -> sign-in email
-- ---------------------------------------------------------------------------
-- Returns NULL when the ID is unknown or the account signs in with a real
-- email address (that address is never shown to an anonymous caller).
CREATE OR REPLACE FUNCTION public.login_email_for(p_login text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT lower(u.email)
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
   WHERE length(trim(COALESCE(p_login, ''))) BETWEEN 2 AND 40
     AND (upper(p.student_code) = upper(trim(p_login))
          OR upper(p.legacy_code) = upper(trim(p_login)))
     AND lower(u.email) LIKE '%@trendz.local'
   ORDER BY (upper(p.student_code) = upper(trim(p_login))) DESC
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.login_email_for(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_email_for(text) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. New IDs for everyone who is already here (oldest first)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  IF EXISTS (SELECT 1 FROM public.user_code_counters) THEN
    RAISE NOTICE '58: counters already exist, skipping the renumbering.';
    RETURN;
  END IF;

  -- Baran teachers that were created as students (confirmed 2026-12-12).
  UPDATE public.profiles
     SET role = 'teacher', level = 'Teacher'
   WHERE role = 'student'
     AND deleted_at IS NULL
     AND upper(student_code) IN ('TEACH_02', 'TEACH_03', 'TEACH_04')
     AND centre_id = (SELECT id FROM public.centres WHERE code = 'BAR');

  -- Same default permissions a new teacher gets (admin_create_teacher_entry).
  INSERT INTO public.teacher_permissions (teacher_id)
  SELECT id FROM public.profiles
   WHERE role = 'teacher' AND upper(student_code) IN ('TEACH_02', 'TEACH_03', 'TEACH_04')
  ON CONFLICT (teacher_id) DO NOTHING;

  -- Park every current ID in legacy_code first, so a new ID can never clash
  -- with someone's old one while the loop runs.
  UPDATE public.profiles
     SET legacy_code = student_code
   WHERE legacy_code IS NULL;

  FOR r IN
    SELECT id, role, centre_id
      FROM public.profiles
     ORDER BY created_at, id
  LOOP
    UPDATE public.profiles
       SET student_code = public.next_user_code(r.role, r.centre_id)
     WHERE id = r.id;
  END LOOP;
END;
$$;
