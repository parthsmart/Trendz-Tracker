-- Rollback for 74_fast_reads.sql: puts back the exact earlier function bodies.
-- The indexes are harmless and stay, except the XP one, which goes back to its old form.

CREATE OR REPLACE FUNCTION public.my_account_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_state text := COALESCE((SELECT f.state FROM public.feature_flags f WHERE f.key = 'auto_pause_idle'), 'off');
  r record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;
  SELECT s.*, (SELECT idle_days FROM public.inactivity_settings WHERE id) AS idle_days
    INTO r FROM public.student_idle_status() s WHERE s.student_id = auth.uid();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('student', false);
  END IF;
  RETURN jsonb_build_object(
    'student', true,
    'active', r.active,
    'reason', r.deactivated_reason,
    'idle_days', r.idle_days,
    'days_left', CASE WHEN v_state = 'everyone' AND r.active THEN r.days_left END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.streak_calc(p_student uuid)
 RETURNS TABLE(current_streak integer, best_streak integer, shields integer, active_today boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_today DATE := public.today_ist();
  v_days DATE[];
  v_start DATE;
  v_d DATE;
  v_streak INTEGER := 0;
  v_best INTEGER := 0;
  v_shields INTEGER := 0;
  v_counts BOOLEAN;
  v_today_counts BOOLEAN := false;
BEGIN
  IF p_student IS NULL THEN
    RETURN QUERY SELECT 0, 0, 0, false;
    RETURN;
  END IF;

  -- Collect all distinct dates with valid practice in IST
  SELECT array_agg(DISTINCT dt ORDER BY dt ASC) INTO v_days FROM (
    SELECT (r.entry_date) AS dt
      FROM public.results r
     WHERE r.student_id = p_student AND COALESCE(r.total, 0) > 0
    UNION
    SELECT (a.created_at AT TIME ZONE 'Asia/Kolkata')::DATE AS dt
      FROM public.activity_results a
     WHERE a.student_id = p_student AND COALESCE(a.total, 0) > 0
  ) q;

  IF v_days IS NULL OR array_length(v_days, 1) IS NULL THEN
    RETURN QUERY SELECT 0, 0, 0, false;
    RETURN;
  END IF;

  SELECT min(x) INTO v_start FROM unnest(v_days) AS x;

  -- Ascending day-by-day evaluation
  FOR v_d IN SELECT g::DATE FROM generate_series(v_start, v_today, interval '1 day') AS g LOOP
    v_counts := public.streak_day_counts(p_student, v_d, (v_d = ANY (v_days)));

    IF v_d = v_today THEN
      v_today_counts := v_counts;
    END IF;

    IF v_counts THEN
      v_streak := v_streak + 1;
      IF v_streak > v_best THEN
        v_best := v_streak;
      END IF;
      -- Earn 1 shield every 7 completed days, capped at 1
      IF v_streak % 7 = 0 THEN
        v_shields := 1;
      END IF;
    ELSIF v_d < v_today THEN
      -- Incomplete or missed past day
      IF v_shields > 0 THEN
        v_shields := v_shields - 1;
      ELSE
        v_streak := 0;
      END IF;
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_streak, v_best, v_shields, v_today_counts;
END;
$function$;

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
    PERFORM public.xp_settle_awards();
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
    PERFORM public.xp_settle_awards();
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
  v_mine record;
  v_tier smallint;
  v_rows jsonb;
  v_last jsonb;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  v_staff := public.is_admin() OR v_net OR public.is_teacher(v_me)
             OR COALESCE(public.my_role() IN ('centre_head', 'vice_centre_head'), false);

  BEGIN
    PERFORM public.league_settle();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'league settle failed: %', SQLERRM;
  END;

  CREATE TEMP TABLE IF NOT EXISTS _league_m ON COMMIT DROP AS
    SELECT * FROM public.league_members(v_week) WITH NO DATA;
  TRUNCATE _league_m;
  INSERT INTO _league_m SELECT * FROM public.league_members(v_week)
   WHERE v_net OR centre_id = v_centre;

  SELECT * INTO v_mine FROM _league_m WHERE student_id = v_me;

  IF v_staff THEN
    v_tier := COALESCE(p_tier, 1);
  ELSIF v_mine.student_id IS NULL THEN
    RETURN jsonb_build_object('member', false);
  ELSE
    v_tier := v_mine.tier;
  END IF;

  WITH g AS (
    SELECT m.*,
           (rank() OVER (PARTITION BY m.centre_id, m.lvl, m.group_no ORDER BY m.xp DESC))::integer AS rk,
           (count(*) OVER (PARTITION BY m.centre_id, m.lvl, m.group_no))::integer AS sz,
           c.code AS centre_code
      FROM _league_m m
      LEFT JOIN public.centres c ON c.id = m.centre_id
     WHERE m.tier = v_tier
       AND (v_staff OR (m.centre_id IS NOT DISTINCT FROM v_mine.centre_id
                        AND m.lvl = v_mine.lvl AND m.group_no = v_mine.group_no))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'rank', g.rk, 'display_name', g.dn, 'xp', g.xp, 'is_me', g.student_id = v_me,
           'avatar_path', g.av,
           'zone', CASE WHEN public.league_zone(v_tier, g.rk, g.sz, g.xp) = 'down' AND NOT v_staff AND g.student_id <> v_me
                        THEN '' ELSE public.league_zone(v_tier, g.rk, g.sz, g.xp) END,
           'group', CASE WHEN v_net THEN COALESCE(g.centre_code, '-') || ' ' ELSE '' END
                    || CASE WHEN v_staff THEN NULLIF(g.lvl, '') || ' ' ELSE '' END || 'Group ' || (g.group_no + 1)
         ) ORDER BY g.centre_code, g.lvl, g.group_no, g.rk, g.dn), '[]'::jsonb)
    INTO v_rows FROM g;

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
    'tiers', (SELECT jsonb_agg(jsonb_build_object('tier', t.tier, 'name', t.name, 'icon', t.icon,
                     'students', (SELECT count(*) FROM _league_m m WHERE m.tier = t.tier)) ORDER BY t.tier)
                FROM public.league_tiers t),
    'rows', v_rows,
    'last', v_last
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.live_duel_centre_of(p_student uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'centre_id') THEN
    EXECUTE 'SELECT centre_id FROM public.profiles WHERE id = $1' INTO v USING p_student;
  END IF;
  RETURN v;
END;
$function$;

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
  SELECT r.leaderboard_names INTO v_mode FROM public.competition_rules() r;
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

  WITH elig AS (
    SELECT p.id, public.display_name_for(p.full_name, p.student_code) AS dn
      FROM public.profiles p
     WHERE p.role = 'student' AND p.active
       AND p.level IS NOT DISTINCT FROM v_level
       AND (p.leaderboard_visible OR p.id = p_student)
  ),
  vals AS (
    SELECT e.id, e.dn,
           COALESCE(x.wk, 0) AS v,
           COALESCE(x.ss, 0) AS sv
      FROM elig e
      LEFT JOIN LATERAL (
        SELECT sum(xp) FILTER (WHERE day BETWEEN v_from AND v_to) AS wk,
               sum(xp) FILTER (WHERE day BETWEEN v_s_from AND v_s_to) AS ss
          FROM public.student_xp_events
         WHERE student_id = e.id
           AND (day BETWEEN v_s_from AND v_s_to OR day BETWEEN v_from AND v_to)
      ) x ON true
  ),
  me AS (SELECT v, sv FROM vals WHERE id = p_student),
  above AS (
    SELECT vv.dn, vv.v FROM vals vv, me
     WHERE vv.v > me.v AND vv.id <> p_student
     ORDER BY vv.v ASC, vv.dn LIMIT 1
  ),
  s_above AS (
    SELECT vv.dn, vv.sv FROM vals vv, me
     WHERE vv.sv > me.sv AND vv.id <> p_student
     ORDER BY vv.sv ASC, vv.dn LIMIT 1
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
         AND public.live_duel_centre_of(p.id) IS NOT DISTINCT FROM public.live_duel_centre_of(v_me)), '[]'::jsonb),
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

DROP FUNCTION IF EXISTS public.settle_once_a_day(text);
DROP TABLE IF EXISTS public.settle_runs;
DROP FUNCTION IF EXISTS public.student_last_practice_of(uuid);
CREATE INDEX IF NOT EXISTS student_xp_events_student_day_idx ON public.student_xp_events (student_id, day);
DROP INDEX IF EXISTS public.student_xp_events_student_day_xp_idx;
