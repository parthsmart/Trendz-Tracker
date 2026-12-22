-- ==============================================================================
-- 74_fast_reads.sql
-- Speed for many students at once. Nothing a student or teacher sees changes.
--
-- Several requests made on every student page looked at every student in every
-- centre to answer a question about one student, so each visit got slower as the
-- school grew. This migration:
--   1. adds the missing indexes (activity_results had none on student_id);
--   2. my_account_status(): looks up only the caller's last practice day;
--   3. streak_calc(): reads the daily log once instead of once per day;
--   4. league_board(): adds up XP only for the group on screen, no temp table;
--   5. league / awards settling: runs once a day instead of on every view;
--   6. live_duel_centre_of(): a plain lookup instead of a catalogue check per student;
--   7. display_name_for(), xp_totals(), my_live_duels(): less work per student listed.
-- Rollback: supabase/rollbacks/74_fast_reads_rollback.sql
-- ==============================================================================

-- 1. Indexes -------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS activity_results_student_created_idx
  ON public.activity_results (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_results_created_idx
  ON public.activity_results (created_at DESC);
CREATE INDEX IF NOT EXISTS results_created_idx
  ON public.results (created_at DESC);
CREATE INDEX IF NOT EXISTS live_duel_answers_student_idx
  ON public.live_duel_answers (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS weekly_test_attempts_student_idx
  ON public.weekly_test_attempts (student_id);
CREATE INDEX IF NOT EXISTS drill_sessions_student_submitted_idx
  ON public.drill_sessions (student_id, submitted_at DESC) WHERE submitted_at IS NOT NULL;
-- Ranks add up XP per student and day: with xp in the index the table is not read.
CREATE INDEX IF NOT EXISTS student_xp_events_student_day_xp_idx
  ON public.student_xp_events (student_id, day) INCLUDE (xp);
DROP INDEX IF EXISTS public.student_xp_events_student_day_idx;
CREATE INDEX IF NOT EXISTS student_xp_events_day_idx
  ON public.student_xp_events (day);
CREATE INDEX IF NOT EXISTS profiles_student_level_idx
  ON public.profiles (level) WHERE role = 'student';

-- 2. One student's idle status ---------------------------------------------------
-- Same sources and rules as student_last_practice() / student_idle_status().
CREATE OR REPLACE FUNCTION public.student_last_practice_of(p_student uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT GREATEST(
    (SELECT max(entry_date) FROM public.results WHERE student_id = p_student AND COALESCE(total, 0) > 0),
    ((SELECT max(created_at) FROM public.activity_results WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(created_at) FROM public.skill_attempts WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(submitted_at) FROM public.drill_sessions WHERE student_id = p_student AND submitted_at IS NOT NULL) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(created_at) FROM public.simple_practice_results WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(submitted_at) FROM public.daily_challenge_attempts WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(finished_at) FROM public.weekly_test_attempts WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(finished_at) FROM public.weekly_test_practice_attempts WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(submitted_at) FROM public.journey_sessions WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(created_at) FROM public.live_duel_answers WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date,
    ((SELECT max(created_at) FROM public.jmcwc_attempts WHERE student_id = p_student) AT TIME ZONE 'Asia/Kolkata')::date)
$function$;
REVOKE ALL ON FUNCTION public.student_last_practice_of(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_account_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_state text := COALESCE((SELECT f.state FROM public.feature_flags f WHERE f.key = 'auto_pause_idle'), 'off');
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_clock date;
  r record;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  SELECT p.active, (p.created_at AT TIME ZONE 'Asia/Kolkata')::date AS joined,
         st.clock_from, st.deactivated_reason, s.idle_days,
         CASE WHEN v_state = 'everyone' THEN COALESCE(s.started_on, v_today) END AS start_day
    INTO r
    FROM public.profiles p
    CROSS JOIN (SELECT idle_days, started_on FROM public.inactivity_settings WHERE id) s
    LEFT JOIN public.student_activity_state st ON st.student_id = p.id
   WHERE p.id = v_me AND p.role = 'student' AND p.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('student', false);
  END IF;
  IF v_state = 'everyone' AND r.active THEN
    v_clock := GREATEST(public.student_last_practice_of(v_me), r.joined, r.clock_from, r.start_day);
  END IF;
  RETURN jsonb_build_object(
    'student', true,
    'active', r.active,
    'reason', r.deactivated_reason,
    'idle_days', r.idle_days,
    'days_left', CASE WHEN v_clock IS NOT NULL
                      THEN GREATEST(r.idle_days - (v_today - v_clock - 1), 0)::integer END);
END;
$function$;

-- 3. Streaks -----------------------------------------------------------------------
-- Same rules as streak_day_counts(), but the log is read once for all days.
CREATE OR REPLACE FUNCTION public.streak_calc(p_student uuid)
 RETURNS TABLE(current_streak integer, best_streak integer, shields integer, active_today boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_today date := public.today_ist();
  v_rule_start date;
  v_streak integer := 0;
  v_best integer := 0;
  v_shields integer := 0;
  v_today_counts boolean := false;
  r record;
BEGIN
  IF p_student IS NULL THEN
    RETURN QUERY SELECT 0, 0, 0, false;
    RETURN;
  END IF;

  -- Before this day (and always for staff) any practice counts.
  IF NOT public.is_practising_staff(p_student) THEN
    SELECT cs.value::date INTO v_rule_start
      FROM public.competition_settings cs WHERE cs.key = 'todo_streak_start';
  END IF;

  FOR r IN
    WITH days AS (
      SELECT x.entry_date AS dt FROM public.results x
       WHERE x.student_id = p_student AND COALESCE(x.total, 0) > 0
      UNION
      SELECT (a.created_at AT TIME ZONE 'Asia/Kolkata')::date FROM public.activity_results a
       WHERE a.student_id = p_student AND COALESCE(a.total, 0) > 0
    )
    SELECT g.d::date AS d, (days.dt IS NOT NULL) AS practised, l.tasks_total, l.all_done,
           (l.student_id IS NOT NULL) AS logged
      FROM generate_series((SELECT min(dt) FROM days), v_today, interval '1 day') AS g(d)
      LEFT JOIN days ON days.dt = g.d::date
      LEFT JOIN public.daily_todo_log l ON l.student_id = p_student AND l.day = g.d::date
     ORDER BY g.d
  LOOP
    DECLARE
      v_counts boolean;
    BEGIN
      IF r.d = v_today THEN
        v_counts := public.streak_day_counts(p_student, r.d, r.practised);
        v_today_counts := v_counts;
      ELSIF v_rule_start IS NULL OR r.d < v_rule_start THEN
        v_counts := r.practised;
      ELSIF NOT r.logged THEN
        v_counts := false;
      ELSIF r.tasks_total = 0 THEN
        v_counts := r.practised;
      ELSE
        v_counts := COALESCE(r.all_done, false);
      END IF;

      IF v_counts THEN
        v_streak := v_streak + 1;
        v_best := GREATEST(v_best, v_streak);
        IF v_streak % 7 = 0 THEN v_shields := 1; END IF;  -- 1 shield every 7 days, capped at 1
      ELSIF r.d < v_today THEN
        IF v_shields > 0 THEN v_shields := v_shields - 1; ELSE v_streak := 0; END IF;
      END IF;
    END;
  END LOOP;

  RETURN QUERY SELECT v_streak, v_best, v_shields, v_today_counts;
END;
$function$;

-- 4. Settling: once a day --------------------------------------------------------------
-- Weeks, months and seasons only close when the date changes in India, so the first
-- visit of the day settles them and everyone else skips straight past.
CREATE TABLE IF NOT EXISTS public.settle_runs (
  kind text PRIMARY KEY,
  settled_on date NOT NULL
);
ALTER TABLE public.settle_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.settle_runs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.settle_once_a_day(p_kind text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := public.today_ist();
BEGIN
  IF EXISTS (SELECT 1 FROM public.settle_runs WHERE kind = p_kind AND settled_on = v_today) THEN
    RETURN;
  END IF;
  -- Someone else is settling right now: don't queue behind them.
  IF NOT pg_try_advisory_xact_lock(hashtext('settle_once_a_day'), hashtext(p_kind)) THEN
    RETURN;
  END IF;
  IF p_kind = 'awards' THEN
    PERFORM public.xp_settle_awards();
  ELSIF p_kind = 'league' THEN
    PERFORM public.league_settle();
  ELSE
    RAISE EXCEPTION 'Unknown settle kind %', p_kind;
  END IF;
  INSERT INTO public.settle_runs (kind, settled_on) VALUES (p_kind, v_today)
  ON CONFLICT (kind) DO UPDATE SET settled_on = EXCLUDED.settled_on;
END;
$function$;
REVOKE ALL ON FUNCTION public.settle_once_a_day(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.star_of_month(p_level text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_net boolean := public.is_network_admin();
  v_centre uuid := public.my_centre();
  v_level text;
  v_today date := public.today_ist();
  v_month date := (date_trunc('month', v_today) - interval '1 month')::date;
  v_week date := date_trunc('week', v_today)::date - 7;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  BEGIN
    PERFORM public.settle_once_a_day('awards');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'xp_settle_awards failed: %', SQLERRM;
  END;

  IF public.is_admin() OR v_net OR public.is_teacher(v_me)
     OR COALESCE(public.my_role() IN ('centre_head', 'vice_centre_head'), false) THEN
    v_level := p_level;
  ELSE
    SELECT p.level INTO v_level FROM public.profiles p WHERE p.id = v_me;
  END IF;

  RETURN jsonb_build_object(
    'level', v_level,
    'month', jsonb_build_object(
      'from', v_month,
      'to', (v_month + interval '1 month')::date - 1,
      'label', to_char(v_month, 'FMMonth YYYY'),
      'winners', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'display_name', public.display_name_for(p.full_name, p.student_code),
                 'xp', a.xp, 'is_me', a.student_id = v_me,
                 'avatar_path', public.avatar_visible(p.id, p.avatar_path)) ORDER BY p.full_name)
          FROM public.xp_awards a JOIN public.profiles p ON p.id = a.student_id
         WHERE a.kind = 'month' AND a.period_start = v_month
           AND (v_net OR a.centre_id = v_centre)
           AND a.level IS NOT DISTINCT FROM v_level AND p.active), '[]'::jsonb)
    ),
    'week', jsonb_build_object(
      'from', v_week,
      'to', v_week + 6,
      'winners', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'display_name', public.display_name_for(p.full_name, p.student_code),
                 'xp', a.xp, 'is_me', a.student_id = v_me,
                 'avatar_path', public.avatar_visible(p.id, p.avatar_path)) ORDER BY p.full_name)
          FROM public.xp_awards a JOIN public.profiles p ON p.id = a.student_id
         WHERE a.kind = 'week' AND a.period_start = v_week
           AND (v_net OR a.centre_id = v_centre)
           AND a.level IS NOT DISTINCT FROM v_level AND p.active), '[]'::jsonb)
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.my_profile(p_student uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_target uuid := COALESCE(p_student, auth.uid());
  v_p record;
  v_from date;
  v_to date;
  v_out jsonb;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.xp_can_view(v_target) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  SELECT id, full_name, student_code, level, role, created_at, motto, favourite_practice, avatar_path
    INTO v_p FROM public.profiles WHERE id = v_target;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  BEGIN
    PERFORM public.settle_once_a_day('awards');
    PERFORM public.badges_award(v_target, true);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'profile awards failed: %', SQLERRM;
  END;

  SELECT b.d_from, b.d_to INTO v_from, v_to FROM public.period_bounds('week') b;

  v_out := public.my_xp_summary(v_target);

  RETURN v_out || jsonb_build_object(
    'profile', jsonb_build_object(
      'id', v_p.id,
      'full_name', v_p.full_name,
      'student_code', v_p.student_code,
      'level', v_p.level,
      'role', v_p.role,
      'joined', v_p.created_at,
      'motto', v_p.motto,
      'favourite_practice', v_p.favourite_practice,
      'avatar_path', v_p.avatar_path
    ),
    'can_edit', v_target = v_me,
    'can_moderate', v_target <> v_me AND public.profile_can_moderate(v_target),
    'rounds_total', (SELECT count(*) FROM public.student_xp_events WHERE student_id = v_target),
    'pb_total', (SELECT count(*) FROM public.student_xp_events
                  WHERE student_id = v_target AND is_personal_best AND NOT first_best),
    'badges', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'key', c.key, 'name', c.name, 'icon', c.icon, 'description', c.description,
               'category', c.category, 'earned_at', b.earned_at) ORDER BY c.sort_order)
        FROM public.badge_catalogue c
        LEFT JOIN public.student_badges b ON b.badge_key = c.key AND b.student_id = v_target
    ), '[]'::jsonb),
    'awards', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'kind', a.kind, 'from', a.period_start, 'to', a.period_end, 'level', a.level, 'xp', a.xp)
               ORDER BY a.period_start DESC, a.kind)
        FROM public.xp_awards a WHERE a.student_id = v_target
    ), '[]'::jsonb),
    'challenge', jsonb_build_object(
      'played', (SELECT count(*) FROM public.daily_challenge_attempts
                  WHERE student_id = v_target AND submitted_at IS NOT NULL),
      'recent', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'day', a.day, 'name', a.category_name, 'correct', a.correct, 'total', a.total,
                 'time_seconds', a.time_seconds) ORDER BY a.day DESC)
          FROM (SELECT * FROM public.daily_challenge_attempts
                 WHERE student_id = v_target AND submitted_at IS NOT NULL
                 ORDER BY day DESC LIMIT 5) a
      ), '[]'::jsonb)
    ),
    'week', jsonb_build_object(
      'from', v_from,
      'to', v_to,
      'rounds', (SELECT count(*) FROM public.student_xp_events
                  WHERE student_id = v_target AND day BETWEEN v_from AND v_to),
      'practice_days', (SELECT count(DISTINCT day) FROM public.student_xp_events
                         WHERE student_id = v_target AND day BETWEEN v_from AND v_to),
      'correct', (SELECT COALESCE(sum(correct), 0) FROM public.student_xp_events
                   WHERE student_id = v_target AND day BETWEEN v_from AND v_to),
      'total', (SELECT COALESCE(sum(total), 0) FROM public.student_xp_events
                 WHERE student_id = v_target AND day BETWEEN v_from AND v_to),
      'new_bests', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('label', e.label, 'score', e.score_label) ORDER BY e.created_at DESC)
          FROM (SELECT * FROM public.student_xp_events
                 WHERE student_id = v_target AND day BETWEEN v_from AND v_to
                   AND is_personal_best AND NOT first_best
                 ORDER BY created_at DESC LIMIT 5) e
      ), '[]'::jsonb),
      'new_badges', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('name', c.name, 'icon', c.icon) ORDER BY b.earned_at DESC)
          FROM public.student_badges b JOIN public.badge_catalogue c ON c.key = b.badge_key
         WHERE b.student_id = v_target
           AND (b.earned_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN v_from AND v_to
      ), '[]'::jsonb)
    )
  );
END;
$function$;

-- 5. League board -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.league_board(p_tier smallint DEFAULT NULL::smallint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_net boolean := public.is_network_admin();
  v_centre uuid := public.my_centre();
  v_staff boolean;
  v_week date := date_trunc('week', public.today_ist())::date;
  v_global boolean := public.global_leaderboard_enabled();
  v_mine record;
  v_tier smallint;
  v_rows jsonb;
  v_tiers jsonb;
  v_last jsonb;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  v_staff := public.is_admin() OR v_net OR public.is_teacher(v_me)
             OR COALESCE(public.my_role() IN ('centre_head', 'vice_centre_head'), false);

  BEGIN
    PERFORM public.settle_once_a_day('league');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'league settle failed: %', SQLERRM;
  END;

  SELECT COALESCE(sl.tier, 1)::smallint AS tier, p.centre_id, p.id AS student_id,
         CASE WHEN v_global THEN '' ELSE COALESCE(p.level, '') END AS lvl
    INTO v_mine
    FROM public.profiles p LEFT JOIN public.student_leagues sl ON sl.student_id = p.id
   WHERE p.id = v_me AND p.role = 'student' AND p.active AND p.leaderboard_visible
     AND (v_net OR p.centre_id = v_centre);

  IF v_staff THEN
    v_tier := COALESCE(p_tier, 1);
  ELSIF v_mine.student_id IS NULL THEN
    RETURN jsonb_build_object('member', false);
  ELSE
    v_tier := v_mine.tier;
  END IF;

  -- Groups are the same as league_members(); XP is added up only for the rows shown.
  WITH base AS MATERIALIZED (
    SELECT p.id, p.centre_id, p.full_name, p.student_code, p.avatar_path,
           COALESCE(sl.tier, 1)::smallint AS tier,
           CASE WHEN v_global THEN '' ELSE COALESCE(p.level, '') END AS lvl
      FROM public.profiles p
      LEFT JOIN public.student_leagues sl ON sl.student_id = p.id
     WHERE p.role = 'student' AND p.active AND p.leaderboard_visible
       AND (v_net OR p.centre_id = v_centre)
  ),
  grouped AS (
    SELECT b.*,
           ((row_number() OVER (PARTITION BY b.centre_id, b.lvl ORDER BY md5(b.id::text || v_week::text)) - 1) / 20)::integer AS group_no
      FROM base b WHERE b.tier = v_tier
  ),
  shown AS (
    SELECT g.*, COALESCE((SELECT sum(x.xp) FROM public.student_xp_events x
                           WHERE x.student_id = g.id AND x.day BETWEEN v_week AND v_week + 6), 0)::bigint AS xp
      FROM grouped g
     WHERE v_staff OR (g.lvl = v_mine.lvl
                       AND g.group_no = (SELECT mg.group_no FROM grouped mg WHERE mg.id = v_me))
  ),
  g AS (
    SELECT s.id AS student_id, s.lvl, s.group_no, s.xp,
           public.display_name_for(s.full_name, s.student_code) AS dn,
           public.avatar_visible(s.id, s.avatar_path) AS av,
           (rank() OVER (PARTITION BY s.centre_id, s.lvl, s.group_no ORDER BY s.xp DESC))::integer AS rk,
           (count(*) OVER (PARTITION BY s.centre_id, s.lvl, s.group_no))::integer AS sz,
           c.code AS centre_code
      FROM shown s LEFT JOIN public.centres c ON c.id = s.centre_id
  )
  SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
           'rank', g.rk, 'display_name', g.dn, 'xp', g.xp, 'is_me', g.student_id = v_me,
           'avatar_path', g.av,
           'zone', CASE WHEN public.league_zone(v_tier, g.rk, g.sz, g.xp) = 'down' AND NOT v_staff AND g.student_id <> v_me
                        THEN '' ELSE public.league_zone(v_tier, g.rk, g.sz, g.xp) END,
           'group', CASE WHEN v_net THEN COALESCE(g.centre_code, '-') || ' ' ELSE '' END
                    || CASE WHEN v_staff THEN NULLIF(g.lvl, '') || ' ' ELSE '' END || 'Group ' || (g.group_no + 1)
         ) ORDER BY g.centre_code, g.lvl, g.group_no, g.rk, g.dn) FROM g), '[]'::jsonb),
         (SELECT jsonb_agg(jsonb_build_object('tier', t.tier, 'name', t.name, 'icon', t.icon,
                     'students', COALESCE(n.n, 0)) ORDER BY t.tier)
            FROM public.league_tiers t
            LEFT JOIN (SELECT b.tier, count(*) AS n FROM base b GROUP BY b.tier) n ON n.tier = t.tier)
    INTO v_rows, v_tiers;

  SELECT jsonb_build_object('week_start', r.week_start, 'tier_before', r.tier_before, 'tier_after', r.tier_after,
                            'rank', r.rank, 'group_size', r.group_size, 'xp', r.xp)
    INTO v_last
    FROM public.league_results r
   WHERE r.student_id = v_me
   ORDER BY r.week_start DESC LIMIT 1;

  RETURN jsonb_build_object(
    'member', true,
    'staff', v_staff,
    'tier', v_tier,
    'week', jsonb_build_object('from', v_week, 'to', v_week + 6),
    'tiers', v_tiers,
    'rows', v_rows,
    'last', v_last
  );
END;
$function$;

-- 6. Live duels: a student's centre ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.live_duel_centre_of(p_student uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT centre_id FROM public.profiles WHERE id = p_student
$function$;

-- 7. Display names: read the one setting they need -----------------------------------------
CREATE OR REPLACE FUNCTION public.display_name_for(p_name text, p_code text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_mode text;
  v_parts text[];
BEGIN
  SELECT cs.value INTO v_mode FROM public.competition_settings cs WHERE cs.key = 'leaderboard_names';
  IF v_mode = 'student_code' THEN
    RETURN p_code;
  END IF;
  v_parts := regexp_split_to_array(trim(p_name), '\s+');
  IF array_length(v_parts, 1) > 1 THEN
    RETURN initcap(v_parts[1]) || ' ' || upper(left(v_parts[array_length(v_parts, 1)], 1)) || '.';
  END IF;
  RETURN initcap(v_parts[1]);
END;
$function$;

-- 8. XP totals: rank within the level ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.xp_totals(p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := public.today_ist();
  v_from date;
  v_to date;
  w record;
  v_s_from date;
  v_s_to date;
  v_total bigint;
  v_season bigint;
  v_week bigint;
  v_day bigint;
  v_rounds_today integer;
  v_streak record;
  v_level text;
  v_rank jsonb;
  v_srank jsonb;
  v_mascot jsonb;
BEGIN
  SELECT b.d_from, b.d_to INTO v_from, v_to FROM public.period_bounds('week') b;
  SELECT * INTO w FROM public.season_bounds(v_today);
  v_s_from := w.s_from;
  v_s_to := w.s_to;

  SELECT COALESCE(sum(xp), 0),
         COALESCE(sum(xp) FILTER (WHERE day BETWEEN v_s_from AND v_s_to), 0),
         COALESCE(sum(xp) FILTER (WHERE day BETWEEN v_from AND v_to), 0),
         COALESCE(sum(xp) FILTER (WHERE day = v_today), 0),
         count(*) FILTER (WHERE day = v_today)
    INTO v_total, v_season, v_week, v_day, v_rounds_today
    FROM public.student_xp_events WHERE student_id = p_student;

  SELECT * INTO v_streak FROM public.streak_calc(p_student);
  SELECT p.level INTO v_level FROM public.profiles p WHERE p.id = p_student;

  -- Names are worked out only for the one student above, not for the whole level.
  WITH vals AS MATERIALIZED (
    SELECT p.id, COALESCE(x.wk, 0) AS v, COALESCE(x.ss, 0) AS sv
      FROM public.profiles p
      LEFT JOIN LATERAL (
        SELECT sum(xp) FILTER (WHERE day BETWEEN v_from AND v_to) AS wk,
               sum(xp) FILTER (WHERE day BETWEEN v_s_from AND v_s_to) AS ss
          FROM public.student_xp_events
         WHERE student_id = p.id
           AND day BETWEEN LEAST(v_s_from, v_from) AND GREATEST(v_s_to, v_to)
      ) x ON true
     WHERE p.role = 'student' AND p.active
       AND p.level IS NOT DISTINCT FROM v_level
       AND (p.leaderboard_visible OR p.id = p_student)
  ),
  me AS (SELECT v, sv FROM vals WHERE id = p_student),
  above AS (
    SELECT public.display_name_for(p.full_name, p.student_code) AS dn, vv.v
      FROM vals vv JOIN public.profiles p ON p.id = vv.id
     WHERE vv.v = (SELECT min(o.v) FROM vals o, me WHERE o.v > me.v)
     ORDER BY 1 LIMIT 1
  ),
  s_above AS (
    SELECT public.display_name_for(p.full_name, p.student_code) AS dn, vv.sv
      FROM vals vv JOIN public.profiles p ON p.id = vv.id
     WHERE vv.sv = (SELECT min(o.sv) FROM vals o, me WHERE o.sv > me.sv)
     ORDER BY 1 LIMIT 1
  )
  SELECT jsonb_build_object(
    'rank', CASE WHEN (SELECT v FROM me) > 0 THEN 1 + (SELECT count(*) FROM vals, me WHERE vals.v > me.v) END,
    'of', (SELECT count(*) FROM vals WHERE v > 0),
    'level', v_level,
    'above_name', (SELECT dn FROM above),
    'gap', (SELECT above.v - me.v FROM above, me)
  ),
  jsonb_build_object(
    'rank', CASE WHEN (SELECT sv FROM me) > 0 THEN 1 + (SELECT count(*) FROM vals, me WHERE vals.sv > me.sv) END,
    'of', (SELECT count(*) FROM vals WHERE sv > 0),
    'level', v_level,
    'above_name', (SELECT dn FROM s_above),
    'gap', (SELECT s_above.sv - me.sv FROM s_above, me)
  )
  INTO v_rank, v_srank;

  SELECT jsonb_build_object('kind', m.kind, 'equipped', m.equipped_item) INTO v_mascot
    FROM public.student_mascots m WHERE m.student_id = p_student;

  RETURN jsonb_build_object(
    'total_xp', v_total,
    'lifetime_xp', v_total,
    'season_xp', v_season,
    'season', jsonb_build_object(
      'from', v_s_from,
      'to', v_s_to,
      'days_left', v_s_to - v_today + 1,
      'name', w.name,
      'theme', w.theme,
      'themed', w.themed_id IS NOT NULL
    ),
    'week_xp', v_week,
    'today_xp', v_day,
    'rounds_today', v_rounds_today,
    'week_from', v_from,
    'week_to', v_to,
    'tier', public.xp_season_tier_for(v_season, v_s_to - v_s_from + 1, w.themed_id IS NOT NULL),
    'streak', jsonb_build_object(
      'current', COALESCE(v_streak.current_streak, 0),
      'best', COALESCE(v_streak.best_streak, 0),
      'shields', COALESCE(v_streak.shields, 0),
      'active_today', COALESCE(v_streak.active_today, false)
    ),
    'week_rank', v_rank,
    'season_rank', v_srank,
    'level', v_level,
    'mascot', v_mascot
  );
END;
$function$;

-- 9. Live duels home ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_live_duels()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE public.live_duels SET status = 'expired', finished_at = now()
   WHERE status = 'invited' AND invite_expires_at < now() AND (a_id = v_me OR b_id = v_me);
  RETURN jsonb_build_object(
    'enabled', public.live_duel_enabled(),
    'rating', COALESCE((SELECT to_jsonb(r) - 'student_id' FROM public.duel_ratings r WHERE r.student_id = v_me),
                       jsonb_build_object('rating', 1000, 'played', 0, 'won', 0, 'drawn', 0, 'lost', 0)),
    'active', (SELECT d.id FROM public.live_duels d
                WHERE (d.a_id = v_me OR d.b_id = v_me) AND d.status = 'live'
                  AND d.end_at + interval '2 seconds' > now()
                ORDER BY d.created_at DESC LIMIT 1),
    'invites', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'from_name', public.display_name_for(p.full_name, p.student_code),
                                          'category_name', d.category_name, 'expires_at', d.invite_expires_at)
                       ORDER BY d.created_at DESC)
        FROM public.live_duels d JOIN public.profiles p ON p.id = d.a_id
       WHERE d.b_id = v_me AND d.status = 'invited'), '[]'::jsonb),
    'mates', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id,
               'display_name', public.display_name_for(p.full_name, p.student_code),
               'avatar_path', public.avatar_visible(p.id, p.avatar_path))
             ORDER BY public.display_name_for(p.full_name, p.student_code))
        FROM public.profiles p
       WHERE p.role = 'student' AND p.active AND p.leaderboard_visible AND p.id <> v_me
         AND p.level IS NOT DISTINCT FROM (SELECT m.level FROM public.profiles m WHERE m.id = v_me)
         AND p.centre_id IS NOT DISTINCT FROM (SELECT m.centre_id FROM public.profiles m WHERE m.id = v_me)), '[]'::jsonb),
    'sent', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'to_name', public.display_name_for(p.full_name, p.student_code),
                                          'expires_at', d.invite_expires_at))
        FROM public.live_duels d JOIN public.profiles p ON p.id = d.b_id
       WHERE d.a_id = v_me AND d.status = 'invited'), '[]'::jsonb),
    'recent', COALESCE((
      SELECT jsonb_agg(x.j ORDER BY x.at DESC) FROM (
        SELECT d.finished_at AS at, jsonb_build_object(
          'id', d.id, 'kind', d.kind, 'finished_at', d.finished_at, 'category_name', d.category_name,
          'other_name', CASE WHEN d.b_id IS NULL THEN COALESCE(d.ghost->>'label', 'Ghost runner')
                             ELSE public.display_name_for(p.full_name, p.student_code) END,
          'my_correct', CASE WHEN d.a_id = v_me THEN d.a_correct ELSE d.b_correct END,
          'other_correct', CASE WHEN d.a_id = v_me THEN d.b_correct ELSE d.a_correct END,
          'xp', CASE WHEN d.a_id = v_me THEN d.a_xp ELSE d.b_xp END,
          'rating_delta', CASE WHEN d.a_id = v_me THEN d.a_rating_delta ELSE d.b_rating_delta END,
          'result', CASE WHEN d.result IN ('draw', 'none') THEN d.result
                         WHEN (d.result = 'a') = (d.a_id = v_me) THEN 'won' ELSE 'lost' END) AS j
          FROM public.live_duels d
          LEFT JOIN public.profiles p ON p.id = CASE WHEN d.a_id = v_me THEN d.b_id ELSE d.a_id END
         WHERE (d.a_id = v_me OR d.b_id = v_me) AND d.status = 'done'
         ORDER BY d.finished_at DESC LIMIT 15) x), '[]'::jsonb)
  );
END;
$function$;
