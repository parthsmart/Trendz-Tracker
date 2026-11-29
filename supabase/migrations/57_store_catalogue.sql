-- =============================================================================
-- 57: Store catalogue - about 100 new items, new shelves, earned items, Featured.
--
--   * avatar_items gains rarity, unlock (how an earned item is unlocked), how (the
--     line shown to students) and season_theme. Existing items get a rarity from their
--     price; every existing purchase, price and free item is unchanged.
--   * New shelves (slots): pet, runner (live-duel progress bar), victory and entrance
--     (live-duel effects), emote_pack (preset duel emotes, child-safe), abacus_skin
--     (virtual abacus) and sound_pack (correct-answer sound; only plays when the
--     student's own sound settings allow sound). They are worn through
--     student_style.extras and store_equip(), and follow the new 'store_extras' switch.
--   * Earned items (cost 0 + unlock rule) can never be bought: a badge, a passed boss
--     round, a Rush personal best or a season podium place unlocks them.
--   * Season items can only be bought while a themed season of that theme is running.
--   * Featured: 5 buyable items a week (same for everyone), 20% off that week.
--   * Weekly and level-up chests can also drop a store item the student does not own
--     yet (published in chest_odds() as item_chance; rarity uses the chest's weights).
--   * 13 new earned titles (titles are never sold).
--   * Coins only. No real money anywhere.
--
-- Rollback: supabase/rollbacks/57_store_catalogue_rollback.sql (keeps all data).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Catalogue columns and new shelves
-- ---------------------------------------------------------------------------
ALTER TABLE public.avatar_items DROP CONSTRAINT IF EXISTS avatar_items_slot_check;
ALTER TABLE public.avatar_items ADD CONSTRAINT avatar_items_slot_check
  CHECK (slot IN ('hair', 'hair_color', 'outfit', 'outfit_color', 'headwear', 'headwear_color',
                  'accessory', 'background', 'frame', 'name_color', 'banner',
                  'pet', 'runner', 'victory', 'entrance', 'emote_pack', 'abacus_skin', 'sound_pack'));

ALTER TABLE public.avatar_items ADD COLUMN IF NOT EXISTS rarity text;
ALTER TABLE public.avatar_items ADD COLUMN IF NOT EXISTS unlock text;
ALTER TABLE public.avatar_items ADD COLUMN IF NOT EXISTS how text;
ALTER TABLE public.avatar_items ADD COLUMN IF NOT EXISTS season_theme text;

UPDATE public.avatar_items
   SET rarity = CASE WHEN cost < 200 THEN 'common' WHEN cost < 500 THEN 'rare' WHEN cost < 1000 THEN 'epic' ELSE 'legendary' END
 WHERE rarity IS NULL;
ALTER TABLE public.avatar_items ALTER COLUMN rarity SET DEFAULT 'common';
ALTER TABLE public.avatar_items ALTER COLUMN rarity SET NOT NULL;

ALTER TABLE public.avatar_items DROP CONSTRAINT IF EXISTS avatar_items_rarity_check;
ALTER TABLE public.avatar_items ADD CONSTRAINT avatar_items_rarity_check
  CHECK (rarity IN ('common', 'rare', 'epic', 'legendary'));
ALTER TABLE public.avatar_items DROP CONSTRAINT IF EXISTS avatar_items_unlock_check;
ALTER TABLE public.avatar_items ADD CONSTRAINT avatar_items_unlock_check
  CHECK (unlock IS NULL OR (cost = 0 AND (unlock ~ '^badge:[a-z0-9_]+$' OR unlock IN ('boss', 'rush_pb', 'podium'))));
ALTER TABLE public.avatar_items DROP CONSTRAINT IF EXISTS avatar_items_season_check;
ALTER TABLE public.avatar_items ADD CONSTRAINT avatar_items_season_check
  CHECK (season_theme IS NULL OR season_theme IN ('space', 'ocean', 'jungle', 'arctic', 'desert', 'volcano'));

INSERT INTO public.avatar_items (key, slot, name, cost, sort_order, rarity, unlock, how, season_theme) VALUES
  ('hair.sidepart', 'hair', 'Side part', 70, 20, 'common', NULL, NULL, NULL),
  ('hair.wavy', 'hair', 'Wavy', 90, 21, 'common', NULL, NULL, NULL),
  ('hair.pigtails', 'hair', 'Pigtails', 100, 22, 'common', NULL, NULL, NULL),
  ('hair.mohawk', 'hair', 'Mohawk', 220, 23, 'rare', NULL, NULL, NULL),
  ('hair_color.red', 'hair_color', 'Red', 80, 20, 'common', NULL, NULL, NULL),
  ('hair_color.gold', 'hair_color', 'Gold shine', 500, 21, 'epic', NULL, NULL, NULL),
  ('headwear.headband', 'headwear', 'Sports headband', 80, 20, 'common', NULL, NULL, NULL),
  ('headwear.beanie', 'headwear', 'Bobble beanie', 90, 21, 'common', NULL, NULL, NULL),
  ('headwear.propeller', 'headwear', 'Thinking cap', 250, 22, 'rare', NULL, NULL, NULL),
  ('headwear.astronaut', 'headwear', 'Astronaut helmet', 700, 23, 'epic', NULL, NULL, NULL),
  ('headwear.beadcrown', 'headwear', 'Bead crown', 1400, 24, 'legendary', NULL, NULL, NULL),
  ('headwear.laurel', 'headwear', 'Champion laurel', 0, 25, 'legendary', 'badge:tourney_champion', 'Win a live duel tournament.', NULL),
  ('outfit.sweater', 'outfit', 'Maths sweater', 120, 20, 'common', NULL, NULL, NULL),
  ('outfit.beadhoodie', 'outfit', 'Abacus-bead hoodie', 300, 21, 'rare', NULL, NULL, NULL),
  ('outfit.ninja', 'outfit', 'Calculation ninja suit', 350, 22, 'rare', NULL, NULL, NULL),
  ('outfit.champion', 'outfit', 'Champion jacket', 650, 23, 'epic', NULL, NULL, NULL),
  ('outfit.spacesuit', 'outfit', 'Space suit', 750, 24, 'epic', NULL, NULL, NULL),
  ('outfit.wizardrobe', 'outfit', 'Flash wizard robe', 1300, 25, 'legendary', NULL, NULL, NULL),
  ('accessory.stickers', 'accessory', 'Number stickers', 60, 20, 'common', NULL, NULL, NULL),
  ('accessory.bowtie', 'accessory', 'Bow tie', 70, 21, 'common', NULL, NULL, NULL),
  ('accessory.pipin', 'accessory', 'Pi badge', 80, 22, 'common', NULL, NULL, NULL),
  ('accessory.roundspecs', 'accessory', 'Round specs', 90, 23, 'common', NULL, NULL, NULL),
  ('accessory.calclanyard', 'accessory', 'Calculator lanyard', 200, 24, 'rare', NULL, NULL, NULL),
  ('accessory.medal', 'accessory', 'Gold medal', 220, 25, 'rare', NULL, NULL, NULL),
  ('accessory.lightning', 'accessory', 'Lightning bolt', 240, 26, 'rare', NULL, NULL, NULL),
  ('accessory.visor', 'accessory', 'Speed visor', 520, 27, 'epic', NULL, NULL, NULL),
  ('accessory.trophy', 'accessory', 'Mini trophy', 0, 28, 'epic', 'badge:duel_win_10', 'Win 10 live duels.', NULL),
  ('background.flashcards', 'background', 'Flash cards', 100, 20, 'common', NULL, NULL, NULL),
  ('background.chalkboard', 'background', 'Chalkboard', 220, 21, 'rare', NULL, NULL, NULL),
  ('background.podium', 'background', 'Winner''s podium', 260, 22, 'rare', NULL, NULL, NULL),
  ('background.beadrain', 'background', 'Bead rain', 550, 23, 'epic', NULL, NULL, NULL),
  ('background.brainwaves', 'background', 'Brain waves', 600, 24, 'epic', NULL, NULL, NULL),
  ('background.goldhall', 'background', 'Hall of champions', 1250, 25, 'legendary', NULL, NULL, NULL),
  ('background.season_space', 'background', 'Space season', 300, 40, 'rare', NULL, 'Only in a Space season.', 'space'),
  ('background.season_ocean', 'background', 'Ocean season', 300, 41, 'rare', NULL, 'Only in an Ocean season.', 'ocean'),
  ('background.season_jungle', 'background', 'Jungle season', 300, 42, 'rare', NULL, 'Only in a Jungle season.', 'jungle'),
  ('background.season_arctic', 'background', 'Arctic season', 300, 43, 'rare', NULL, 'Only in an Arctic season.', 'arctic'),
  ('background.season_desert', 'background', 'Desert season', 300, 44, 'rare', NULL, 'Only in a Desert season.', 'desert'),
  ('background.season_volcano', 'background', 'Volcano season', 300, 45, 'rare', NULL, 'Only in a Volcano season.', 'volcano'),
  ('frame.chalk', 'frame', 'Chalk doodle', 120, 20, 'common', NULL, NULL, NULL),
  ('frame.neon', 'frame', 'Neon glow', 300, 21, 'rare', NULL, NULL, NULL),
  ('frame.bolt', 'frame', 'Lightning ring', 320, 22, 'rare', NULL, NULL, NULL),
  ('frame.galaxy', 'frame', 'Galaxy ring', 700, 23, 'epic', NULL, NULL, NULL),
  ('frame.diamond', 'frame', 'Diamond ring', 1500, 24, 'legendary', NULL, NULL, NULL),
  ('frame.flame', 'frame', 'Streak flame', 0, 25, 'epic', 'badge:streak_30', 'Reach a 30-day streak.', NULL),
  ('frame.blueflame', 'frame', 'Blue streak flame', 0, 26, 'legendary', 'badge:streak_100', 'Reach a 100-day streak.', NULL),
  ('frame.podium', 'frame', 'Golden podium', 0, 27, 'legendary', 'podium', 'Finish in the top 3 of your level in a season.', NULL),
  ('banner.confetti', 'banner', 'Confetti', 100, 20, 'common', NULL, NULL, NULL),
  ('banner.chalkboard', 'banner', 'Chalkboard', 120, 21, 'common', NULL, NULL, NULL),
  ('banner.flames', 'banner', 'Flames', 280, 22, 'rare', NULL, NULL, NULL),
  ('banner.brain', 'banner', 'Memoriad brain', 300, 23, 'rare', NULL, NULL, NULL),
  ('banner.podium', 'banner', 'Podium', 600, 24, 'epic', NULL, NULL, NULL),
  ('banner.circuit', 'banner', 'Circuit board', 650, 25, 'epic', NULL, NULL, NULL),
  ('banner.aurora', 'banner', 'Aurora', 1200, 26, 'legendary', NULL, NULL, NULL),
  ('banner.jrmcwc', 'banner', 'Jr.MCWC champion', 0, 27, 'legendary', 'badge:tourney_champion', 'Win a live duel tournament.', NULL),
  ('name_color.teal', 'name_color', 'Teal', 80, 20, 'common', NULL, NULL, NULL),
  ('name_color.red', 'name_color', 'Red', 80, 21, 'common', NULL, NULL, NULL),
  ('name_color.ocean', 'name_color', 'Ocean fade', 280, 22, 'rare', NULL, NULL, NULL),
  ('name_color.gold', 'name_color', 'Gold fade', 300, 23, 'rare', NULL, NULL, NULL),
  ('name_color.fire', 'name_color', 'Fire fade', 550, 24, 'epic', NULL, NULL, NULL),
  ('name_color.galaxy', 'name_color', 'Galaxy fade', 600, 25, 'epic', NULL, NULL, NULL),
  ('name_color.neon', 'name_color', 'Neon fade', 1200, 26, 'legendary', NULL, NULL, NULL),
  ('pet.hamster', 'pet', 'Hammy the hamster', 150, 1, 'common', NULL, NULL, NULL),
  ('pet.turtle', 'pet', 'Steady the turtle', 260, 2, 'rare', NULL, NULL, NULL),
  ('pet.cat', 'pet', 'Pi the cat', 300, 3, 'rare', NULL, NULL, NULL),
  ('pet.pup', 'pet', 'Calc the pup', 650, 4, 'epic', NULL, NULL, NULL),
  ('pet.penguin', 'pet', 'Pip the penguin', 700, 5, 'epic', NULL, NULL, NULL),
  ('pet.phoenix', 'pet', 'Nine the phoenix', 1500, 6, 'legendary', NULL, NULL, NULL),
  ('pet.beetle', 'pet', 'Boss beetle', 0, 7, 'epic', 'boss', 'Pass a boss round on your journey.', NULL),
  ('runner.bead', 'runner', 'Abacus bead', 90, 1, 'common', NULL, NULL, NULL),
  ('runner.plane', 'runner', 'Paper plane', 100, 2, 'common', NULL, NULL, NULL),
  ('runner.rocket', 'runner', 'Rocket', 280, 3, 'rare', NULL, NULL, NULL),
  ('runner.racecar', 'runner', 'Race car', 300, 4, 'rare', NULL, NULL, NULL),
  ('runner.comet', 'runner', 'Comet', 600, 5, 'epic', NULL, NULL, NULL),
  ('runner.lightning', 'runner', 'Lightning', 1200, 6, 'legendary', NULL, NULL, NULL),
  ('runner.flame', 'runner', 'Rush flame', 0, 7, 'epic', 'rush_pb', 'Beat your Rush personal best.', NULL),
  ('victory.confetti', 'victory', 'Confetti pop', 100, 1, 'common', NULL, NULL, NULL),
  ('victory.fireworks', 'victory', 'Fireworks', 300, 2, 'rare', NULL, NULL, NULL),
  ('victory.beads', 'victory', 'Bead shower', 320, 3, 'rare', NULL, NULL, NULL),
  ('victory.trophy', 'victory', 'Trophy lift', 650, 4, 'epic', NULL, NULL, NULL),
  ('victory.crown', 'victory', 'Crown drop', 1300, 5, 'legendary', NULL, NULL, NULL),
  ('victory.spotlight', 'victory', 'League spotlight', 0, 6, 'legendary', 'badge:league_win', 'Win your league.', NULL),
  ('entrance.spark', 'entrance', 'Sparkle in', 90, 1, 'common', NULL, NULL, NULL),
  ('entrance.whoosh', 'entrance', 'Whoosh', 260, 2, 'rare', NULL, NULL, NULL),
  ('entrance.portal', 'entrance', 'Portal', 600, 3, 'epic', NULL, NULL, NULL),
  ('entrance.thunder', 'entrance', 'Thunder', 1200, 4, 'legendary', NULL, NULL, NULL),
  ('emote_pack.cheer', 'emote_pack', 'Cheer pack', 100, 1, 'common', NULL, NULL, NULL),
  ('emote_pack.brainy', 'emote_pack', 'Brainy pack', 250, 2, 'rare', NULL, NULL, NULL),
  ('emote_pack.sporty', 'emote_pack', 'Sporty pack', 250, 3, 'rare', NULL, NULL, NULL),
  ('abacus_skin.wood', 'abacus_skin', 'Classic wood', 0, 0, 'common', NULL, NULL, NULL),
  ('abacus_skin.candy', 'abacus_skin', 'Candy', 120, 1, 'common', NULL, NULL, NULL),
  ('abacus_skin.neon', 'abacus_skin', 'Neon', 300, 2, 'rare', NULL, NULL, NULL),
  ('abacus_skin.crystal', 'abacus_skin', 'Crystal', 650, 3, 'epic', NULL, NULL, NULL),
  ('abacus_skin.gold', 'abacus_skin', 'Solid gold', 1300, 4, 'legendary', NULL, NULL, NULL),
  ('abacus_skin.galaxy', 'abacus_skin', 'Galaxy beads', 0, 5, 'epic', 'badge:pb_50', 'Beat your personal bests 50 times.', NULL),
  ('sound_pack.classic', 'sound_pack', 'Classic', 0, 0, 'common', NULL, NULL, NULL),
  ('sound_pack.chime', 'sound_pack', 'Chime', 100, 1, 'common', NULL, NULL, NULL),
  ('sound_pack.arcade', 'sound_pack', 'Arcade', 250, 2, 'rare', NULL, NULL, NULL),
  ('sound_pack.marimba', 'sound_pack', 'Marimba', 280, 3, 'rare', NULL, NULL, NULL),
  ('sound_pack.star', 'sound_pack', 'Star sparkle', 550, 4, 'epic', NULL, NULL, NULL)
ON CONFLICT (key) DO UPDATE
  SET name = EXCLUDED.name, cost = EXCLUDED.cost, sort_order = EXCLUDED.sort_order, rarity = EXCLUDED.rarity,
      unlock = EXCLUDED.unlock, how = EXCLUDED.how, season_theme = EXCLUDED.season_theme,
      active = true;  -- re-applying after the rollback brings the items back

-- Titles: three new rules beside 'badge' and 'division'.
ALTER TABLE public.title_catalogue DROP CONSTRAINT IF EXISTS title_catalogue_rule_check;
ALTER TABLE public.title_catalogue ADD CONSTRAINT title_catalogue_rule_check
  CHECK (rule IN ('badge', 'division', 'flash', 'rush_pb', 'boss'));

INSERT INTO public.title_catalogue (key, name, how, badge_key, rule, sort_order) VALUES
  ('bead_master', 'Bead Master', 'Finish 1,000 rounds.', 'rounds_1000', 'badge', 30),
  ('calc_ninja', 'Calculation Ninja', 'Beat your personal bests 50 times.', 'pb_50', 'badge', 31),
  ('never_gives_up', 'Never Gives Up', 'Reach a 100-day streak.', 'streak_100', 'badge', 32),
  ('flash_wizard', 'Flash Wizard', 'Score 90% or more in 50 Flash Anzan rounds.', NULL, 'flash', 33),
  ('duel_master', 'Duel Master', 'Win 10 live duels.', 'duel_win_10', 'badge', 34),
  ('last_standing', 'Last One Standing', 'Win a battle royale.', 'royale_win', 'badge', 35),
  ('tourney_champ', 'Tournament Champion', 'Win a live duel tournament.', 'tourney_champion', 'badge', 36),
  ('league_winner', 'League Winner', 'Win your league.', 'league_win', 'badge', 37),
  ('explorer', 'Explorer', 'Try every kind of practice.', 'explorer', 'badge', 38),
  ('marathon_mind', 'Marathon Mind', 'Have a big practice day.', 'big_day', 'badge', 39),
  ('daily_devotee', 'Daily Devotee', 'Finish 30 daily challenges.', 'challenge_30', 'badge', 40),
  ('rush_racer', 'Rush Racer', 'Beat your Rush personal best.', NULL, 'rush_pb', 41),
  ('boss_buster', 'Boss Buster', 'Pass a boss round on your journey.', NULL, 'boss', 42)
ON CONFLICT (key) DO UPDATE
  SET name = EXCLUDED.name, how = EXCLUDED.how, badge_key = EXCLUDED.badge_key,
      rule = EXCLUDED.rule, sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 2. Student data: worn extras, chest item drops, the feature switch
-- ---------------------------------------------------------------------------
ALTER TABLE public.student_style ADD COLUMN IF NOT EXISTS extras jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.chest_claims ADD COLUMN IF NOT EXISTS item_key text REFERENCES public.avatar_items(key) ON DELETE SET NULL;

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order)
VALUES ('store_extras', 'Store extras', 'Rewards',
        'Pets, duel runners, victory and entrance effects, emote packs, abacus skins and sound packs in the Store.',
        'everyone', 22)
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
  description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 3. Ownership, prices and Featured
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.store_extra_slots()
 RETURNS text[] LANGUAGE sql IMMUTABLE
AS $function$ SELECT ARRAY['pet', 'runner', 'victory', 'entrance', 'emote_pack', 'abacus_skin', 'sound_pack'] $function$;

-- Has the student met an earned item's (or title's) unlock rule?
CREATE OR REPLACE FUNCTION public.avatar_unlock_met(p_student uuid, p_rule text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_rule IS NULL THEN RETURN false; END IF;
  IF p_rule LIKE 'badge:%' THEN
    RETURN EXISTS (SELECT 1 FROM public.student_badges b WHERE b.student_id = p_student AND b.badge_key = substr(p_rule, 7));
  ELSIF p_rule = 'boss' THEN
    RETURN EXISTS (SELECT 1 FROM public.journey_sessions j WHERE j.student_id = p_student AND j.kind = 'boss' AND j.passed);
  ELSIF p_rule = 'rush_pb' THEN
    RETURN EXISTS (SELECT 1 FROM public.student_xp_events e WHERE e.student_id = p_student
                     AND e.activity_key LIKE 'act:rush:%' AND e.is_personal_best AND NOT e.first_best);
  ELSIF p_rule = 'podium' THEN
    RETURN EXISTS (SELECT 1 FROM public.season_podiums s WHERE s.student_id = p_student);
  END IF;
  RETURN false;
END;
$function$;

-- Free starter items, bought items and earned items whose rule is met.
CREATE OR REPLACE FUNCTION public.avatar_item_owned(p_student uuid, p_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.avatar_items i WHERE i.key = p_key AND i.active AND i.cost = 0 AND i.unlock IS NULL)
      OR EXISTS (SELECT 1 FROM public.student_avatar_items s WHERE s.student_id = p_student AND s.item_key = p_key)
      OR EXISTS (SELECT 1 FROM public.avatar_items i WHERE i.key = p_key AND i.active AND i.unlock IS NOT NULL
                    AND public.avatar_unlock_met(p_student, i.unlock));
$function$;

-- Theme of the themed season running today (India time), or NULL.
CREATE OR REPLACE FUNCTION public.store_season_theme()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT b.theme FROM public.season_bounds(public.ist_today()) b LIMIT 1;
$function$;

-- The week's Featured shelf: 5 buyable items, the same for everyone, new each Monday.
CREATE OR REPLACE FUNCTION public.store_featured(p_week date DEFAULT NULL)
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT i.key FROM public.avatar_items i
   WHERE i.active AND i.cost > 0 AND i.unlock IS NULL AND i.season_theme IS NULL
     AND (i.slot <> ALL (public.store_extra_slots()) OR public.feature_allowed('store_extras'))
   ORDER BY md5(COALESCE(p_week, public.ist_week_start(public.ist_today()))::text || ':' || i.key)
   LIMIT 5;
$function$;

-- Price today: Featured items are 20% off (rounded to 5 coins).
CREATE OR REPLACE FUNCTION public.store_price(p_key text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN i.key IN (SELECT public.store_featured(NULL)) THEN (round(i.cost * 0.8 / 5) * 5)::integer ELSE i.cost END
    FROM public.avatar_items i WHERE i.key = p_key;
$function$;

-- Buying an item you already own costs nothing and changes nothing.
CREATE OR REPLACE FUNCTION public.avatar_buy(p_item text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  i public.avatar_items%ROWTYPE;
  v_bal bigint;
  v_price integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  PERFORM public.coin_lock_student(v_me);
  SELECT * INTO i FROM public.avatar_items WHERE key = p_item;
  IF NOT FOUND OR NOT i.active THEN RAISE EXCEPTION 'This item is not in the shop.'; END IF;
  IF i.slot = ANY (public.store_extra_slots()) AND NOT public.feature_allowed('store_extras') THEN
    RAISE EXCEPTION 'This feature is switched off for now.' USING ERRCODE = 'P0001', HINT = 'feature_off:store_extras';
  END IF;
  IF public.avatar_item_owned(v_me, i.key) THEN
    SELECT balance INTO v_bal FROM public.coin_balance(v_me);
    RETURN jsonb_build_object('item', i.key, 'owned', true, 'already', true, 'balance', v_bal);
  END IF;
  IF i.unlock IS NOT NULL THEN
    RAISE EXCEPTION 'You earn this one, you cannot buy it. %', COALESCE(i.how, '') USING ERRCODE = 'P0001';
  END IF;
  IF i.season_theme IS NOT NULL AND i.season_theme IS DISTINCT FROM public.store_season_theme() THEN
    RAISE EXCEPTION 'This comes back in the next % season.', initcap(i.season_theme) USING ERRCODE = 'P0001';
  END IF;
  v_price := public.store_price(i.key);
  SELECT balance INTO v_bal FROM public.coin_balance(v_me);
  IF v_bal < v_price THEN
    RAISE EXCEPTION 'You need % more coins for this.', v_price - v_bal USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref)
  VALUES (v_me, -v_price, 'buy', 'buy:' || i.key);
  INSERT INTO public.student_avatar_items (student_id, item_key) VALUES (v_me, i.key);
  RETURN jsonb_build_object('item', i.key, 'owned', true, 'already', false, 'price', v_price, 'balance', v_bal - v_price);
END;
$function$;

CREATE OR REPLACE FUNCTION public.titles_unlocked(p_student uuid)
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT t.key FROM public.title_catalogue t
   WHERE (t.rule = 'badge' AND EXISTS (SELECT 1 FROM public.student_badges b
                                        WHERE b.student_id = p_student AND b.badge_key = t.badge_key))
      OR (t.rule = 'division' AND (
            SELECT count(*) FROM public.student_xp_events e
             WHERE e.student_id = p_student AND e.total >= 10 AND e.correct * 10 >= e.total * 9
               AND (e.activity_key ILIKE '%div%' OR e.label ILIKE '%divi%')) >= 25)
      OR (t.rule = 'flash' AND (
            SELECT count(*) FROM public.student_xp_events e
             WHERE e.student_id = p_student AND e.activity_key LIKE 'flash:%'
               AND e.total >= 5 AND e.correct * 10 >= e.total * 9) >= 50)
      OR (t.rule IN ('rush_pb', 'boss') AND public.avatar_unlock_met(p_student, t.rule));
$function$;

-- ---------------------------------------------------------------------------
-- 4. Wearing extras
-- ---------------------------------------------------------------------------
-- p_value NULL (or 'none') takes the slot off. Emote packs need no equipping.
CREATE OR REPLACE FUNCTION public.store_equip(p_slot text, p_value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_extras jsonb;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_slot IS NULL OR p_slot NOT IN ('pet', 'runner', 'victory', 'entrance', 'abacus_skin', 'sound_pack') THEN
    RAISE EXCEPTION 'Unknown shelf.';
  END IF;
  IF NOT public.feature_allowed('store_extras') THEN
    RAISE EXCEPTION 'This feature is switched off for now.' USING ERRCODE = 'P0001', HINT = 'feature_off:store_extras';
  END IF;
  PERFORM public.coin_lock_student(v_me);
  IF p_value IS NOT NULL AND p_value <> 'none' THEN
    IF p_value !~ '^[a-z0-9_]{1,24}$' OR NOT public.avatar_item_owned(v_me, p_slot || '.' || p_value) THEN
      RAISE EXCEPTION 'That is not yours yet.';
    END IF;
  END IF;
  INSERT INTO public.student_style AS s (student_id, extras, updated_at)
  VALUES (v_me, CASE WHEN p_value IS NULL OR p_value = 'none' THEN '{}'::jsonb ELSE jsonb_build_object(p_slot, p_value) END, now())
  ON CONFLICT (student_id) DO UPDATE
    SET extras = CASE WHEN p_value IS NULL OR p_value = 'none' THEN s.extras - p_slot
                      ELSE s.extras || jsonb_build_object(p_slot, p_value) END,
        updated_at = now()
  RETURNING s.extras INTO v_extras;
  RETURN v_extras;
END;
$function$;

-- What the signed-in student wears outside the store (duels, abacus, practice sounds).
-- Worn items that are no longer owned (an item switched off) are left out.
CREATE OR REPLACE FUNCTION public.my_store_extras()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_raw jsonb;
  v_out jsonb := '{}'::jsonb;
  k text;
  v text;
BEGIN
  IF v_me IS NULL OR NOT public.feature_allowed('store_extras') THEN
    RETURN jsonb_build_object('enabled', false, 'extras', '{}'::jsonb, 'emote_packs', '[]'::jsonb);
  END IF;
  SELECT extras INTO v_raw FROM public.student_style WHERE student_id = v_me;
  FOR k, v IN SELECT * FROM jsonb_each_text(COALESCE(v_raw, '{}'::jsonb)) LOOP
    IF public.avatar_item_owned(v_me, k || '.' || v) THEN v_out := v_out || jsonb_build_object(k, v); END IF;
  END LOOP;
  RETURN jsonb_build_object('enabled', true, 'extras', v_out,
    'emote_packs', COALESCE((SELECT jsonb_agg(split_part(i.key, '.', 2) ORDER BY i.sort_order)
                               FROM public.avatar_items i
                              WHERE i.slot = 'emote_pack' AND i.active AND public.avatar_item_owned(v_me, i.key)), '[]'::jsonb));
END;
$function$;

-- Which pack a pack emote belongs to (NULL for the 6 base emotes or unknown keys).
-- Keep in step with EMOTE_PACKS in shared/storeArt.js.
CREATE OR REPLACE FUNCTION public.live_duel_emote_pack(p_emote text)
 RETURNS text LANGUAGE sql IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_emote IN ('star', 'rocket', 'hundred') THEN 'cheer'
    WHEN p_emote IN ('brain', 'abacus', 'zap') THEN 'brainy'
    WHEN p_emote IN ('trophy', 'target', 'strong') THEN 'sporty'
  END;
$function$;

-- A preset emote, at most one every 3 seconds per player. Same as migration 31, plus
-- the emotes from packs the sender owns.
CREATE OR REPLACE FUNCTION public.live_duel_emote(p_duel uuid, p_emote text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  d public.live_duels%ROWTYPE;
  v_side text;
  v_last timestamptz;
  v_pack text;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_emote IS NULL OR p_emote NOT IN ('thumbs', 'wow', 'fire', 'clap', 'phew', 'gg') THEN
    v_pack := public.live_duel_emote_pack(p_emote);
    IF v_pack IS NULL OR NOT public.feature_allowed('store_extras')
       OR NOT public.avatar_item_owned(v_me, 'emote_pack.' || v_pack) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BAD_EMOTE');
    END IF;
  END IF;
  SELECT * INTO d FROM public.live_duels WHERE id = p_duel FOR UPDATE;
  v_side := CASE WHEN d.a_id = v_me THEN 'a' WHEN d.b_id = v_me THEN 'b' END;
  IF v_side IS NULL OR d.b_id IS NULL OR d.status NOT IN ('live', 'done') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_ALLOWED');
  END IF;
  v_last := CASE v_side WHEN 'a' THEN d.a_last_emote_at ELSE d.b_last_emote_at END;
  IF v_last IS NOT NULL AND now() < v_last + interval '3 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SLOW_DOWN');
  END IF;
  IF v_side = 'a' THEN
    UPDATE public.live_duels SET a_last_emote_at = now() WHERE id = d.id;
  ELSE
    UPDATE public.live_duels SET b_last_emote_at = now() WHERE id = d.id;
  END IF;
  PERFORM public.live_duel_send('duel:' || d.id, 'emote', jsonb_build_object('side', v_side, 'emote', p_emote));
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Chests: same as migration 44, plus a chance of a store item
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chest_odds()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT jsonb_build_object(
    'daily',   jsonb_build_object('coins_min', 15, 'coins_max', 25, 'card_chance', 20, 'item_chance', 0,
                 'rarity', jsonb_build_object('common', 75, 'rare', 20, 'epic', 5, 'legendary', 0)),
    'weekly',  jsonb_build_object('coins_min', 60, 'coins_max', 80, 'card_chance', 100, 'item_chance', 15,
                 'rarity', jsonb_build_object('common', 55, 'rare', 30, 'epic', 12, 'legendary', 3)),
    'levelup', jsonb_build_object('coins_per_tier', 40, 'card_chance', 100, 'item_chance', 25,
                 'rarity', jsonb_build_object('common', 40, 'rare', 35, 'epic', 20, 'legendary', 5)),
    'duplicate_coins', jsonb_build_object('common', 5, 'rare', 15, 'epic', 40, 'legendary', 100));
$function$;

CREATE OR REPLACE FUNCTION public.chest_claim_json(c public.chest_claims, p_already boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'kind', c.kind, 'period', c.period, 'coins', c.coins, 'already', p_already,
    'duplicate', c.duplicate, 'duplicate_coins', c.duplicate_coins,
    'card', (SELECT jsonb_build_object('key', k.key, 'number', k.number, 'name', k.name, 'rarity', k.rarity,
                                        'subtitle', k.subtitle, 'fact', k.fact)
               FROM public.collectible_cards k WHERE k.key = c.card_key),
    'item', (SELECT jsonb_build_object('key', i.key, 'slot', i.slot, 'name', i.name, 'rarity', i.rarity)
               FROM public.avatar_items i WHERE i.key = c.item_key),
    'balance', (SELECT balance FROM public.coin_balance(c.student_id)));
$function$;

-- Opens a chest. Repeating the call (double tap, two phones, a retry) returns the
-- same contents and grants nothing more. Pass the period you were shown to make a
-- level-up retry safe too.
CREATE OR REPLACE FUNCTION public.chest_claim(p_kind text, p_period text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_status jsonb;
  v_period text;
  v_odds jsonb := public.chest_odds();
  v_cfg jsonb;
  v_coins integer;
  v_rarity text;
  v_card text;
  v_item text;
  v_dup boolean := false;
  v_dup_coins integer := 0;
  c public.chest_claims%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_kind NOT IN ('daily', 'weekly', 'levelup') THEN RAISE EXCEPTION 'Unknown chest.'; END IF;
  PERFORM public.coin_lock_student(v_me);

  IF p_period IS NOT NULL THEN
    SELECT * INTO c FROM public.chest_claims WHERE student_id = v_me AND kind = p_kind AND period = p_period;
    IF FOUND THEN RETURN public.chest_claim_json(c, true); END IF;
  END IF;

  v_status := public.chest_status(v_me)->p_kind;
  v_period := v_status->>'period';
  IF v_period IS NULL THEN RAISE EXCEPTION 'Reach a new tier this season to open this chest.'; END IF;
  IF p_period IS NOT NULL AND p_period <> v_period THEN RAISE EXCEPTION 'This chest has changed. Refresh the page.'; END IF;
  SELECT * INTO c FROM public.chest_claims WHERE student_id = v_me AND kind = p_kind AND period = v_period;
  IF FOUND THEN RETURN public.chest_claim_json(c, true); END IF;
  IF NOT (v_status->>'ready')::boolean THEN
    RAISE EXCEPTION '%', CASE p_kind
      WHEN 'daily' THEN 'Finish a practice round today to open this chest.'
      WHEN 'weekly' THEN 'Finish all 3 weekly quests to open this chest.'
      ELSE 'Reach a new tier this season to open this chest.' END;
  END IF;

  v_cfg := v_odds->p_kind;
  IF p_kind = 'levelup' THEN
    v_coins := (v_cfg->>'coins_per_tier')::integer * (v_status->>'next_tier_rank')::integer;
  ELSE
    v_coins := (v_cfg->>'coins_min')::integer
             + floor(random() * ((v_cfg->>'coins_max')::integer - (v_cfg->>'coins_min')::integer + 1))::integer;
  END IF;
  IF random() * 100 < (v_cfg->>'card_chance')::numeric THEN
    v_rarity := public.chest_roll_rarity(v_cfg->'rarity');
    SELECT key INTO v_card FROM public.collectible_cards WHERE rarity = v_rarity ORDER BY random() LIMIT 1;
  END IF;
  IF v_card IS NOT NULL THEN
    v_dup := EXISTS (SELECT 1 FROM public.student_cards WHERE student_id = v_me AND card_key = v_card);
    IF v_dup THEN v_dup_coins := (v_odds->'duplicate_coins'->>v_rarity)::integer; END IF;
    INSERT INTO public.student_cards (student_id, card_key) VALUES (v_me, v_card)
    ON CONFLICT (student_id, card_key) DO UPDATE SET copies = public.student_cards.copies + 1;
  END IF;

  -- A store item the student does not own yet (buyable items only: never earned or season items).
  IF random() * 100 < COALESCE((v_cfg->>'item_chance')::numeric, 0) THEN
    v_rarity := public.chest_roll_rarity(v_cfg->'rarity');
    SELECT i.key INTO v_item FROM public.avatar_items i
     WHERE i.active AND i.cost > 0 AND i.unlock IS NULL AND i.season_theme IS NULL AND i.rarity = v_rarity
       AND (i.slot <> ALL (public.store_extra_slots()) OR public.feature_allowed('store_extras'))
       AND NOT EXISTS (SELECT 1 FROM public.student_avatar_items s WHERE s.student_id = v_me AND s.item_key = i.key)
     ORDER BY random() LIMIT 1;
    IF v_item IS NOT NULL THEN
      INSERT INTO public.student_avatar_items (student_id, item_key) VALUES (v_me, v_item) ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.chest_claims (student_id, kind, period, coins, card_key, duplicate, duplicate_coins, item_key)
  VALUES (v_me, p_kind, v_period, v_coins, v_card, v_dup, v_dup_coins, v_item)
  RETURNING * INTO c;
  INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref)
  VALUES (v_me, v_coins + v_dup_coins, 'chest', 'chest:' || p_kind || ':' || v_period);
  RETURN public.chest_claim_json(c, false);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Everything the store and profile pages need in one call
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.avatar_store_state(p_student uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_target uuid := COALESCE(p_student, auth.uid());
  b record;
  st public.student_style%ROWTYPE;
  v_has_photo boolean;
  v_extras_on boolean := public.feature_allowed('store_extras');
  v_featured text[];
  v_theme text := public.store_season_theme();
  v_week date := public.ist_week_start(public.ist_today());
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT public.xp_can_view(v_target) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.coin_balance(v_target);
  SELECT * INTO st FROM public.student_style WHERE student_id = v_target;
  SELECT avatar_path IS NOT NULL INTO v_has_photo FROM public.profiles WHERE id = v_target;
  SELECT COALESCE(array_agg(f), ARRAY[]::text[]) INTO v_featured FROM public.store_featured(v_week) f;
  RETURN jsonb_build_object(
    'is_self', v_target = v_me,
    'coins', jsonb_build_object('balance', b.balance, 'practice', b.practice, 'ledger', b.ledger, 'since', public.coin_start_date()),
    'has_photo', COALESCE(v_has_photo, false),
    'style', jsonb_build_object(
      'mode', COALESCE(st.avatar_mode, CASE WHEN st.look_token IS NOT NULL THEN 'avatar' ELSE 'photo' END),
      'look', st.look, 'token', st.look_token,
      'name_color', COALESCE(st.name_color, 'default'), 'banner', COALESCE(st.banner, 'plain'),
      'title', st.title_key, 'showcase', to_jsonb(COALESCE(st.showcase, ARRAY[]::text[])),
      'extras', CASE WHEN v_extras_on THEN COALESCE(st.extras, '{}'::jsonb) ELSE '{}'::jsonb END),
    'extras_enabled', v_extras_on,
    'season_theme', v_theme,
    'featured', jsonb_build_object('week', v_week, 'keys', to_jsonb(v_featured), 'discount_percent', 20),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('key', i.key, 'slot', i.slot, 'name', i.name, 'cost', i.cost,
                         'price', CASE WHEN i.key = ANY (v_featured) THEN (round(i.cost * 0.8 / 5) * 5)::integer ELSE i.cost END,
                         'rarity', i.rarity, 'unlock', i.unlock, 'how', i.how, 'season', i.season_theme,
                         'featured', i.key = ANY (v_featured),
                         'owned', (i.cost = 0 AND i.unlock IS NULL) OR o.item_key IS NOT NULL
                                  OR (i.unlock IS NOT NULL AND public.avatar_unlock_met(v_target, i.unlock)))
                         ORDER BY i.slot, i.sort_order, i.key)
                         FROM public.avatar_items i
                         LEFT JOIN public.student_avatar_items o ON o.student_id = v_target AND o.item_key = i.key
                        WHERE i.active AND (v_extras_on OR i.slot <> ALL (public.store_extra_slots()))), '[]'::jsonb),
    'titles', COALESCE((SELECT jsonb_agg(jsonb_build_object('key', t.key, 'name', t.name, 'how', t.how,
                          'earned', t.key IN (SELECT public.titles_unlocked(v_target))) ORDER BY t.sort_order)
                          FROM public.title_catalogue t), '[]'::jsonb),
    'badges', COALESCE((SELECT jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'icon', c.icon) ORDER BY c.sort_order)
                          FROM public.student_badges sb JOIN public.badge_catalogue c ON c.key = sb.badge_key
                         WHERE sb.student_id = v_target), '[]'::jsonb),
    'cards', COALESCE((SELECT jsonb_agg(jsonb_build_object('key', k.key, 'number', k.number, 'name', k.name, 'rarity', k.rarity,
                         'subtitle', k.subtitle, 'fact', CASE WHEN sc.card_key IS NOT NULL THEN k.fact END,
                         'copies', COALESCE(sc.copies, 0)) ORDER BY k.number)
                         FROM public.collectible_cards k
                         LEFT JOIN public.student_cards sc ON sc.student_id = v_target AND sc.card_key = k.key), '[]'::jsonb),
    'chests', public.chest_status(v_target),
    'odds', public.chest_odds(),
    'recent', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', r.kind, 'period', r.period, 'coins', r.coins + r.duplicate_coins,
                          'card', r.card_key, 'item', r.item_key, 'at', r.created_at) ORDER BY r.created_at DESC)
                          FROM (SELECT * FROM public.chest_claims WHERE student_id = v_target ORDER BY created_at DESC LIMIT 10) r), '[]'::jsonb)
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. Grants: helpers stay private; the client gets the RPCs only.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.store_extra_slots() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.avatar_unlock_met(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.avatar_item_owned(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.store_season_theme() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.store_featured(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.store_price(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.titles_unlocked(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.live_duel_emote_pack(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chest_claim_json(public.chest_claims, boolean) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.avatar_buy(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.store_equip(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_store_extras() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.live_duel_emote(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chest_claim(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.avatar_store_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_buy(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.store_equip(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_store_extras() TO authenticated;
GRANT EXECUTE ON FUNCTION public.live_duel_emote(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chest_claim(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.avatar_store_state(uuid) TO authenticated;
