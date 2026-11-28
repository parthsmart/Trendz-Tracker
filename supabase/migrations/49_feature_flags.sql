-- 49_feature_flags.sql
-- Owner-controlled feature switches.
--
-- Every student-facing page or dashboard block has a key in public.feature_flags
-- with one of three states:
--   everyone    shown to everybody who could see it before
--   owner_only  shown only to the owner (marked "Preview"), hidden from everyone else
--   off         hidden from everybody, and its write paths are refused
--
-- * Signed-in users read the switches through feature_flags_list().
-- * Only the owner (is_owner(): role owner, or legacy admin) changes them, through
--   feature_flag_set(). Every change is written to feature_flag_audit.
-- * feature_allowed(key) / feature_allowed_for(key, user) answer "may this person use it?"
--   for RPCs, triggers and the service-role API. Unknown keys are allowed, so a page
--   that registers a key before its row exists keeps working.
-- * feature_guard() is a BEFORE INSERT trigger that refuses writes made by a signed-in
--   user while that feature is not allowed for them (store purchases, chests, friend
--   requests, reactions, live duel answers). Service-role writes (auth.uid() IS NULL)
--   pass; the API checks feature_allowed_for() itself.
--
-- Safe to run more than once: seeds update labels and groups but never the owner's state.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,47}$'),
  label       text NOT NULL,
  group_name  text NOT NULL DEFAULT 'Other',
  description text NOT NULL DEFAULT '',
  state       text NOT NULL DEFAULT 'everyone' CHECK (state IN ('everyone', 'owner_only', 'off')),
  sort_order  integer NOT NULL DEFAULT 0,
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_flags FROM PUBLIC, anon, authenticated;

-- Append-only: no policies, written only by feature_flag_set().
CREATE TABLE IF NOT EXISTS public.feature_flag_audit (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  actor_id   uuid,
  actor_role text,
  key        text NOT NULL,
  before_state text,
  after_state  text NOT NULL
);
CREATE INDEX IF NOT EXISTS feature_flag_audit_key_idx ON public.feature_flag_audit (key, at DESC);
ALTER TABLE public.feature_flag_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_flag_audit FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.feature_flag_audit_id_seq FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Seeds (state is only set on first insert)
-- ---------------------------------------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('live_duels',          'Live duels',              'Play',       'Real-time 1v1 duels and the Live Duel page (Off hides the whole page).',                     'everyone',  10),
  ('ghost_race',          'Ghost race',              'Play',       'Race a recorded run when nobody is online.',                     'everyone',  11),
  ('battle_royale',       'Battle royale',           'Play',       'Many-player knockout rounds on the Live Duel page.',              'everyone',  12),
  ('tournaments',         'Tournaments',             'Play',       'Bracket tournaments of live duels.',                             'everyone',  13),
  ('duels',               'Challenge duels',         'Play',       'Send a classmate a duel to play in their own time (Duels page).', 'everyone',  14),
  ('leagues',             'Leagues',                 'Play',       'Weekly leagues and the Arena page.',                             'everyone',  15),
  ('avatar_store',        'Avatar store and chests', 'Rewards',    'Coins, the Store page, avatar items and daily chests.',          'everyone',  20),
  ('collectible_cards',   'Collectible cards',       'Rewards',    'Cards from chests and the profile card showcase.',              'everyone',  21),
  ('friends_feed',        'Friends and class feed',  'Social',     'Friends page, friend requests, class feed and reactions.',      'everyone',  30),
  ('journey_map',         'Journey and mascot',      'World',      'Level journey map, boss rounds and the mascot.',                'everyone',  40),
  ('seasons',             'Seasons',                 'World',      'Themed 8-week seasons.',                                         'everyone',  41),
  ('memoriad',            'Memoriad',                'Practice',   'Memoriad practice and competitions.',                           'everyone',  50),
  ('excel_main_round',    'Excel-style main round',  'Practice',   'Online main round practice (the Excel-style paper).',           'everyone',  51),
  ('oral_rounds',         'Oral rounds',             'Practice',   'Oral round practice.',                                           'everyone',  52),
  ('weekly_test_practice','Weekly-test practice',    'Practice',   'Retake a closed weekly test for practice.',                     'everyone',  53),
  ('progress',            'Progress',                'Practice',   'The Progress page.',                                             'everyone',  54),
  ('sound_music',         'Sound and music',         'Comfort',    'Sound cues, buzzes and background music.',                       'everyone',  60),
  ('dash_live_duels',     'Live duels card',         'Home blocks','The Live duels card on the student home.',                      'everyone',  70),
  ('dash_my_xp',          'My XP',                   'Home blocks','The XP progress card on the student home.',                     'everyone',  71),
  ('dash_my_day',         'My Day',                  'Home blocks','Today''s tasks and homework on the student home.',              'everyone',  72),
  ('dash_class_card',     'Class card',              'Home blocks','The My class card on the student home.',                        'everyone',  73),
  ('dash_daily_challenge','Daily challenge',         'Home blocks','The daily challenge card on the student home.',                 'everyone',  74),
  ('dash_stars',          'Stars of the month',      'Home blocks','The stars card on the student home.',                           'everyone',  75),
  ('weak_spot_drills',    'Weak-spot drills',        'Coming soon','Drills built from each student''s mistakes.',                   'owner_only',90),
  ('skill_heatmap',       'Skill heatmap',           'Coming soon','A heatmap of strengths and gaps by skill.',                     'owner_only',91),
  ('exam_readiness',      'Exam readiness',          'Coming soon','A readiness score before competitions and exams.',              'owner_only',92),
  ('rush_mode',           'Rush mode',               'Coming soon','Fast-paced timed rush rounds.',                                 'owner_only',93),
  ('virtual_abacus',      'Virtual abacus',          'Coming soon','An on-screen abacus for practice.',                             'owner_only',94)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label,
      group_name = EXCLUDED.group_name,
      description = EXCLUDED.description,
      sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 3. Read and decide
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feature_flags_list()
RETURNS TABLE (key text, label text, group_name text, description text, state text,
               sort_order integer, updated_at timestamptz, updated_by_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_owner boolean := public.is_owner();
BEGIN
  IF auth.uid() IS NULL OR public.my_role() IS NULL THEN
    RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT f.key, f.label, f.group_name, f.description, f.state, f.sort_order,
           CASE WHEN v_owner THEN f.updated_at END,
           CASE WHEN v_owner THEN (SELECT p.full_name FROM public.profiles p WHERE p.id = f.updated_by) END
      FROM public.feature_flags f
     ORDER BY f.sort_order, f.key;
END
$$;

-- May the signed-in person use this feature?
CREATE OR REPLACE FUNCTION public.feature_allowed(p_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
    WHEN 'off' THEN false
    WHEN 'owner_only' THEN public.is_owner()
    ELSE true END
$$;

-- Same question for the service-role API, about a user it has already verified.
CREATE OR REPLACE FUNCTION public.feature_allowed_for(p_key text, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE (SELECT f.state FROM public.feature_flags f WHERE f.key = p_key)
    WHEN 'off' THEN false
    WHEN 'owner_only' THEN COALESCE((SELECT p.role IN ('owner', 'admin') AND p.active
                                       FROM public.profiles p WHERE p.id = p_user), false)
    ELSE true END
$$;

-- ---------------------------------------------------------------------------
-- 4. Owner writes (audited)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feature_flag_set(p_key text, p_state text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_before text;
  v_label text;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can change feature switches.' USING ERRCODE = '42501';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('everyone', 'owner_only', 'off') THEN
    RAISE EXCEPTION 'State must be everyone, owner_only or off.' USING ERRCODE = '22023';
  END IF;
  SELECT f.state, f.label INTO v_before, v_label FROM public.feature_flags f WHERE f.key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown feature switch: %', p_key USING ERRCODE = '22023';
  END IF;
  IF v_before IS DISTINCT FROM p_state THEN
    UPDATE public.feature_flags SET state = p_state, updated_by = auth.uid(), updated_at = now()
     WHERE key = p_key;
    INSERT INTO public.feature_flag_audit (actor_id, actor_role, key, before_state, after_state)
    VALUES (auth.uid(), public.my_role(), p_key, v_before, p_state);
  END IF;
  RETURN jsonb_build_object('key', p_key, 'label', v_label, 'state', p_state, 'previous', v_before);
END
$$;

-- Recent changes for the owner page.
CREATE OR REPLACE FUNCTION public.feature_flag_audit_recent(p_limit integer DEFAULT 30)
RETURNS TABLE (at timestamptz, key text, before_state text, after_state text, actor_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can see feature switch history.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT a.at, a.key, a.before_state, a.after_state, p.full_name
      FROM public.feature_flag_audit a LEFT JOIN public.profiles p ON p.id = a.actor_id
     ORDER BY a.at DESC, a.id DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 200);
END
$$;

-- ---------------------------------------------------------------------------
-- 5. Server-side guard on user writes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feature_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.feature_allowed(TG_ARGV[0]) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'This feature is switched off for now.'
    USING ERRCODE = 'P0001', HINT = 'feature_off:' || TG_ARGV[0];
END
$$;

DO $$
DECLARE
  g record;
BEGIN
  FOR g IN SELECT * FROM (VALUES
      ('student_avatar_items', 'avatar_store'),
      ('chest_claims',         'avatar_store'),
      ('friend_requests',      'friends_feed'),
      ('social_reactions',     'friends_feed'),
      ('royale_answers',       'battle_royale'),
      ('tournament_entries',   'tournaments')
    ) AS t(tbl, feature)
  LOOP
    IF to_regclass('public.' || g.tbl) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS feature_guard_%1$s ON public.%1$I', g.tbl);
      EXECUTE format('CREATE TRIGGER feature_guard_%1$s BEFORE INSERT ON public.%1$I
                        FOR EACH ROW EXECUTE FUNCTION public.feature_guard(%2$L)', g.tbl, g.feature);
    END IF;
  END LOOP;
END
$$;

-- Live duel answers: "Beat my best" / "Race a topper" ghosts follow ghost_race,
-- tournament matches follow tournaments, every other duel (quick match, challenge, rematch, bot fallback) follows live_duels.
CREATE OR REPLACE FUNCTION public.feature_guard_live_duel_answer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT CASE WHEN d.kind = 'ghost' AND COALESCE(d.ghost->>'target', '') IN ('best', 'topper') THEN 'ghost_race'
              WHEN d.kind = 'tournament' THEN 'tournaments'
              ELSE 'live_duels' END
    INTO v_key FROM public.live_duels d WHERE d.id = NEW.duel_id;
  IF public.feature_allowed(COALESCE(v_key, 'live_duels')) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'This feature is switched off for now.'
    USING ERRCODE = 'P0001', HINT = 'feature_off:' || COALESCE(v_key, 'live_duels');
END
$$;

DO $$
BEGIN
  IF to_regclass('public.live_duel_answers') IS NOT NULL AND to_regclass('public.live_duels') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS feature_guard_live_duel_answers ON public.live_duel_answers;
    CREATE TRIGGER feature_guard_live_duel_answers BEFORE INSERT ON public.live_duel_answers
      FOR EACH ROW EXECUTE FUNCTION public.feature_guard_live_duel_answer();
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.feature_flags_list() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.feature_allowed(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.feature_allowed_for(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.feature_flag_set(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.feature_flag_audit_recent(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.feature_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.feature_guard_live_duel_answer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.feature_flags_list() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.feature_allowed(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.feature_allowed_for(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.feature_flag_set(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.feature_flag_audit_recent(integer) TO authenticated;
