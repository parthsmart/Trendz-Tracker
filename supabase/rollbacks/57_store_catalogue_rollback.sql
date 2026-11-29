-- Rollback for migration 57 (store catalogue). Puts the migration 44 store functions and
-- the migration 31 live_duel_emote() back, and switches the 100 new items off (active =
-- false), so they leave the shop and stop counting as owned. Nothing is deleted: bought
-- items, coins, chest claims, the new columns and student_style.extras are all kept, so
-- re-applying 57 restores everything. The widened slot and title-rule CHECKs stay (they
-- only allow more values). New titles stay in the catalogue but cannot be earned.

UPDATE public.avatar_items SET active = false WHERE key IN (
  'hair.sidepart',
  'hair.wavy',
  'hair.pigtails',
  'hair.mohawk',
  'hair_color.red',
  'hair_color.gold',
  'headwear.headband',
  'headwear.beanie',
  'headwear.propeller',
  'headwear.astronaut',
  'headwear.beadcrown',
  'headwear.laurel',
  'outfit.sweater',
  'outfit.beadhoodie',
  'outfit.ninja',
  'outfit.champion',
  'outfit.spacesuit',
  'outfit.wizardrobe',
  'accessory.stickers',
  'accessory.bowtie',
  'accessory.pipin',
  'accessory.roundspecs',
  'accessory.calclanyard',
  'accessory.medal',
  'accessory.lightning',
  'accessory.visor',
  'accessory.trophy',
  'background.flashcards',
  'background.chalkboard',
  'background.podium',
  'background.beadrain',
  'background.brainwaves',
  'background.goldhall',
  'background.season_space',
  'background.season_ocean',
  'background.season_jungle',
  'background.season_arctic',
  'background.season_desert',
  'background.season_volcano',
  'frame.chalk',
  'frame.neon',
  'frame.bolt',
  'frame.galaxy',
  'frame.diamond',
  'frame.flame',
  'frame.blueflame',
  'frame.podium',
  'banner.confetti',
  'banner.chalkboard',
  'banner.flames',
  'banner.brain',
  'banner.podium',
  'banner.circuit',
  'banner.aurora',
  'banner.jrmcwc',
  'name_color.teal',
  'name_color.red',
  'name_color.ocean',
  'name_color.gold',
  'name_color.fire',
  'name_color.galaxy',
  'name_color.neon',
  'pet.hamster',
  'pet.turtle',
  'pet.cat',
  'pet.pup',
  'pet.penguin',
  'pet.phoenix',
  'pet.beetle',
  'runner.bead',
  'runner.plane',
  'runner.rocket',
  'runner.racecar',
  'runner.comet',
  'runner.lightning',
  'runner.flame',
  'victory.confetti',
  'victory.fireworks',
  'victory.beads',
  'victory.trophy',
  'victory.crown',
  'victory.spotlight',
  'entrance.spark',
  'entrance.whoosh',
  'entrance.portal',
  'entrance.thunder',
  'emote_pack.cheer',
  'emote_pack.brainy',
  'emote_pack.sporty',
  'abacus_skin.wood',
  'abacus_skin.candy',
  'abacus_skin.neon',
  'abacus_skin.crystal',
  'abacus_skin.gold',
  'abacus_skin.galaxy',
  'sound_pack.classic',
  'sound_pack.chime',
  'sound_pack.arcade',
  'sound_pack.marimba',
  'sound_pack.star'
);

CREATE OR REPLACE FUNCTION public.avatar_item_owned(p_student uuid, p_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.avatar_items i WHERE i.key = p_key AND i.active AND i.cost = 0)
      OR EXISTS (SELECT 1 FROM public.student_avatar_items s WHERE s.student_id = p_student AND s.item_key = p_key);
$function$;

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
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  PERFORM public.coin_lock_student(v_me);
  SELECT * INTO i FROM public.avatar_items WHERE key = p_item;
  IF NOT FOUND OR NOT i.active THEN RAISE EXCEPTION 'This item is not in the shop.'; END IF;
  IF public.avatar_item_owned(v_me, i.key) THEN
    SELECT balance INTO v_bal FROM public.coin_balance(v_me);
    RETURN jsonb_build_object('item', i.key, 'owned', true, 'already', true, 'balance', v_bal);
  END IF;
  SELECT balance INTO v_bal FROM public.coin_balance(v_me);
  IF v_bal < i.cost THEN
    RAISE EXCEPTION 'You need % more coins for this.', i.cost - v_bal USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref)
  VALUES (v_me, -i.cost, 'buy', 'buy:' || i.key);
  INSERT INTO public.student_avatar_items (student_id, item_key) VALUES (v_me, i.key);
  RETURN jsonb_build_object('item', i.key, 'owned', true, 'already', false, 'balance', v_bal - i.cost);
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
               AND (e.activity_key ILIKE '%div%' OR e.label ILIKE '%divi%')) >= 25);
$function$;

CREATE OR REPLACE FUNCTION public.chest_odds()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT jsonb_build_object(
    'daily',   jsonb_build_object('coins_min', 15, 'coins_max', 25, 'card_chance', 20,
                 'rarity', jsonb_build_object('common', 75, 'rare', 20, 'epic', 5, 'legendary', 0)),
    'weekly',  jsonb_build_object('coins_min', 60, 'coins_max', 80, 'card_chance', 100,
                 'rarity', jsonb_build_object('common', 55, 'rare', 30, 'epic', 12, 'legendary', 3)),
    'levelup', jsonb_build_object('coins_per_tier', 40, 'card_chance', 100,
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
    'balance', (SELECT balance FROM public.coin_balance(c.student_id)));
$function$;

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

  INSERT INTO public.chest_claims (student_id, kind, period, coins, card_key, duplicate, duplicate_coins)
  VALUES (v_me, p_kind, v_period, v_coins, v_card, v_dup, v_dup_coins)
  RETURNING * INTO c;
  INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref)
  VALUES (v_me, v_coins + v_dup_coins, 'chest', 'chest:' || p_kind || ':' || v_period);
  RETURN public.chest_claim_json(c, false);
END;
$function$;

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
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT public.xp_can_view(v_target) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.coin_balance(v_target);
  SELECT * INTO st FROM public.student_style WHERE student_id = v_target;
  SELECT avatar_path IS NOT NULL INTO v_has_photo FROM public.profiles WHERE id = v_target;
  RETURN jsonb_build_object(
    'is_self', v_target = v_me,
    'coins', jsonb_build_object('balance', b.balance, 'practice', b.practice, 'ledger', b.ledger, 'since', public.coin_start_date()),
    'has_photo', COALESCE(v_has_photo, false),
    'style', jsonb_build_object(
      'mode', COALESCE(st.avatar_mode, CASE WHEN st.look_token IS NOT NULL THEN 'avatar' ELSE 'photo' END),
      'look', st.look, 'token', st.look_token,
      'name_color', COALESCE(st.name_color, 'default'), 'banner', COALESCE(st.banner, 'plain'),
      'title', st.title_key, 'showcase', to_jsonb(COALESCE(st.showcase, ARRAY[]::text[]))),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('key', i.key, 'slot', i.slot, 'name', i.name, 'cost', i.cost,
                         'owned', i.cost = 0 OR o.item_key IS NOT NULL) ORDER BY i.slot, i.sort_order, i.key)
                         FROM public.avatar_items i
                         LEFT JOIN public.student_avatar_items o ON o.student_id = v_target AND o.item_key = i.key
                        WHERE i.active), '[]'::jsonb),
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
                          'card', r.card_key, 'at', r.created_at) ORDER BY r.created_at DESC)
                          FROM (SELECT * FROM public.chest_claims WHERE student_id = v_target ORDER BY created_at DESC LIMIT 10) r), '[]'::jsonb)
  );
END;
$function$;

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
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_emote NOT IN ('thumbs', 'wow', 'fire', 'clap', 'phew', 'gg') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_EMOTE');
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


DROP FUNCTION IF EXISTS public.store_equip(text, text);
DROP FUNCTION IF EXISTS public.my_store_extras();
DROP FUNCTION IF EXISTS public.store_price(text);
DROP FUNCTION IF EXISTS public.store_featured(date);
DROP FUNCTION IF EXISTS public.store_season_theme();
DROP FUNCTION IF EXISTS public.live_duel_emote_pack(text);
DROP FUNCTION IF EXISTS public.avatar_unlock_met(uuid, text);
DROP FUNCTION IF EXISTS public.store_extra_slots();

REVOKE ALL ON FUNCTION public.avatar_item_owned(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.titles_unlocked(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chest_claim_json(public.chest_claims, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.avatar_buy(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chest_claim(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.avatar_store_state(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.live_duel_emote(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_buy(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chest_claim(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.avatar_store_state(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.live_duel_emote(uuid, text) TO authenticated;
