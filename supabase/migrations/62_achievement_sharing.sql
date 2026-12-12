-- 62_achievement_sharing.sql
-- Shareable achievements, certificates and staff achievement alerts.
--
--   * achievement_alerts: one row per achievement worth telling the adults about
--     (a new badge, a class level-up, Star of the Month / Champion of the Week).
--     Written only by triggers. It is also the history of level-ups, which the
--     certificate page needs (profiles keeps only the current level).
--   * achievement_alert_reads: which staff member has seen / cheered which alert.
--   * staff_achievement_alerts(): the alerts the signed-in staff member should see:
--       teacher            -> students assigned to them
--       centre head / vice -> students of their centre
--       owner / director   -> every centre (owners preview features first)
--   * staff_achievement_alert_mark(ids, cheer): mark seen (all visible when ids is NULL),
--     or cheer one. A cheer is shown to the student on their share list.
--   * achievement_share_info(student): what a share card or certificate needs: first
--     name, full name, centre name, level and a list of "moments" (earned badges,
--     awards, level-ups) with cheers. Public share images use first name + centre only
--     (Parth, 2026-12-12); the full name is only for the certificate.
--   * Feature switches (migration 49): achievement_sharing and achievement_alerts,
--     both start owner_only.
--
-- Everyday personal bests do not create alerts (only the record badges do).
-- Badges earned more than a day ago (backfills) and awards for old periods are not news.
-- Depends on migrations 24 (badges, xp_awards), 30 (centres), 41 (social_level_rank), 49.
-- No existing table, policy or function is changed. No data changes.
-- Rollback: supabase/rollbacks/62_achievement_sharing_rollback.sql

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.achievement_alerts (
  id         bigserial PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  centre_id  uuid REFERENCES public.centres(id),
  kind       text NOT NULL CHECK (kind IN ('badge', 'level_up', 'award')),
  ref        text NOT NULL,
  title      text NOT NULL,
  icon       text NOT NULL DEFAULT '🏅',
  detail     text NOT NULL DEFAULT '',
  big        boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS achievement_alerts_centre_idx ON public.achievement_alerts (centre_id, created_at DESC);
CREATE INDEX IF NOT EXISTS achievement_alerts_student_idx ON public.achievement_alerts (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.achievement_alert_reads (
  staff_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  alert_id  bigint NOT NULL REFERENCES public.achievement_alerts(id) ON DELETE CASCADE,
  seen_at   timestamptz NOT NULL DEFAULT now(),
  cheered   boolean NOT NULL DEFAULT false,
  PRIMARY KEY (staff_id, alert_id)
);
CREATE INDEX IF NOT EXISTS achievement_alert_reads_alert_idx ON public.achievement_alert_reads (alert_id) WHERE cheered;

-- No policies: only the SECURITY DEFINER functions below read or write these.
ALTER TABLE public.achievement_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievement_alert_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.achievement_alerts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.achievement_alert_reads FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.achievement_alerts_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Feature switches (state only set on first insert)
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('achievement_sharing', 'Share cards and certificates', 'Social',
   'Students share badges, level-ups and cards as images, and download certificates for big wins.', 'owner_only', 32),
  ('achievement_alerts',  'Achievement alerts for staff', 'Social',
   'Teachers, centre heads and vice heads see their students'' new achievements on Home.', 'owner_only', 33)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 3. Writing alerts (internal)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.achievement_alert_add(
  p_student uuid, p_kind text, p_ref text, p_title text, p_icon text, p_detail text, p_big boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_centre uuid;
BEGIN
  SELECT centre_id INTO v_centre FROM public.profiles
   WHERE id = p_student AND role = 'student' AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.achievement_alerts (student_id, centre_id, kind, ref, title, icon, detail, big)
  VALUES (p_student, v_centre, p_kind, p_ref, p_title, COALESCE(NULLIF(p_icon, ''), '🏅'),
          COALESCE(p_detail, ''), COALESCE(p_big, false))
  ON CONFLICT (student_id, kind, ref) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.achievement_alert_add(uuid, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;

-- A new badge. The award badges are left to the xp_awards trigger, which knows the period.
CREATE OR REPLACE FUNCTION public.trg_achievement_badge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b record;
BEGIN
  IF NEW.earned_at < now() - interval '1 day' OR NEW.badge_key IN ('star_month', 'week_champion') THEN
    RETURN NULL;
  END IF;
  SELECT name, icon, description, category INTO b FROM public.badge_catalogue WHERE key = NEW.badge_key;
  PERFORM public.achievement_alert_add(NEW.student_id, 'badge', NEW.badge_key,
    COALESCE(b.name, NEW.badge_key), b.icon, b.description,
    COALESCE(b.category IN ('rank', 'award', 'league'), false));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'achievement alert (badge) skipped: %', SQLERRM;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_achievement_badge ON public.student_badges;
CREATE TRIGGER trg_achievement_badge AFTER INSERT ON public.student_badges
  FOR EACH ROW EXECUTE FUNCTION public.trg_achievement_badge();

-- A class level-up (same rule as the class feed: a higher level than before).
CREATE OR REPLACE FUNCTION public.trg_achievement_level_up()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.role = 'student' AND OLD.level IS NOT NULL
     AND public.social_level_rank(NEW.level) IS NOT NULL
     AND public.social_level_rank(NEW.level) > COALESCE(public.social_level_rank(OLD.level), 0) THEN
    PERFORM public.achievement_alert_add(NEW.id, 'level_up', NEW.level,
      'Reached ' || NEW.level, '🎓', 'Moved up from ' || OLD.level || ' to ' || NEW.level || '.', true);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'achievement alert (level) skipped: %', SQLERRM;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_achievement_level_up ON public.profiles;
CREATE TRIGGER trg_achievement_level_up AFTER UPDATE OF level ON public.profiles
  FOR EACH ROW WHEN (OLD.level IS DISTINCT FROM NEW.level) EXECUTE FUNCTION public.trg_achievement_level_up();

-- Star of the Month / Champion of the Week. ref = the xp_awards id.
CREATE OR REPLACE FUNCTION public.trg_achievement_award()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.period_end < (now() AT TIME ZONE 'Asia/Kolkata')::date - 45 THEN RETURN NULL; END IF;
  PERFORM public.achievement_alert_add(NEW.student_id, 'award', NEW.id::text,
    CASE NEW.kind WHEN 'month' THEN 'Star of the Month' ELSE 'Champion of the Week' END,
    CASE NEW.kind WHEN 'month' THEN '⭐' ELSE '🏆' END,
    CASE NEW.kind
      WHEN 'month' THEN 'Most XP in ' || COALESCE(NEW.level, 'their level') || ' in ' || to_char(NEW.period_start, 'FMMonth YYYY') || '.'
      ELSE 'Most XP in ' || COALESCE(NEW.level, 'their level') || ', week of ' || to_char(NEW.period_start, 'FMDD Mon YYYY') || '.'
    END,
    true);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'achievement alert (award) skipped: %', SQLERRM;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_achievement_award ON public.xp_awards;
CREATE TRIGGER trg_achievement_award AFTER INSERT ON public.xp_awards
  FOR EACH ROW EXECUTE FUNCTION public.trg_achievement_award();

REVOKE ALL ON FUNCTION public.trg_achievement_badge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_achievement_level_up() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_achievement_award() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Who sees which alert
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.achievement_alert_visible(p_student uuid, p_centre uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_network_admin()
    OR (public.my_role() IN ('centre_head', 'vice_centre_head') AND p_centre IS NOT NULL AND public.my_centre() = p_centre)
    OR (public.my_role() = 'teacher' AND EXISTS (
          SELECT 1 FROM public.teacher_student_assignments a
           WHERE a.teacher_id = auth.uid() AND a.student_id = p_student))
  )
$$;
REVOKE ALL ON FUNCTION public.achievement_alert_visible(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.staff_achievement_alerts(p_limit integer DEFAULT 40)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(public.my_role(), 'student') NOT IN ('teacher', 'centre_head', 'vice_centre_head', 'owner', 'director', 'admin')
     OR NOT public.feature_allowed('achievement_alerts') THEN
    RETURN jsonb_build_object('enabled', false, 'unread', 0, 'items', '[]'::jsonb);
  END IF;
  RETURN (
    WITH vis AS (
      SELECT a.*, r.seen_at, COALESCE(r.cheered, false) AS cheered
        FROM public.achievement_alerts a
        JOIN public.profiles p ON p.id = a.student_id AND p.deleted_at IS NULL
        LEFT JOIN public.achievement_alert_reads r ON r.alert_id = a.id AND r.staff_id = v_me
       WHERE a.created_at > now() - interval '30 days'
         AND public.achievement_alert_visible(a.student_id, a.centre_id)
    )
    SELECT jsonb_build_object(
      'enabled', true,
      'unread', (SELECT count(*) FROM vis WHERE seen_at IS NULL),
      'items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'id', v.id, 'student_id', v.student_id, 'name', p.full_name, 'code', p.student_code,
                 'level', p.level, 'kind', v.kind, 'title', v.title, 'icon', v.icon, 'detail', v.detail,
                 'big', v.big, 'at', v.created_at, 'seen', v.seen_at IS NOT NULL, 'cheered', v.cheered)
                 ORDER BY v.created_at DESC, v.id DESC)
          FROM (SELECT * FROM vis ORDER BY created_at DESC, id DESC LIMIT v_limit) v
          JOIN public.profiles p ON p.id = v.student_id
      ), '[]'::jsonb)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_achievement_alert_mark(p_ids bigint[] DEFAULT NULL, p_cheer boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := auth.uid();
  v_n integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(public.my_role(), 'student') NOT IN ('teacher', 'centre_head', 'vice_centre_head', 'owner', 'director', 'admin')
     OR NOT public.feature_allowed('achievement_alerts') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_cheer AND COALESCE(array_length(p_ids, 1), 0) <> 1 THEN
    RAISE EXCEPTION 'Cheer one achievement at a time.';
  END IF;
  INSERT INTO public.achievement_alert_reads (staff_id, alert_id, cheered)
  SELECT v_me, a.id, COALESCE(p_cheer, false)
    FROM public.achievement_alerts a
   WHERE (p_ids IS NULL OR a.id = ANY (p_ids))
     AND a.created_at > now() - interval '30 days'
     AND public.achievement_alert_visible(a.student_id, a.centre_id)
  ON CONFLICT (staff_id, alert_id) DO UPDATE
    SET cheered = achievement_alert_reads.cheered OR EXCLUDED.cheered;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Share cards and certificates
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.achievement_share_info(p_student uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := auth.uid();
  v_target uuid := COALESCE(p_student, auth.uid());
  v_p record;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT p.id, p.full_name, p.level, p.role, p.centre_id, c.name AS centre_name
    INTO v_p
    FROM public.profiles p LEFT JOIN public.centres c ON c.id = p.centre_id
   WHERE p.id = v_target AND p.deleted_at IS NULL;
  IF NOT FOUND OR v_p.role <> 'student' THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
  IF NOT (v_target = v_me OR public.is_centre_admin(v_p.centre_id)
          OR public.achievement_alert_visible(v_target, v_p.centre_id)) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  IF NOT public.feature_allowed('achievement_sharing') THEN
    RETURN jsonb_build_object('enabled', false);
  END IF;

  RETURN jsonb_build_object(
    'enabled', true,
    'own', v_target = v_me,
    'first_name', split_part(btrim(COALESCE(v_p.full_name, '')), ' ', 1),
    'full_name', btrim(COALESCE(v_p.full_name, '')),
    'centre_name', COALESCE(v_p.centre_name, ''),
    'level', v_p.level,
    'moments', COALESCE((
      SELECT jsonb_agg(to_jsonb(m) ORDER BY m.at DESC, m.id)
        FROM (
          SELECT 'badge:' || c.key AS id, 'badge' AS kind, c.key, c.category, c.name AS title, c.icon,
                 c.description AS detail, b.earned_at AS at, c.category IN ('rank', 'league') AS big,
                 (SELECT count(*) FROM public.achievement_alerts al
                    JOIN public.achievement_alert_reads r ON r.alert_id = al.id AND r.cheered
                   WHERE al.student_id = v_target AND al.kind = 'badge' AND al.ref = c.key) AS cheers
            FROM public.student_badges b JOIN public.badge_catalogue c ON c.key = b.badge_key
           WHERE b.student_id = v_target AND c.key NOT IN ('star_month', 'week_champion')
          UNION ALL
          SELECT 'award:' || a.id, 'award', a.kind, 'award',
                 CASE a.kind WHEN 'month' THEN 'Star of the Month' ELSE 'Champion of the Week' END,
                 CASE a.kind WHEN 'month' THEN '⭐' ELSE '🏆' END,
                 CASE a.kind
                   WHEN 'month' THEN 'Most XP in ' || COALESCE(a.level, 'the level') || ' · ' || to_char(a.period_start, 'FMMonth YYYY')
                   ELSE 'Most XP in ' || COALESCE(a.level, 'the level') || ' · week of ' || to_char(a.period_start, 'FMDD Mon YYYY')
                 END,
                 (a.period_end + 1)::timestamp AT TIME ZONE 'Asia/Kolkata', true,
                 (SELECT count(*) FROM public.achievement_alerts al
                    JOIN public.achievement_alert_reads r ON r.alert_id = al.id AND r.cheered
                   WHERE al.student_id = v_target AND al.kind = 'award' AND al.ref = a.id::text)
            FROM public.xp_awards a WHERE a.student_id = v_target
          UNION ALL
          SELECT 'level:' || al.ref, 'level_up', al.ref, 'level', al.title, al.icon, al.detail, al.created_at, true,
                 (SELECT count(*) FROM public.achievement_alert_reads r WHERE r.alert_id = al.id AND r.cheered)
            FROM public.achievement_alerts al WHERE al.student_id = v_target AND al.kind = 'level_up'
        ) m
    ), '[]'::jsonb)
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.staff_achievement_alerts(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_achievement_alert_mark(bigint[], boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.achievement_share_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_achievement_alerts(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_achievement_alert_mark(bigint[], boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.achievement_share_info(uuid) TO authenticated;
