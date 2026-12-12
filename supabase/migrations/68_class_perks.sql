-- 68_class_perks.sql
-- Real classroom perks in the reward shop, paid in coins (top-10 idea 2).
--
--   * reward_items / reward_redemptions get currency ('xp' | 'coins'). Old rows stay XP;
--     new items default to coins. Coins are spent through student_coin_ledger
--     (reason 'reward', ref 'reward:<id>') so the existing ledger guard refuses an
--     overdraft; a cancelled or rejected coin request is refunded (reason 'refund').
--   * Centre heads and vice heads now run the shop for their own centre: add perks
--     (stamped with their centre), see and decide their students' requests. Assigned
--     teachers may mark a request given or rejected (they hand perks out in class).
--     Owners and directors see everything.
--   * Seven ready-made perks for every centre, behind the `class_perks` switch
--     (Only me first). XP items, if any, keep working as before.
--   * reward_balance (XP) now only counts XP requests.
-- Safe to run twice.

-- 1. Columns ----------------------------------------------------------------------------
ALTER TABLE public.reward_items ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'xp';
ALTER TABLE public.reward_items ALTER COLUMN currency SET DEFAULT 'coins';
ALTER TABLE public.reward_items DROP CONSTRAINT IF EXISTS reward_items_currency_check;
ALTER TABLE public.reward_items ADD CONSTRAINT reward_items_currency_check CHECK (currency IN ('xp', 'coins'));

ALTER TABLE public.reward_redemptions ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'xp';
ALTER TABLE public.reward_redemptions DROP CONSTRAINT IF EXISTS reward_redemptions_currency_check;
ALTER TABLE public.reward_redemptions ADD CONSTRAINT reward_redemptions_currency_check CHECK (currency IN ('xp', 'coins'));

ALTER TABLE public.student_coin_ledger DROP CONSTRAINT IF EXISTS student_coin_ledger_reason_check;
ALTER TABLE public.student_coin_ledger ADD CONSTRAINT student_coin_ledger_reason_check
  CHECK (reason IN ('chest', 'buy', 'duplicate', 'adjust', 'reward', 'refund'));

-- 2. Switch (state only set on first insert) ----------------------------------------------
INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('class_perks', 'Class perks for coins', 'Rewards',
   'Students spend coins on classroom perks (pick the music, front-row seat, teacher helper) and collect them in class. Heads add and hand out perks for their centre.', 'owner_only', 31)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;

-- 3. Ready-made perks (every centre; added once, by name) --------------------------------
INSERT INTO public.reward_items (name, icon, description, cost, stock, active, currency, centre_id)
SELECT v.name, v.icon, v.description, v.cost, NULL, true, 'coins', NULL
  FROM (VALUES
    ('Pick the music for practice', '🎵', 'Choose the song while the class practises.', 40),
    ('Choose the warm-up game', '🎲', 'You pick the first game of the next class.', 60),
    ('Ring the bell to start class', '🔔', 'Start the next class with the bell.', 60),
    ('Solve a sum on the board', '⭐', 'Show the class how you solve a sum.', 80),
    ('Front-row seat for a week', '🪑', 'Sit in the front row for one week.', 100),
    ('Teacher''s helper for a day', '🧑‍🏫', 'Hand out sheets and help your teacher for one class.', 120),
    ('Certificate of effort', '📜', 'A certificate signed by your teacher.', 200)
  ) AS v(name, icon, description, cost)
 WHERE NOT EXISTS (SELECT 1 FROM public.reward_items i WHERE i.name = v.name AND i.centre_id IS NULL);

-- 4. Who runs the shop -------------------------------------------------------------------
-- NULL = every centre (owner, director, legacy admin); a centre = head or vice head there.
CREATE OR REPLACE FUNCTION public.reward_staff_centre()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_centre uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in again.' USING ERRCODE = '42501'; END IF;
  IF public.is_network_admin() OR public.is_admin() THEN RETURN NULL; END IF;
  IF public.my_role() IN ('centre_head', 'vice_centre_head') THEN
    v_centre := public.my_centre();
    IF v_centre IS NOT NULL AND public.is_centre_admin(v_centre) THEN RETURN v_centre; END IF;
  END IF;
  RAISE EXCEPTION 'Only the owner, a director or a centre head can run the reward shop.' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.reward_staff_centre() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reward_staff_centre() TO authenticated, service_role;

-- May the caller decide this student's request? Shop staff for the centre, or an assigned teacher.
CREATE OR REPLACE FUNCTION public.reward_can_decide(p_student uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  IF public.is_network_admin() OR public.is_admin() THEN RETURN true; END IF;
  IF public.my_role() IN ('centre_head', 'vice_centre_head')
     AND public.my_centre() IS NOT NULL
     AND public.profile_centre(p_student) = public.my_centre()
     AND public.is_centre_admin(public.my_centre()) THEN
    RETURN true;
  END IF;
  RETURN public.is_teacher_assigned_to_student(auth.uid(), p_student);
END;
$$;
REVOKE ALL ON FUNCTION public.reward_can_decide(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reward_can_decide(uuid) TO service_role;

-- 5. XP balance counts XP requests only -------------------------------------------------
CREATE OR REPLACE FUNCTION public.reward_balance(p_student uuid)
 RETURNS TABLE(earned bigint, spent bigint, balance bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT e.v + c.v, s.v, e.v + c.v - s.v
    FROM (SELECT COALESCE(sum(xp), 0)::bigint AS v FROM public.student_xp_events
           WHERE student_id = p_student AND day >= date '2026-11-01') e,
         (SELECT COALESCE(sum(amount), 0)::bigint AS v FROM public.reward_credits
           WHERE student_id = p_student) c,
         (SELECT COALESCE(sum(cost), 0)::bigint AS v FROM public.reward_redemptions
           WHERE student_id = p_student AND status IN ('requested', 'given') AND currency = 'xp') s;
$function$;

-- 6. Student side ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reward_shop(p_student uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_target uuid := COALESCE(p_student, auth.uid());
  v_perks boolean := public.feature_allowed('class_perks');
  b record;
  c record;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT public.xp_can_view(v_target) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.reward_balance(v_target);
  SELECT * INTO c FROM public.coin_balance(v_target);
  RETURN jsonb_build_object(
    'can_request', v_target = v_me,
    'earned', b.earned, 'spent', b.spent, 'balance', b.balance,
    'coins', c.balance,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'icon', i.icon,
                         'description', i.description, 'cost', i.cost, 'stock', i.stock, 'currency', i.currency)
                         ORDER BY i.currency, i.cost, i.name)
                         FROM public.reward_items i WHERE i.active
                          AND public.content_centre_ok(i.centre_id, v_target)
                          AND (i.currency = 'xp' OR v_perks)), '[]'::jsonb),
    'redemptions', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.item_name, 'icon', r.item_icon,
                               'cost', r.cost, 'currency', r.currency, 'status', r.status, 'requested_at', r.requested_at,
                               'decided_at', r.decided_at, 'note', r.note) ORDER BY r.requested_at DESC)
                               FROM (SELECT * FROM public.reward_redemptions WHERE student_id = v_target
                                      ORDER BY requested_at DESC LIMIT 20) r), '[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_request(p_item bigint)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  i public.reward_items%ROWTYPE;
  b record;
  v_have bigint;
  v_id bigint;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_me AND role = 'student' AND active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only students can ask for rewards.'; END IF;
  SELECT * INTO i FROM public.reward_items WHERE id = p_item FOR UPDATE;
  IF NOT FOUND OR NOT i.active OR NOT public.content_centre_ok(i.centre_id, v_me)
     OR (i.currency = 'coins' AND NOT public.feature_allowed('class_perks')) THEN
    RAISE EXCEPTION 'This reward is not available.';
  END IF;
  IF i.stock IS NOT NULL AND i.stock <= 0 THEN RAISE EXCEPTION 'This reward is out of stock.'; END IF;
  IF (SELECT count(*) FROM public.reward_redemptions WHERE student_id = v_me AND status = 'requested') >= 3 THEN
    RAISE EXCEPTION 'You already have 3 requests waiting. Collect them from your trainer first.';
  END IF;

  IF i.currency = 'coins' THEN
    SELECT balance INTO v_have FROM public.coin_balance(v_me);
    IF v_have < i.cost THEN RAISE EXCEPTION 'You need % more coins for this perk.', i.cost - v_have; END IF;
    INSERT INTO public.reward_redemptions (student_id, item_id, item_name, item_icon, cost, currency)
    VALUES (v_me, i.id, i.name, i.icon, i.cost, 'coins') RETURNING id INTO v_id;
    INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref)
    VALUES (v_me, -i.cost, 'reward', 'reward:' || v_id);
    v_have := v_have - i.cost;
  ELSE
    SELECT * INTO b FROM public.reward_balance(v_me);
    IF b.balance < i.cost THEN RAISE EXCEPTION 'You need % more XP for this reward.', i.cost - b.balance; END IF;
    INSERT INTO public.reward_redemptions (student_id, item_id, item_name, item_icon, cost, currency)
    VALUES (v_me, i.id, i.name, i.icon, i.cost, 'xp') RETURNING id INTO v_id;
    v_have := b.balance - i.cost;
  END IF;
  IF i.stock IS NOT NULL THEN
    UPDATE public.reward_items SET stock = stock - 1, updated_at = now() WHERE id = i.id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'balance', v_have, 'currency', i.currency);
END;
$function$;

-- Gives coins back for a coin request that was cancelled or rejected (once per request).
CREATE OR REPLACE FUNCTION public.reward_refund(p_id bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r public.reward_redemptions%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.reward_redemptions WHERE id = p_id;
  IF FOUND AND r.currency = 'coins' THEN
    INSERT INTO public.student_coin_ledger (student_id, delta, reason, ref)
    VALUES (r.student_id, r.cost, 'refund', 'reward-refund:' || r.id)
    ON CONFLICT (student_id, ref) DO NOTHING;
  END IF;
  UPDATE public.reward_items SET stock = stock + 1, updated_at = now() WHERE id = r.item_id AND stock IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.reward_refund(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reward_refund(bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.reward_cancel(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  UPDATE public.reward_redemptions SET status = 'cancelled', decided_at = now(), decided_by = auth.uid()
   WHERE id = p_id AND student_id = auth.uid() AND status = 'requested';
  IF NOT FOUND THEN RAISE EXCEPTION 'This request cannot be cancelled.'; END IF;
  PERFORM public.reward_refund(p_id);
END;
$function$;

-- 7. Staff side --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reward_admin()
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_centre uuid := public.reward_staff_centre();
  v_network boolean := v_centre IS NULL;
BEGIN
  RETURN jsonb_build_object(
    'perks', public.feature_allowed('class_perks'),
    'network', v_network,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'icon', i.icon,
                         'description', i.description, 'cost', i.cost, 'stock', i.stock, 'active', i.active,
                         'currency', i.currency, 'centre_id', i.centre_id,
                         'can_edit', v_network OR COALESCE(i.centre_id = v_centre, false),
                         'given', (SELECT count(*) FROM public.reward_redemptions r
                                     WHERE r.item_id = i.id AND r.status = 'given'
                                       AND (v_network OR public.profile_centre(r.student_id) = v_centre)))
                         ORDER BY i.active DESC, i.currency, i.cost, i.name)
                         FROM public.reward_items i
                        WHERE v_network OR i.centre_id IS NULL OR i.centre_id = v_centre), '[]'::jsonb),
    'requests', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'student_id', r.student_id,
                            'student_name', p.full_name, 'student_code', p.student_code, 'level', p.level,
                            'name', r.item_name, 'icon', r.item_icon, 'cost', r.cost, 'currency', r.currency,
                            'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at, 'note', r.note)
                            ORDER BY (r.status = 'requested') DESC, r.requested_at DESC)
                            FROM (SELECT * FROM public.reward_redemptions
                                   WHERE status = 'requested' OR requested_at > now() - interval '60 days'
                                   ORDER BY requested_at DESC LIMIT 200) r
                            JOIN public.profiles p ON p.id = r.student_id
                           WHERE v_network OR p.centre_id = v_centre), '[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_item_save(
  p_id bigint, p_name text, p_icon text, p_description text, p_cost integer, p_stock integer, p_active boolean)
 RETURNS bigint
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_centre uuid := public.reward_staff_centre();
  v_id bigint;
BEGIN
  IF p_id IS NULL THEN
    -- content_centre_stamp puts a head's new item in their centre.
    INSERT INTO public.reward_items (name, icon, description, cost, stock, active, currency)
    VALUES (btrim(p_name), COALESCE(NULLIF(btrim(p_icon), ''), '🎁'), NULLIF(btrim(p_description), ''),
            p_cost, p_stock, COALESCE(p_active, true), 'coins')
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.reward_items
       SET name = btrim(p_name), icon = COALESCE(NULLIF(btrim(p_icon), ''), '🎁'),
           description = NULLIF(btrim(p_description), ''), cost = p_cost, stock = p_stock,
           active = COALESCE(p_active, true), updated_at = now()
     WHERE id = p_id AND (v_centre IS NULL OR centre_id = v_centre)
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Reward not found, or it is shared by the owner (only the owner can change it).';
    END IF;
  END IF;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_decide(p_id bigint, p_status text, p_note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_student uuid;
BEGIN
  IF p_status NOT IN ('given', 'rejected') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  SELECT student_id INTO v_student FROM public.reward_redemptions WHERE id = p_id;
  IF v_student IS NULL OR NOT public.reward_can_decide(v_student) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  UPDATE public.reward_redemptions
     SET status = p_status, decided_at = now(), decided_by = auth.uid(), note = NULLIF(btrim(p_note), '')
   WHERE id = p_id AND status = 'requested';
  IF NOT FOUND THEN RAISE EXCEPTION 'This request was already handled.'; END IF;
  IF p_status = 'rejected' THEN
    PERFORM public.reward_refund(p_id);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.reward_shop(uuid), public.reward_request(bigint), public.reward_cancel(bigint),
  public.reward_admin(), public.reward_item_save(bigint, text, text, text, integer, integer, boolean),
  public.reward_decide(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reward_shop(uuid), public.reward_request(bigint), public.reward_cancel(bigint),
  public.reward_admin(), public.reward_item_save(bigint, text, text, text, integer, integer, boolean),
  public.reward_decide(bigint, text, text) TO authenticated, service_role;
