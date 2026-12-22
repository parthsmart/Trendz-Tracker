-- ==============================================================================
-- 76_student_home_bundle.sql
-- One request for the student home page instead of about 27.
--
-- student_home_bundle() runs the same functions and reads the page already used,
-- as the signed-in student (SECURITY INVOKER), so every permission check and row
-- level security rule applies exactly as before. It returns one object keyed by
-- function name. A part that fails is left out, and the page then asks for that
-- part on its own (js/homeBundle.js), so one broken feature can't blank the page.
-- Rollback: supabase/rollbacks/76_student_home_bundle_rollback.sql
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.student_home_bundle()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_out jsonb := '{}'::jsonb;
  v_part jsonb;
  p record;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501';
  END IF;

  -- Fixed queries only; $1 is the caller. Order matters once: homework_auto_credit
  -- must finish before the homework reads.
  FOR p IN SELECT * FROM (VALUES
    (1,  'feature_flags_list',   'SELECT jsonb_agg(to_jsonb(x)) FROM public.feature_flags_list() x'),
    (2,  'my_centre_status',     'SELECT to_jsonb(public.my_centre_status())'),
    (3,  'my_preferences',       'SELECT COALESCE(jsonb_agg(to_jsonb(x)), ''[]'') FROM public.my_preferences() x'),
    (4,  'today_ist',            'SELECT to_jsonb(public.today_ist())'),
    (5,  'get_student_effective_access', 'SELECT to_jsonb(public.get_student_effective_access($1))'),
    (6,  'my_account_status',    'SELECT public.my_account_status()'),
    (7,  'get_eligible_live_classes_for_student', 'SELECT COALESCE(jsonb_agg(to_jsonb(x)), ''[]'') FROM public.get_eligible_live_classes_for_student($1) x'),
    (8,  'streak_for',           'SELECT jsonb_agg(to_jsonb(x)) FROM public.streak_for($1) x'),
    (9,  'todo_for',             'SELECT COALESCE(jsonb_agg(to_jsonb(x)), ''[]'') FROM public.todo_for($1) x'),
    (10, 'my_xp_summary',        'SELECT public.my_xp_summary($1)'),
    (11, 'arena_summary',        'SELECT public.arena_summary()'),
    (12, 'star_of_month',        'SELECT public.star_of_month()'),
    (13, 'my_live_duels',        'SELECT public.my_live_duels()'),
    (14, 'social_home',          'SELECT public.social_home()'),
    (15, 'social_feed',          'SELECT public.social_feed(''level'', NULL, 5)'),
    (16, 'my_weekly_tests',      'SELECT public.my_weekly_tests()'),
    (17, 'my_notifications',     'SELECT COALESCE(jsonb_agg(to_jsonb(x)), ''[]'') FROM public.my_notifications() x'),
    (18, 'my_duels',             'SELECT to_jsonb(public.my_duels())'),
    (27, 'duel_lobby',           'SELECT public.duel_lobby(false, true, NULL)'),
    (19, 'homework_auto_credit', 'SELECT to_jsonb(public.homework_auto_credit())'),
    (20, 'table:student_messages', $q$
      SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]')
        FROM (SELECT id, title, body, needs_attention, attention_reason, linked_type, linked_id, link, read_at, created_at
                FROM public.student_messages WHERE student_id = $1 AND dismissed_at IS NULL) x $q$),
    (21, 'table:homework_completions', $q$
      SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]') FROM public.homework_completions x WHERE x.student_id = $1 $q$),
    (22, 'table:homework_assignments', $q$
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', a.id, 'title', a.title, 'instructions', a.instructions, 'assigned_by', a.assigned_by,
               'target_type', a.target_type, 'target_level', a.target_level, 'target_student_id', a.target_student_id,
               'activity_type', a.activity_type, 'category_id', a.category_id, 'settings', a.settings,
               'duration_seconds', a.duration_seconds, 'required_count', a.required_count,
               'assigned_date', a.assigned_date, 'due_date', a.due_date, 'created_at', a.created_at,
               'assigner', (SELECT jsonb_build_object('full_name', w.full_name, 'student_code', w.student_code)
                              FROM public.profiles w WHERE w.id = a.assigned_by))
               ORDER BY a.created_at DESC), '[]')
        FROM public.homework_assignments a $q$),
    (23, 'table:daily_tasks', $q$
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', t.id, 'flash_digits', t.flash_digits,
               'flash_count', t.flash_count, 'flash_speed_ms', t.flash_speed_ms, 'flash_mode', t.flash_mode)), '[]')
        FROM public.daily_tasks t WHERE t.active $q$),
    (24, 'table:categories', $q$
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'section', c.section,
               'sort_order', c.sort_order, 'active', c.active) ORDER BY c.sort_order), '[]')
        FROM public.categories c $q$),
    -- The home page only shows the last 7 days; 8 are sent so a late clock is covered.
    (25, 'table:results', $q$
      SELECT COALESCE(jsonb_agg(jsonb_build_object('correct', r.correct, 'total', r.total,
               'time_seconds', r.time_seconds, 'entry_date', r.entry_date, 'created_at', r.created_at)
               ORDER BY r.created_at DESC), '[]')
        FROM public.results r WHERE r.student_id = $1 AND r.entry_date >= public.today_ist() - 7 $q$),
    (26, 'table:activity_results', $q$
      SELECT COALESCE(jsonb_agg(jsonb_build_object('total', a.total, 'created_at', a.created_at)
               ORDER BY a.created_at DESC), '[]')
        FROM public.activity_results a WHERE a.student_id = $1 AND a.created_at >= now() - interval '8 days' $q$)
  ) AS q(n, name, query) ORDER BY n
  LOOP
    BEGIN
      EXECUTE p.query INTO v_part USING v_me;
      v_out := v_out || jsonb_build_object(p.name, v_part);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'student_home_bundle: % left out: %', p.name, SQLERRM;
    END;
  END LOOP;

  RETURN v_out;
END;
$function$;

REVOKE ALL ON FUNCTION public.student_home_bundle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_home_bundle() TO authenticated;
