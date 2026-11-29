-- 54: Skill training — per-skill answers, Leitner boxes, weak-spot drill XP.
--
-- shared/skills.js turns each practice question into a skill key
-- ("mul:1x1:7x8", "add:2d:carry", "div:4d/2d", "jmcwc:fraction_add", ...).
-- Practice pages log one row per answered question here; the heatmap, the
-- weak-spot drill and the exam readiness line all read the same rows.
--
-- Visibility follows the existing rules: the student, network admins
-- (owner/director), the student's assigned teacher (view_students or
-- generate_reports permission, via xp_can_view) and the head / vice head of
-- the student's own centre. Nobody writes the tables directly; the
-- SECURITY DEFINER functions below only ever write rows for auth.uid().
--
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS public.skill_attempts (
  id bigserial PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  skill_key text NOT NULL CHECK (skill_key ~ '^[a-z0-9:x/._-]{1,40}$'),
  correct boolean NOT NULL,
  ms integer NULL CHECK (ms IS NULL OR (ms >= 0 AND ms <= 600000)),
  source text NOT NULL CHECK (source IN ('basics', 'simple', 'memoriad', 'flash', 'jmcwc', 'duel', 'weekly', 'drill', 'elements')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS skill_attempts_student_time_idx ON public.skill_attempts (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.skill_srs (
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  skill_key text NOT NULL CHECK (skill_key ~ '^[a-z0-9:x/._-]{1,40}$'),
  box smallint NOT NULL DEFAULT 0 CHECK (box BETWEEN 0 AND 4),
  due_on date NOT NULL,
  reviews integer NOT NULL DEFAULT 0,
  graduated_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, skill_key)
);

ALTER TABLE public.skill_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_srs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.skill_attempts FROM anon, authenticated;
REVOKE ALL ON public.skill_srs FROM anon, authenticated;
GRANT SELECT ON public.skill_attempts TO authenticated;
GRANT SELECT ON public.skill_srs TO authenticated;

-- Who may see a student's skills: the same people who see their XP, plus the
-- head / vice head of that student's centre (is_centre_admin is false for
-- every other centre).
CREATE OR REPLACE FUNCTION public.skill_can_view(p_student uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.xp_can_view(p_student)
    OR EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.id = p_student AND p.role = 'student'
         AND p.centre_id IS NOT NULL AND public.is_centre_admin(p.centre_id)
    )
  )
$$;
REVOKE ALL ON FUNCTION public.skill_can_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skill_can_view(uuid) TO authenticated;

DROP POLICY IF EXISTS skill_attempts_select ON public.skill_attempts;
CREATE POLICY skill_attempts_select ON public.skill_attempts FOR SELECT TO authenticated
  USING (public.skill_can_view(student_id));
DROP POLICY IF EXISTS skill_srs_select ON public.skill_srs;
CREATE POLICY skill_srs_select ON public.skill_srs FOR SELECT TO authenticated
  USING (public.skill_can_view(student_id));

-- Logs a batch of answers for the signed-in student.
-- p_items: [{ "k": "mul:1x1:7x8", "c": true, "ms": 2300 }, ...] (at most 300 per call,
-- 3000 per day). Bad rows are skipped, not fatal. Returns the number stored.
CREATE OR REPLACE FUNCTION public.skill_log(p_source text, p_items jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today_count integer;
  v_room integer;
  v_n integer;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'student') THEN
    RETURN 0;
  END IF;
  IF p_source NOT IN ('basics', 'simple', 'memoriad', 'flash', 'jmcwc', 'duel', 'weekly', 'drill', 'elements')
     OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invalid skill log' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_today_count FROM public.skill_attempts
   WHERE student_id = v_uid AND created_at > now() - interval '1 day';
  v_room := LEAST(300, GREATEST(0, 3000 - v_today_count));
  IF v_room = 0 THEN RETURN 0; END IF;

  INSERT INTO public.skill_attempts (student_id, skill_key, correct, ms, source)
  SELECT v_uid, x.k, x.c,
         CASE WHEN x.ms ~ '^\d{1,9}$' AND x.ms::bigint <= 600000 THEN x.ms::integer END,
         p_source
    FROM (
      SELECT e->>'k' AS k, (e->>'c')::boolean AS c, e->>'ms' AS ms, ord
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(e, ord)
       WHERE jsonb_typeof(e) = 'object'
         AND (e->>'k') ~ '^[a-z0-9:x/._-]{1,40}$'
         AND (e->>'c') IN ('true', 'false')
       ORDER BY ord
       LIMIT v_room
    ) x;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.skill_log(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skill_log(text, jsonb) TO authenticated;

-- Per-skill stats, weekly trend and Leitner boxes for one student (default: me).
-- Stats cover the last p_days days (default 56 = 8 weeks). Median time uses
-- correct answers only, matching summariseAttempts() in shared/skills.js.
CREATE OR REPLACE FUNCTION public.skill_stats(p_student uuid DEFAULT NULL, p_days integer DEFAULT 56)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_student uuid := COALESCE(p_student, auth.uid());
  v_since timestamptz := now() - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 56), 1), 365));
  v_skills jsonb;
  v_trend jsonb;
  v_srs jsonb;
  v_level text;
BEGIN
  IF v_student IS NULL OR NOT public.skill_can_view(v_student) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  -- Feature switches (49_feature_flags.sql): any of the three skill features
  -- lets the viewer read the stats.
  IF NOT (public.feature_allowed('skill_heatmap') OR public.feature_allowed('weak_spot_drills')
          OR public.feature_allowed('exam_readiness')) THEN
    RAISE EXCEPTION 'This feature is switched off' USING ERRCODE = '42501';
  END IF;
  SELECT level INTO v_level FROM public.profiles WHERE id = v_student;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'skill_key', skill_key, 'attempts', attempts, 'correct', correct,
           'accuracy', CASE WHEN attempts > 0 THEN round(correct::numeric / attempts, 4) ELSE 0 END,
           'median_ms', median_ms, 'last_seen', last_seen) ORDER BY skill_key), '[]'::jsonb)
    INTO v_skills
    FROM (
      SELECT skill_key, count(*) AS attempts, count(*) FILTER (WHERE correct) AS correct,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) FILTER (WHERE correct AND ms IS NOT NULL))::integer AS median_ms,
             max(created_at) AS last_seen
        FROM public.skill_attempts
       WHERE student_id = v_student AND created_at >= v_since
       GROUP BY skill_key
    ) s;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'week', week, 'op', op, 'attempts', attempts,
           'accuracy', CASE WHEN attempts > 0 THEN round(correct::numeric / attempts, 4) ELSE 0 END,
           'median_ms', median_ms) ORDER BY week, op), '[]'::jsonb)
    INTO v_trend
    FROM (
      SELECT to_char(date_trunc('week', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS week,
             split_part(skill_key, ':', 1) AS op,
             count(*) AS attempts, count(*) FILTER (WHERE correct) AS correct,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) FILTER (WHERE correct AND ms IS NOT NULL))::integer AS median_ms
        FROM public.skill_attempts
       WHERE student_id = v_student AND created_at >= now() - interval '12 weeks'
       GROUP BY 1, 2
    ) t;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'skill_key', skill_key, 'box', box, 'due_on', due_on, 'reviews', reviews,
           'graduated_at', graduated_at) ORDER BY due_on), '[]'::jsonb)
    INTO v_srs FROM public.skill_srs WHERE student_id = v_student;

  RETURN jsonb_build_object('student_id', v_student, 'level', v_level, 'today', public.today_ist(),
                            'skills', v_skills, 'trend', v_trend, 'srs', v_srs);
END;
$$;
REVOKE ALL ON FUNCTION public.skill_stats(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skill_stats(uuid, integer) TO authenticated;

-- XP for the daily drill goes through the normal XP system (source 'skill').
ALTER TABLE public.student_xp_events DROP CONSTRAINT IF EXISTS student_xp_events_source_check;
ALTER TABLE public.student_xp_events ADD CONSTRAINT student_xp_events_source_check
  CHECK (source IN ('result', 'activity', 'jmcwc', 'duel', 'skill'));

-- Finishes a weak-spot drill for the signed-in student:
-- * p_boxes: [{ "k": skill, "box": 0..4, "due_on": "yyyy-mm-dd" }] from nextReview()
--   in shared/skills.js (due date must be within the next 30 days),
-- * p_correct / p_total / p_seconds: the drill score; XP is awarded once per
--   India day (source_id = drill:<student>:<day>), using the usual xp_award rules.
-- Returns { boxes: n, xp: <xp earned or 0> }.
CREATE OR REPLACE FUNCTION public.skill_drill_finish(p_boxes jsonb, p_correct integer, p_total integer, p_seconds integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_day date := public.today_ist();
  v_n integer := 0;
  v_total integer := LEAST(GREATEST(COALESCE(p_total, 0), 0), 200);
  v_correct integer := LEAST(GREATEST(COALESCE(p_correct, 0), 0), LEAST(GREATEST(COALESCE(p_total, 0), 0), 200));
  v_src text;
  v_xp integer := 0;
  v_had boolean;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'student') THEN
    RAISE EXCEPTION 'Only students can finish a drill' USING ERRCODE = '42501';
  END IF;
  IF NOT public.feature_allowed('weak_spot_drills') THEN
    RAISE EXCEPTION 'This feature is switched off' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(COALESCE(p_boxes, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Invalid drill result' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.skill_srs AS s (student_id, skill_key, box, due_on, reviews, graduated_at, updated_at)
  SELECT v_uid, x.k, x.box, x.due_on, 1, CASE WHEN x.box = 4 THEN now() END, now()
    FROM (
      SELECT DISTINCT ON (e->>'k') e->>'k' AS k, (e->>'box')::smallint AS box, (e->>'due_on')::date AS due_on
        FROM jsonb_array_elements(COALESCE(p_boxes, '[]'::jsonb)) e
       WHERE jsonb_typeof(e) = 'object'
         AND (e->>'k') ~ '^[a-z0-9:x/._-]{1,40}$'
         AND (e->>'box') ~ '^[0-4]$'
         AND (e->>'due_on') ~ '^\d{4}-\d{2}-\d{2}$'
         AND (e->>'due_on')::date BETWEEN v_day AND v_day + 30
       LIMIT 12
    ) x
  ON CONFLICT (student_id, skill_key) DO UPDATE
    SET box = EXCLUDED.box, due_on = EXCLUDED.due_on, reviews = s.reviews + 1,
        graduated_at = CASE WHEN EXCLUDED.box = 4 THEN COALESCE(s.graduated_at, now()) ELSE NULL END,
        updated_at = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;

  IF v_total > 0 THEN
    v_src := 'drill:' || v_uid::text || ':' || v_day::text;
    v_had := EXISTS (SELECT 1 FROM public.student_xp_events WHERE source = 'skill' AND source_id = v_src);
    IF NOT v_had THEN
      PERFORM public.xp_award(v_uid, 'skill', v_src, 'skill:drill', 'Weak-spot drill',
        v_correct, v_total, LEAST(GREATEST(COALESCE(p_seconds, 0), 0), 900), v_day, false, NULL, NULL, now());
      SELECT xp INTO v_xp FROM public.student_xp_events WHERE source = 'skill' AND source_id = v_src;
    END IF;
  END IF;
  RETURN jsonb_build_object('boxes', v_n, 'xp', COALESCE(v_xp, 0));
END;
$$;
REVOKE ALL ON FUNCTION public.skill_drill_finish(jsonb, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skill_drill_finish(jsonb, integer, integer, integer) TO authenticated;
